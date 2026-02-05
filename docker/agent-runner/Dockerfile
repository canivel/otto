# Otto Agent Runner Container Image
#
# This image provides the execution environment for running AI coding agents
# (Claude, OpenAI Codex) in isolated Kubernetes pods.
#
# Base includes: Node.js 20, Python 3, git, common build tools
# Agents: Claude CLI (@anthropics/claude-code), OpenAI SDK
#

# Use Node.js 20 on Debian Bookworm as base
FROM node:20-bookworm-slim

# Labels for image identification
LABEL org.opencontainers.image.title="Otto Agent Runner"
LABEL org.opencontainers.image.description="Container image for running AI coding agents"
LABEL org.opencontainers.image.vendor="Otto Agent"
LABEL org.opencontainers.image.version="1.0.0"

# Install system dependencies
# - Python 3 and pip for Python-based tools
# - Git for version control operations
# - Build tools for compiling native modules
# - Common utilities needed by agents
# - Chromium dependencies for Puppeteer web browsing
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    python3-venv \
    git \
    curl \
    wget \
    ca-certificates \
    build-essential \
    jq \
    openssh-client \
    # Puppeteer/Chromium dependencies
    chromium \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libatspi2.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*

# Set Puppeteer to use system Chromium (skip download, more secure)
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

# Create symlink for python command
RUN ln -sf /usr/bin/python3 /usr/bin/python

# Create non-root user for security (matches K8s pod security context)
# Note: node:20-bookworm-slim already has node user with uid/gid 1000
# We'll use a different uid to avoid conflicts
RUN groupadd -g 1001 agent && \
    useradd -u 1001 -g agent -m -s /bin/bash agent

# Set up npm global directory for the agent user
ENV NPM_CONFIG_PREFIX=/home/agent/.npm-global
ENV PATH=$NPM_CONFIG_PREFIX/bin:$PATH

# Create the global npm directory and Claude config directory
# The .claude directory is needed for CLI to store credentials and runtime data
RUN mkdir -p /home/agent/.npm-global && \
    mkdir -p /home/agent/.claude && \
    chown -R agent:agent /home/agent

# Switch to agent user for package installations
USER agent
WORKDIR /home/agent

# Install Claude CLI globally
# @anthropics/claude-code is the official Claude Code CLI
RUN npm install -g @anthropic-ai/claude-code

# Install OpenAI SDK for Codex integration
RUN npm install -g openai

# Install Puppeteer for web browsing capability
RUN npm install -g puppeteer

# Create Python virtual environment for Python tools
RUN python3 -m venv /home/agent/.venv
ENV PATH="/home/agent/.venv/bin:$PATH"

# Install OpenAI Python SDK (alternative to Node.js SDK)
RUN pip install --no-cache-dir openai

# Switch back to root to copy entrypoint and skills
USER root

# Create workspace directory (will be mounted as emptyDir volume)
RUN mkdir -p /workspace && chown agent:agent /workspace

# Create directory for platform skills and copy them
# Skills provide domain-specific instructions for agents (testing, patterns, etc.)
# Build context must be project root: docker build -f docker/agent-runner/Dockerfile .
RUN mkdir -p /home/agent/.otto-skills/platform
COPY --chown=agent:agent skills/ /home/agent/.otto-skills/platform/

# Copy entrypoint script
# When built from project root: docker/agent-runner/entrypoint.sh
# When built from docker/agent-runner/: entrypoint.sh
COPY --chmod=755 docker/agent-runner/entrypoint.sh /usr/local/bin/entrypoint.sh

# Switch to agent user for runtime
USER agent
WORKDIR /workspace

# Environment variables that should be provided at runtime:
# - OPENAI_API_KEY: API key for OpenAI/Codex (only needed for OpenAI agent)
# - RUN_ID: Unique identifier for this run
# - PROJECT_ID: Project being worked on
# - STORY_ID: Story being implemented (optional)
# - AGENT: Which agent to use (claude or openai)
# - REPO_URL: Git repository URL to clone
# - BRANCH: Branch to checkout
# - PROMPT: The prompt/instructions for the agent
# Note: Claude Code CLI uses OAuth authentication, not API keys

# Set default agent
ENV AGENT=claude

# Entrypoint script handles:
# 1. Validating required environment variables
# 2. Cloning the repository
# 3. Running the appropriate agent with the prompt
# 4. Outputting logs to stdout/stderr
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
