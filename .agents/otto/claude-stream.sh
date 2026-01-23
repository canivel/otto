#!/bin/bash
# Wrapper script for Claude CLI that shows real-time streaming output
# Usage: claude-stream.sh <prompt-file>

set -euo pipefail

# Disable MSYS/Git Bash path conversion
export MSYS_NO_PATHCONV=1
export MSYS2_ARG_CONV_EXCL="*"

PROMPT_FILE="${1:-}"

if [ -z "$PROMPT_FILE" ] || [ ! -f "$PROMPT_FILE" ]; then
    echo "Usage: $0 <prompt-file>" >&2
    exit 1
fi

echo "[Otto] Starting Claude CLI..."
echo "[Otto] Prompt: $PROMPT_FILE ($(wc -c < "$PROMPT_FILE" | tr -d ' ') bytes)"

# Find Python
PYTHON_CMD=""
for cmd in python3 python; do
    if command -v "$cmd" >/dev/null 2>&1 && "$cmd" --version >/dev/null 2>&1; then
        PYTHON_CMD="$cmd"
        break
    fi
done

if [ -z "$PYTHON_CMD" ]; then
    echo "[Otto] Error: Python not found" >&2
    exit 1
fi

# Get the parser script path (same directory as this script)
PARSER_SCRIPT=".agents/otto/stream-parser.py"

if [ ! -f "$PARSER_SCRIPT" ]; then
    echo "[Otto] Error: Parser script not found at $PARSER_SCRIPT" >&2
    echo "[Otto] Falling back to non-streaming mode" >&2
    cat "$PROMPT_FILE" | claude --dangerously-skip-permissions -p --verbose --model opus -
    exit $?
fi

# Run Claude with streaming JSON output, parse with Python
cat "$PROMPT_FILE" | claude --dangerously-skip-permissions -p \
    --verbose \
    --output-format stream-json \
    --include-partial-messages \
    --model opus \
    - 2>&1 | $PYTHON_CMD -u "$PARSER_SCRIPT"

EXIT_CODE=${PIPESTATUS[0]}
echo "[Otto] Claude exited with code $EXIT_CODE" >&2
exit $EXIT_CODE
