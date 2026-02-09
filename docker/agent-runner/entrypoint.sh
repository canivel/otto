#!/bin/bash
#
# Otto Agent Runner Entrypoint Script
#
# This script handles:
# 1. Validating required environment variables
# 2. Cloning the repository
# 3. Running the appropriate agent with the prompt
# 4. Committing and pushing changes on success
# 5. Rolling back changes on failure
# 6. Outputting logs to stdout/stderr for capture
#

set -euo pipefail

# Color codes for log output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Log functions that output to stderr for system messages
log_info() {
    echo -e "${BLUE}[INFO]${NC} $*" >&2
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $*" >&2
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $*" >&2
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $*" >&2
}

# Validate required environment variables
validate_env() {
    local missing=()

    # Core required variables
    if [[ -z "${RUN_ID:-}" ]]; then
        missing+=("RUN_ID")
    fi

    if [[ -z "${AGENT:-}" ]]; then
        missing+=("AGENT")
    fi

    if [[ -z "${REPO_URL:-}" ]]; then
        missing+=("REPO_URL")
    fi

    if [[ -z "${PROMPT:-}" ]]; then
        missing+=("PROMPT")
    fi

    # API key validation based on agent type
    # Note: Claude Code CLI uses OAuth authentication, not API keys
    if [[ "${AGENT:-}" == "openai" || "${AGENT:-}" == "codex" ]]; then
        if [[ -z "${OPENAI_API_KEY:-}" ]]; then
            log_error "OPENAI_API_KEY is required when using OpenAI/Codex agent"
            log_error "Please set the OPENAI_API_KEY environment variable with your OpenAI API key"
            exit 1
        fi
    fi

    # Report any missing required variables
    if [[ ${#missing[@]} -gt 0 ]]; then
        log_error "Missing required environment variables: ${missing[*]}"
        exit 1
    fi

    log_success "Environment validation passed"
}

# Clone the repository
clone_repo() {
    local repo_url="${REPO_URL}"
    local branch="${BRANCH:-main}"

    log_info "Cloning repository: ${repo_url}"
    log_info "Target branch: ${branch}"

    # First, try to clone without specifying a branch (handles empty repos)
    if ! git clone "${repo_url}" /workspace/repo 2>&1; then
        log_error "Failed to clone repository"
        exit 1
    fi

    cd /workspace/repo

    # Configure git user for commits (use project owner's identity if available)
    git config user.email "${GIT_AUTHOR_EMAIL:-agent@ottoagent.dev}"
    git config user.name "${GIT_AUTHOR_NAME:-Otto Agent}"

    # Check if this is an empty repository (no commits)
    if ! git rev-parse HEAD &>/dev/null; then
        log_info "Empty repository detected - initializing with branch '${branch}'"
        # Create initial branch (git init already done by clone)
        git checkout -b "${branch}"
        log_success "Initialized empty repository with branch '${branch}'"
    else
        # Repository has commits - check if target branch exists
        local current_branch
        current_branch=$(git branch --show-current)

        if [[ "${current_branch}" != "${branch}" ]]; then
            # Check if the target branch exists remotely
            if git ls-remote --exit-code --heads origin "${branch}" &>/dev/null; then
                log_info "Switching to existing branch '${branch}'"
                git checkout "${branch}"
            else
                log_info "Branch '${branch}' doesn't exist - creating from '${current_branch}'"
                git checkout -b "${branch}"
            fi
        fi

        log_success "Repository cloned successfully"
        log_info "Repository info:"
        log_info "  - HEAD: $(git rev-parse --short HEAD)"
        log_info "  - Branch: $(git branch --show-current)"
    fi
}

# Check if there are changes to commit
has_changes() {
    # Check for any changes (staged, unstaged, or untracked)
    if [[ -n "$(git status --porcelain)" ]]; then
        return 0
    fi
    return 1
}

# Check if there are unpushed commits
has_unpushed_commits() {
    local branch="${BRANCH:-main}"
    # Count commits that are ahead of origin
    local ahead_count
    ahead_count=$(git rev-list --count origin/${branch}..HEAD 2>/dev/null || echo "0")
    [[ "${ahead_count}" -gt 0 ]]
}

# Commit and push changes after successful agent run
commit_and_push() {
    local story_id="${STORY_ID:-unknown}"
    local story_title="${STORY_TITLE:-Automated changes}"
    local branch="${BRANCH:-main}"

    log_info "Checking for changes to commit..."

    # First, commit any uncommitted changes
    if has_changes; then
        log_info "Changes detected, staging all files..."
        git add -A

        # Generate commit message in conventional format
        local commit_message="feat(${story_id}): ${story_title}

Automated commit by Otto Agent.

Story: ${story_id}
Run ID: ${RUN_ID}"

        log_info "Creating commit for story ${story_id}..."
        if ! git commit -m "${commit_message}" 2>&1; then
            log_error "Failed to create commit"
            echo "[OTTO_COMMIT_RESULT] COMMIT_FAILED"
            return 1
        fi
        log_success "Created new commit"
    else
        log_info "No uncommitted changes"
    fi

    # Check if there are any commits to push (either new or from Claude's work)
    if ! has_unpushed_commits; then
        log_info "No commits to push"
        echo "[OTTO_COMMIT_RESULT] NO_CHANGES"
        return 0
    fi

    # Get the commit SHA we're about to push
    local commit_sha
    commit_sha=$(git rev-parse HEAD)
    log_info "Latest commit: ${commit_sha}"

    # Pull latest changes before pushing to handle concurrent runs
    log_info "Pulling latest changes from origin/${branch}..."
    if ! git pull --rebase origin "${branch}" 2>&1; then
        log_error "Failed to rebase on latest changes (merge conflict)"
        # Abort the rebase so the repo is in a clean state
        git rebase --abort 2>/dev/null || true
        echo "[OTTO_COMMIT_RESULT] PUSH_FAILED"
        return 1
    fi

    # Update commit SHA after rebase (it may have changed)
    commit_sha=$(git rev-parse HEAD)

    log_info "Pushing to origin/${branch}..."
    if ! git push origin "${branch}" 2>&1; then
        log_error "Failed to push to remote"
        echo "[OTTO_COMMIT_RESULT] PUSH_FAILED"
        return 1
    fi

    log_success "Successfully pushed changes"
    # Output commit SHA in a parseable format for the worker
    echo "[OTTO_COMMIT_RESULT] SUCCESS ${commit_sha}"
    return 0
}

# Rollback changes after failed agent run
rollback_changes() {
    log_info "Rolling back changes after failure..."

    # Discard all unstaged changes
    git checkout -- . 2>/dev/null || true

    # Reset any staged changes
    git reset HEAD 2>/dev/null || true

    # Remove untracked files and directories
    git clean -fd 2>/dev/null || true

    log_info "Changes rolled back"
    echo "[OTTO_ROLLBACK] COMPLETE"
}

# Inject skills into the cloned repository
inject_skills() {
    local skills_dir="/workspace/repo/.otto/skills"
    mkdir -p "${skills_dir}"

    # Copy platform skills from Docker image (lowest precedence, don't overwrite existing)
    if [ -d "/home/agent/.otto-skills/platform" ]; then
        local platform_count=0
        for skill_path in /home/agent/.otto-skills/platform/*/; do
            if [ -d "${skill_path}" ]; then
                local skill_name
                skill_name=$(basename "${skill_path}")
                if [ ! -d "${skills_dir}/${skill_name}" ]; then
                    cp -r "${skill_path}" "${skills_dir}/${skill_name}"
                    platform_count=$((platform_count + 1))
                fi
            fi
        done
        log_info "Injected ${platform_count} platform skills"
    fi

    # Project-specific skills passed via SKILLS_JSON env var (highest precedence)
    if [ -n "${SKILLS_JSON:-}" ]; then
        local project_count=0
        echo "${SKILLS_JSON}" | jq -c '.[]' 2>/dev/null | while read -r skill_obj; do
            local name content
            name=$(echo "${skill_obj}" | jq -r '.name')
            content=$(echo "${skill_obj}" | jq -r '.content')
            if [ -n "${name}" ] && [ "${name}" != "null" ]; then
                mkdir -p "${skills_dir}/${name}"
                echo "${content}" > "${skills_dir}/${name}/SKILL.md"
                project_count=$((project_count + 1))
            fi
        done
        log_info "Injected project-specific skills from SKILLS_JSON"
    fi

    log_success "Skills injection complete"
}

# Parse Claude's JSON output for usage stats and session info
# Called after Claude -p --output-format json completes
parse_claude_json_output() {
    local json_file="$1"

    if [ ! -f "$json_file" ] || [ ! -s "$json_file" ]; then
        log_warn "No Claude JSON output to parse"
        return 0
    fi

    # Extract key fields from the JSON output
    local session_id num_turns duration_ms cost_usd
    local input_tokens output_tokens cache_read_tokens cache_create_tokens

    session_id=$(jq -r '.session_id // ""' "$json_file" 2>/dev/null)
    num_turns=$(jq -r '.num_turns // 0' "$json_file" 2>/dev/null)
    duration_ms=$(jq -r '.duration_ms // 0' "$json_file" 2>/dev/null)
    cost_usd=$(jq -r '.total_cost_usd // 0' "$json_file" 2>/dev/null)
    input_tokens=$(jq -r '.usage.input_tokens // 0' "$json_file" 2>/dev/null)
    output_tokens=$(jq -r '.usage.output_tokens // 0' "$json_file" 2>/dev/null)
    cache_read_tokens=$(jq -r '.usage.cache_read_input_tokens // 0' "$json_file" 2>/dev/null)
    cache_create_tokens=$(jq -r '.usage.cache_creation_input_tokens // 0' "$json_file" 2>/dev/null)

    # Output the result text (Claude's actual response)
    local result_text
    result_text=$(jq -r '.result // ""' "$json_file" 2>/dev/null)
    if [ -n "$result_text" ] && [ "$result_text" != "null" ]; then
        echo "<promise>COMPLETE</promise>"
        # Show truncated result for logs
        echo "$result_text" | head -20
        if [ "$(echo "$result_text" | wc -l)" -gt 20 ]; then
            echo "... (truncated, $(echo "$result_text" | wc -l) total lines)"
        fi
    fi

    # Output structured markers for runWorker to parse
    local total_tokens=$((${input_tokens:-0} + ${output_tokens:-0}))
    echo "[OTTO_TOKENS] ${total_tokens}"
    echo "[OTTO_COST] ${cost_usd}"
    echo "[OTTO_SESSION] ${session_id}"
    echo "[OTTO_TURNS] ${num_turns}"
    echo "[OTTO_DURATION_API] ${duration_ms}"
    echo "[OTTO_USAGE] input=${input_tokens} output=${output_tokens} cache_read=${cache_read_tokens} cache_create=${cache_create_tokens}"

    # Store session_id for transcript lookup
    echo "$session_id" > /tmp/claude_session_id
}

# Parse Claude's transcript JSONL and output human-readable trace lines
# Claude Code automatically writes transcripts to ~/.claude/projects/<path>/<session_id>.jsonl
output_execution_trace() {
    local session_id=""
    if [ -f /tmp/claude_session_id ]; then
        session_id=$(cat /tmp/claude_session_id)
    fi

    # Find the transcript JSONL file
    local transcript=""
    if [ -n "$session_id" ]; then
        # Look for transcript by session_id in Claude's projects directory
        transcript=$(find /home/agent/.claude/projects/ -name "${session_id}.jsonl" 2>/dev/null | head -1)
    fi

    # Fallback: find the most recently modified JSONL in the projects dir
    if [ -z "$transcript" ] || [ ! -f "$transcript" ]; then
        transcript=$(find /home/agent/.claude/projects/ -name "*.jsonl" -type f 2>/dev/null | xargs ls -t 2>/dev/null | head -1)
    fi

    if [ -z "$transcript" ] || [ ! -f "$transcript" ] || [ ! -s "$transcript" ]; then
        log_warn "No Claude transcript found for trace output"
        return 0
    fi

    log_info "Reading transcript from: $transcript"

    local turn_count=0
    local tool_count=0
    local total_input_tokens=0
    local total_output_tokens=0
    local total_cache_read=0

    echo ""
    echo "========================================"
    echo "[TRACE] Claude Execution Trace"
    echo "========================================"

    while IFS= read -r line; do
        [ -z "$line" ] && continue

        # Parse the message role
        local role
        role=$(echo "$line" | jq -r '.message.role // ""' 2>/dev/null) || continue

        if [ "$role" = "assistant" ]; then
            turn_count=$((turn_count + 1))

            # Extract model and token usage
            local model input_tok output_tok cache_tok
            model=$(echo "$line" | jq -r '.message.model // "unknown"' 2>/dev/null)
            input_tok=$(echo "$line" | jq -r '.message.usage.input_tokens // 0' 2>/dev/null)
            output_tok=$(echo "$line" | jq -r '.message.usage.output_tokens // 0' 2>/dev/null)
            cache_tok=$(echo "$line" | jq -r '.message.usage.cache_read_input_tokens // 0' 2>/dev/null)
            total_input_tokens=$((total_input_tokens + ${input_tok:-0}))
            total_output_tokens=$((total_output_tokens + ${output_tok:-0}))
            total_cache_read=$((total_cache_read + ${cache_tok:-0}))

            echo "[TRACE] --- Turn $turn_count | $model | ${input_tok}in/${output_tok}out tokens ---"

            # Extract text content (truncated to 300 chars)
            local text_content
            text_content=$(echo "$line" | jq -r '
                [.message.content[]? | select(.type == "text") | .text] | join("") | .[0:300]
            ' 2>/dev/null)
            if [ -n "$text_content" ] && [ "$text_content" != "null" ] && [ "$text_content" != "" ]; then
                echo "[TRACE] Claude: ${text_content}"
            fi

            # Extract tool calls with key input parameters
            local tools
            tools=$(echo "$line" | jq -r '
                .message.content[]? | select(.type == "tool_use") |
                "[TRACE]   Tool: \(.name)" + (
                    if .name == "Read" then " → " + (.input.file_path // "?" | split("/") | last)
                    elif .name == "Edit" then " → " + (.input.file_path // "?" | split("/") | last)
                    elif .name == "Write" then " → " + (.input.file_path // "?" | split("/") | last)
                    elif .name == "Glob" then " → " + (.input.pattern // "?")
                    elif .name == "Grep" then " → " + (.input.pattern // "?")
                    elif .name == "Bash" then " → " + ((.input.command // "?") | .[0:100])
                    elif .name == "Task" then " → " + (.input.description // "?")
                    else ""
                    end
                )
            ' 2>/dev/null)
            if [ -n "$tools" ]; then
                echo "$tools"
                local turn_tools
                turn_tools=$(echo "$line" | jq '[.message.content[]? | select(.type == "tool_use")] | length' 2>/dev/null)
                tool_count=$((tool_count + ${turn_tools:-0}))
            fi
        fi
    done < "$transcript"

    local total_lines
    total_lines=$(wc -l < "$transcript")

    echo "========================================"
    echo "[TRACE] Summary: $turn_count turns, $tool_count tool calls, $total_lines transcript lines"
    echo "[TRACE] Tokens: $total_input_tokens input (+$total_cache_read cached), $total_output_tokens output"
    echo "[OTTO_TOKENS] $((total_input_tokens + total_output_tokens))"
    echo "========================================"
    echo ""
}

# Run Claude agent
run_claude() {
    log_info "Starting Claude agent..."
    log_info "Run ID: ${RUN_ID}"
    log_info "Project ID: ${PROJECT_ID:-N/A}"
    log_info "Story ID: ${STORY_ID:-N/A}"

    # Run Claude in print mode with JSON output format:
    #   - --output-format json: Returns structured JSON with usage stats, cost, session_id
    #   - --model: Use the specified model (defaults to claude-opus-4-6)
    #   - --dangerously-skip-permissions: allows autonomous file/command operations
    # The JSONL transcript is written automatically to ~/.claude/projects/<path>/<session_id>.jsonl
    local claude_model="${CLAUDE_MODEL:-claude-opus-4-6}"
    local json_output="/tmp/claude_output.json"
    if command -v claude &> /dev/null; then
        log_info "Running: claude -p --model ${claude_model} --output-format json --dangerously-skip-permissions"

        set +e
        echo "${PROMPT}" | claude -p \
            --model "${claude_model}" \
            --output-format json \
            --dangerously-skip-permissions \
            > "$json_output" 2>/tmp/claude_stderr.log
        local exit_code=$?
        set -e

        # Show Claude stderr if any
        if [[ -s /tmp/claude_stderr.log ]]; then
            log_info "Claude stderr output:"
            cat /tmp/claude_stderr.log
        fi

        # Parse the JSON output for usage stats, cost, and result text
        parse_claude_json_output "$json_output"

        # Output detailed execution trace from the JSONL transcript
        output_execution_trace

        if [[ ${exit_code} -eq 0 ]]; then
            log_success "Claude agent completed successfully"
        else
            log_error "Claude agent failed with exit code: ${exit_code}"
            exit ${exit_code}
        fi
    else
        log_error "Claude CLI not found. Please ensure @anthropic-ai/claude-code is installed."
        exit 1
    fi
}

# Run OpenAI/Codex agent
run_openai() {
    log_info "Starting OpenAI agent..."
    log_info "Run ID: ${RUN_ID}"
    log_info "Project ID: ${PROJECT_ID:-N/A}"
    log_info "Story ID: ${STORY_ID:-N/A}"

    # OpenAI SDK approach - use a simple script to run the prompt
    # Since there's no official "codex CLI", we use the OpenAI API via Node.js
    local prompt_file="/tmp/prompt-${RUN_ID}.txt"
    echo "${PROMPT}" > "${prompt_file}"

    # Create a simple Node.js script to run OpenAI
    local script_file="/tmp/openai-runner.mjs"
    cat > "${script_file}" << 'SCRIPT'
import OpenAI from 'openai';
import { readFileSync } from 'fs';

const promptFile = process.argv[2];
const prompt = readFileSync(promptFile, 'utf-8');

const openai = new OpenAI();

async function main() {
    console.error('[INFO] Sending prompt to OpenAI...');

    const response = await openai.chat.completions.create({
        model: process.env.OPENAI_MODEL || 'gpt-4-turbo-preview',
        messages: [
            {
                role: 'system',
                content: 'You are an expert software engineer. Follow the instructions precisely and output only the necessary code or commands.'
            },
            {
                role: 'user',
                content: prompt
            }
        ],
        max_tokens: 4096,
        temperature: 0.1
    });

    // Output the response to stdout
    console.log(response.choices[0].message.content);
    console.error('[INFO] OpenAI response received');
}

main().catch(err => {
    console.error('[ERROR] OpenAI API error:', err.message);
    process.exit(1);
});
SCRIPT

    log_info "Running OpenAI agent..."
    node "${script_file}" "${prompt_file}" 2>&1
    local exit_code=$?

    rm -f "${prompt_file}" "${script_file}"

    if [[ ${exit_code} -eq 0 ]]; then
        log_success "OpenAI agent completed successfully"
    else
        log_error "OpenAI agent failed with exit code: ${exit_code}"
        exit ${exit_code}
    fi
}

# Run the appropriate agent and return exit code
run_agent() {
    case "${AGENT,,}" in
        claude)
            run_claude
            return $?
            ;;
        openai|codex)
            run_openai
            return $?
            ;;
        *)
            log_error "Unknown agent type: ${AGENT}"
            log_error "Supported agents: claude, openai, codex"
            return 1
            ;;
    esac
}

# Main execution
main() {
    log_info "========================================"
    log_info "Otto Agent Runner Starting"
    log_info "========================================"
    log_info "Agent: ${AGENT:-not set}"
    log_info "Run ID: ${RUN_ID:-not set}"
    log_info "Story ID: ${STORY_ID:-not set}"
    log_info "Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
    log_info "========================================"

    # Step 1: Validate environment
    validate_env

    # Step 2: Clone repository
    clone_repo

    # Step 3: Inject skills into the cloned repo
    inject_skills

    # Step 4: Run the appropriate agent
    # Capture the exit code but don't exit immediately on failure
    set +e
    run_agent
    local agent_exit_code=$?
    set -e

    # Step 4: Handle completion based on agent result
    if [[ ${agent_exit_code} -eq 0 ]]; then
        log_info "========================================"
        log_success "Agent execution completed successfully"
        log_info "========================================"

        # Step 5: Commit and push changes
        if ! commit_and_push; then
            log_error "Git commit/push failed - marking run as failed"
            exit 1
        fi
    else
        log_info "========================================"
        log_error "Agent execution failed with exit code: ${agent_exit_code}"
        log_info "========================================"

        # Step 5: Rollback changes on failure
        rollback_changes

        exit ${agent_exit_code}
    fi

    log_info "========================================"
    log_success "Run completed successfully"
    log_info "========================================"
}

# Run main function
main "$@"
