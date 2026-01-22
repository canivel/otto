#!/bin/bash
# Wrapper script for Claude CLI that parses stream-json output into readable text
# Usage: claude-stream.sh <prompt-file>
#
# This script runs Claude with --output-format stream-json and extracts
# the text content from tool calls and assistant messages in real-time.

set -euo pipefail

# Disable MSYS/Git Bash path conversion - prevents Windows paths like F:/foo
# from being misinterpreted as shared library paths (fixes "cannot open shared object" errors)
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL="*"

PROMPT_FILE="${1:-}"

if [ -z "$PROMPT_FILE" ] || [ ! -f "$PROMPT_FILE" ]; then
    echo "Usage: $0 <prompt-file>" >&2
    exit 1
fi

# Python script to parse JSON stream
PARSE_SCRIPT='
import sys
import json

last_text = ""  # Track last text to avoid duplicates from partial messages

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    try:
        obj = json.loads(line)
        msg_type = obj.get("type", "")

        # Handle partial content delta (streaming text)
        if msg_type == "content_block_delta":
            delta = obj.get("delta", {})
            if delta.get("type") == "text_delta":
                text = delta.get("text", "")
                if text:
                    print(text, end="", flush=True)

        # Handle assistant messages (complete blocks)
        elif msg_type == "assistant":
            message = obj.get("message", {})
            content = message.get("content", [])
            for block in content:
                if block.get("type") == "text":
                    text = block.get("text", "")
                    # Only print if different from accumulated partial text
                    if text and text != last_text:
                        if last_text:
                            print()  # newline after streaming
                        print(text, flush=True)
                        last_text = text
                elif block.get("type") == "tool_use":
                    if last_text:
                        print()  # newline after any text
                        last_text = ""
                    tool_name = block.get("name", "unknown")
                    tool_input = block.get("input", {})
                    # Show tool usage
                    if tool_name == "Bash":
                        cmd = tool_input.get("command", "")
                        if len(cmd) > 100:
                            print(f"[TOOL] Bash: {cmd[:100]}...", flush=True)
                        else:
                            print(f"[TOOL] Bash: {cmd}", flush=True)
                    elif tool_name == "Read":
                        path = tool_input.get("file_path", "")
                        print(f"[TOOL] Read: {path}", flush=True)
                    elif tool_name == "Edit":
                        path = tool_input.get("file_path", "")
                        print(f"[TOOL] Edit: {path}", flush=True)
                    elif tool_name == "Write":
                        path = tool_input.get("file_path", "")
                        print(f"[TOOL] Write: {path}", flush=True)
                    elif tool_name == "Grep":
                        pattern = tool_input.get("pattern", "")
                        print(f"[TOOL] Grep: {pattern}", flush=True)
                    elif tool_name == "Glob":
                        pattern = tool_input.get("pattern", "")
                        print(f"[TOOL] Glob: {pattern}", flush=True)
                    else:
                        print(f"[TOOL] {tool_name}", flush=True)

        # Handle tool results (abbreviated)
        elif msg_type == "user":
            last_text = ""  # Reset after user message
            content = obj.get("message", {}).get("content", [])
            for block in content:
                if block.get("type") == "tool_result":
                    print(f"[RESULT] ...", flush=True)

        # Handle final result
        elif msg_type == "result":
            if last_text:
                print()
            subtype = obj.get("subtype", "")
            if subtype == "success":
                result = obj.get("result", "")
                if result:
                    print(f"\n=== FINAL RESULT ===\n{result}", flush=True)
            elif subtype == "error":
                error = obj.get("error", "Unknown error")
                print(f"\n=== ERROR ===\n{error}", flush=True)
                sys.exit(1)

    except json.JSONDecodeError:
        # Not JSON, just print it
        print(line, flush=True)
    except Exception as e:
        print(f"[Parse error: {e}]", flush=True)
'

# Find Python command (python3 on Unix, python on Windows)
PYTHON_CMD=""
for py_cmd in python3 python; do
    if command -v "$py_cmd" >/dev/null 2>&1; then
        if "$py_cmd" --version >/dev/null 2>&1; then
            PYTHON_CMD="$py_cmd"
            break
        fi
    fi
done

if [ -z "$PYTHON_CMD" ]; then
    echo "Error: Python not found" >&2
    exit 1
fi

# Run Claude with stream-json and include partial messages for real-time streaming
cat "$PROMPT_FILE" | claude --dangerously-skip-permissions -p --verbose --output-format stream-json --include-partial-messages - 2>&1 | $PYTHON_CMD -c "$PARSE_SCRIPT"
