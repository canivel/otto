#!/bin/bash
#
# Otto Agent Runner Entrypoint Script
#
# This script handles:
# 1. Validating required environment variables
# 2. Cloning the repository
# 3. Running the appropriate agent with the prompt
# 4. Outputting logs to stdout/stderr for capture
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
    if [[ "${AGENT:-}" == "claude" ]]; then
        if [[ -z "${ANTHROPIC_API_KEY:-}" ]]; then
            log_error "ANTHROPIC_API_KEY is required when using Claude agent"
            log_error "Please set the ANTHROPIC_API_KEY environment variable with your Anthropic API key"
            exit 1
        fi
    elif [[ "${AGENT:-}" == "openai" || "${AGENT:-}" == "codex" ]]; then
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
    log_info "Branch: ${branch}"

    # Clone with depth 1 for faster cloning
    if ! git clone --depth 1 --branch "${branch}" "${repo_url}" /workspace/repo 2>&1; then
        log_error "Failed to clone repository"
        exit 1
    fi

    cd /workspace/repo
    log_success "Repository cloned successfully"

    # Log repo info
    log_info "Repository info:"
    log_info "  - HEAD: $(git rev-parse --short HEAD)"
    log_info "  - Branch: $(git branch --show-current)"
}

# Run Claude agent
run_claude() {
    log_info "Starting Claude agent..."
    log_info "Run ID: ${RUN_ID}"
    log_info "Project ID: ${PROJECT_ID:-N/A}"
    log_info "Story ID: ${STORY_ID:-N/A}"

    # Write prompt to a temp file (avoids shell escaping issues)
    local prompt_file="/tmp/prompt-${RUN_ID}.txt"
    echo "${PROMPT}" > "${prompt_file}"

    # Run Claude with the prompt
    # Claude Code CLI reads from stdin or uses --prompt flag
    # Output goes to stdout/stderr for capture
    if command -v claude &> /dev/null; then
        log_info "Running: claude --print --prompt-file ${prompt_file}"
        claude --print --prompt-file "${prompt_file}" 2>&1
        local exit_code=$?

        rm -f "${prompt_file}"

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

# Main execution
main() {
    log_info "========================================"
    log_info "Otto Agent Runner Starting"
    log_info "========================================"
    log_info "Agent: ${AGENT:-not set}"
    log_info "Run ID: ${RUN_ID:-not set}"
    log_info "Timestamp: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
    log_info "========================================"

    # Step 1: Validate environment
    validate_env

    # Step 2: Clone repository
    clone_repo

    # Step 3: Run the appropriate agent
    case "${AGENT,,}" in
        claude)
            run_claude
            ;;
        openai|codex)
            run_openai
            ;;
        *)
            log_error "Unknown agent type: ${AGENT}"
            log_error "Supported agents: claude, openai, codex"
            exit 1
            ;;
    esac

    log_info "========================================"
    log_success "Agent execution completed"
    log_info "========================================"
}

# Run main function
main "$@"
