#!/usr/bin/env bash
# Default agent command templates (used by loop.sh and CLI).

AGENT_CODEX_CMD="codex exec --yolo --skip-git-repo-check -"
AGENT_CODEX_INTERACTIVE_CMD="codex --yolo {prompt}"
# Claude CLI: Use direct mode with verbose for Windows compatibility
# The stream-json wrapper has issues with Git Bash path handling on Windows
# Using direct -p mode with --verbose for some real-time visibility
AGENT_CLAUDE_CMD="claude --dangerously-skip-permissions -p --verbose < {prompt}"
AGENT_CLAUDE_INTERACTIVE_CMD="claude --dangerously-skip-permissions -"
AGENT_DROID_CMD="droid exec --skip-permissions-unsafe -f {prompt}"
AGENT_DROID_INTERACTIVE_CMD="droid --skip-permissions-unsafe {prompt}"
AGENT_OPENCODE_CMD="opencode run \"\$(cat {prompt})\""
AGENT_OPENCODE_INTERACTIVE_CMD="opencode --prompt {prompt}"
# Uncomment to use server mode (faster, avoids cold boot):
# AGENT_OPENCODE_CMD="opencode run --attach http://localhost:4096 \"\$(cat {prompt})\""
# AGENT_OPENCODE_INTERACTIVE_CMD="opencode --prompt {prompt} --attach http://localhost:4096"
DEFAULT_AGENT="${DEFAULT_AGENT:-codex}"
