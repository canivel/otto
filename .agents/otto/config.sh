# Optional Otto config overrides.
# All paths are relative to repo root unless absolute.
# Uncomment and edit as needed.

# Set Claude as the default agent (codex is not installed)
DEFAULT_AGENT="claude"

# Use streaming wrapper for real-time output visibility
AGENT_CMD=".agents/otto/claude-stream.sh {prompt}"

# PRD_PATH=".agents/tasks/prd.json"
# PROGRESS_PATH=".otto/progress.md"
# GUARDRAILS_PATH=".otto/guardrails.md"
# ERRORS_LOG_PATH=".otto/errors.log"
# ACTIVITY_LOG_PATH=".otto/activity.log"
# TMP_DIR=".otto/.tmp"
# RUNS_DIR=".otto/runs"
# GUARDRAILS_REF=".agents/otto/references/GUARDRAILS.md"
# CONTEXT_REF=".agents/otto/references/CONTEXT_ENGINEERING.md"
# ACTIVITY_CMD=".agents/otto/log-activity.sh"
# AGENT_CMD defaults are defined in agents.sh. Override here if needed.
# AGENT_CMD="codex exec --yolo --skip-git-repo-check -"
# PRD_AGENT_CMD defaults are defined in agents.sh (interactive).
# PRD_AGENT_CMD="codex --yolo --skip-git-repo-check {prompt}"
# AGENT_CMD="claude -p --dangerously-skip-permissions \"\$(cat {prompt})\""
# AGENT_CMD="droid exec --skip-permissions-unsafe -f {prompt}"
# AGENTS_PATH="AGENTS.md"
# PROMPT_BUILD=".agents/otto/PROMPT_build.md"
# NO_COMMIT=false
# MAX_ITERATIONS=25
# STALE_SECONDS=0
