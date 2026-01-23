#!/usr/bin/env python3
"""Parse Claude CLI stream-json output and display in real-time."""
import sys
import json

line_count = 0
print("[Otto] Waiting for response...", file=sys.stderr, flush=True)

for line in sys.stdin:
    line_count += 1
    if line_count == 1:
        print("[Otto] Stream started", file=sys.stderr, flush=True)

    line = line.strip()
    if not line:
        continue

    try:
        obj = json.loads(line)
        msg_type = obj.get("type", "")

        # Streaming text chunks
        if msg_type == "content_block_delta":
            delta = obj.get("delta", {})
            if delta.get("type") == "text_delta":
                text = delta.get("text", "")
                if text:
                    print(text, end="", flush=True)

        # Tool usage
        elif msg_type == "assistant":
            content = obj.get("message", {}).get("content", [])
            for block in content:
                if block.get("type") == "tool_use":
                    tool = block.get("name", "?")
                    inp = block.get("input", {})
                    if tool == "Bash":
                        cmd = inp.get("command", "")[:80]
                        print(f"\n[TOOL] Bash: {cmd}", flush=True)
                    elif tool == "Read":
                        fp = inp.get("file_path", "")
                        print(f"\n[TOOL] Read: {fp}", flush=True)
                    elif tool == "Edit":
                        fp = inp.get("file_path", "")
                        print(f"\n[TOOL] Edit: {fp}", flush=True)
                    elif tool == "Write":
                        fp = inp.get("file_path", "")
                        print(f"\n[TOOL] Write: {fp}", flush=True)
                    elif tool == "Grep":
                        pat = inp.get("pattern", "")
                        print(f"\n[TOOL] Grep: {pat}", flush=True)
                    elif tool == "Glob":
                        pat = inp.get("pattern", "")
                        print(f"\n[TOOL] Glob: {pat}", flush=True)
                    else:
                        print(f"\n[TOOL] {tool}", flush=True)

        # Tool results
        elif msg_type == "user":
            content = obj.get("message", {}).get("content", [])
            for block in content:
                if block.get("type") == "tool_result":
                    print("[RESULT] ...", flush=True)

        # Final result
        elif msg_type == "result":
            subtype = obj.get("subtype", "")
            if subtype == "error":
                err = obj.get("error", "Unknown")
                print(f"\n[ERROR] {err}", file=sys.stderr, flush=True)
                sys.exit(1)
            elif subtype == "success":
                result = obj.get("result", "")
                if result:
                    print(f"\n{result}", flush=True)

    except json.JSONDecodeError:
        # Not JSON - print raw (might be error message)
        print(line, flush=True)
    except Exception as e:
        print(f"[Parse error: {e}]", file=sys.stderr, flush=True)

print(f"\n[Otto] Processed {line_count} stream events", file=sys.stderr, flush=True)
