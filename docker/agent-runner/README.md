# Otto Agent Runner Container Image

This directory contains the Dockerfile and scripts for building the agent runner container image used by Otto Agent to execute AI coding agents in isolated Kubernetes pods.

## Image Contents

The image includes:

- **Node.js 20** - JavaScript runtime for Claude CLI and Node-based tools
- **Python 3** - Python runtime with pip and venv support
- **Git** - Version control for cloning repositories
- **Build tools** - gcc, make, and other common build essentials
- **Claude CLI** - Official Claude Code CLI (`@anthropic-ai/claude-code`)
- **OpenAI SDK** - Both Node.js and Python SDKs for OpenAI/Codex

## Building the Image

### Basic Build

```bash
# From the docker/agent-runner directory
docker build -t otto-agent-runner:latest .

# Or from the project root
docker build -t otto-agent-runner:latest -f docker/agent-runner/Dockerfile docker/agent-runner/
```

### Build with Custom Tag

```bash
docker build -t otto-agent-runner:v1.0.0 .
docker build -t your-registry.com/otto-agent-runner:latest .
```

### Multi-platform Build (for production)

```bash
docker buildx build --platform linux/amd64,linux/arm64 \
  -t your-registry.com/otto-agent-runner:latest \
  --push .
```

## Running Locally (Testing)

### Test Claude CLI

```bash
# Note: Claude Code CLI uses OAuth authentication
# The container must have Claude CLI pre-authenticated
docker run --rm \
  -e RUN_ID=test-001 \
  -e AGENT=claude \
  -e REPO_URL=https://github.com/example/repo \
  -e BRANCH=main \
  -e PROMPT="List the files in this repository" \
  otto-agent-runner:latest
```

### Test OpenAI/Codex

```bash
docker run --rm \
  -e OPENAI_API_KEY=your-api-key \
  -e RUN_ID=test-002 \
  -e AGENT=openai \
  -e REPO_URL=https://github.com/example/repo \
  -e BRANCH=main \
  -e PROMPT="Describe the project structure" \
  otto-agent-runner:latest
```

### Verify CLI Installation

```bash
# Check Claude CLI version
docker run --rm otto-agent-runner:latest claude --version

# Check Node.js version
docker run --rm otto-agent-runner:latest node --version

# Check Python version
docker run --rm otto-agent-runner:latest python --version

# Check git version
docker run --rm otto-agent-runner:latest git --version
```

## Environment Variables

### Required Variables

| Variable | Description |
|----------|-------------|
| `RUN_ID` | Unique identifier for the run |
| `AGENT` | Agent to use: `claude`, `openai`, or `codex` |
| `REPO_URL` | Git repository URL to clone |
| `PROMPT` | Instructions/prompt for the agent |

### Agent-Specific Variables

| Variable | Required For | Description |
|----------|--------------|-------------|
| `OPENAI_API_KEY` | OpenAI/Codex | OpenAI API key |

> **Note**: Claude Code CLI uses OAuth authentication, not API keys. The CLI must be pre-authenticated via `claude login`.

### Optional Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `BRANCH` | `main` | Git branch to checkout |
| `PROJECT_ID` | - | Otto Agent project ID |
| `STORY_ID` | - | Story ID being implemented |
| `OPENAI_MODEL` | `gpt-4-turbo-preview` | OpenAI model to use |

## Security Considerations

1. **Non-root user**: The container runs as user `agent` (UID 1000) for security
2. **API keys**: Never bake API keys into the image; pass them at runtime
3. **Network isolation**: Use Kubernetes network policies to restrict egress
4. **Resource limits**: Set appropriate CPU/memory limits in pod specs

## Kubernetes Deployment

The image is designed to run in Kubernetes pods with the following characteristics:

- **Restart policy**: `Never` (one-time execution)
- **Workspace volume**: EmptyDir mounted at `/workspace`
- **Security context**: Runs as non-root (UID 1000)
- **Resource limits**: Configurable via pod spec

Example pod configuration:

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: agent-run-example
spec:
  restartPolicy: Never
  securityContext:
    runAsNonRoot: true
    runAsUser: 1000
    runAsGroup: 1000
  containers:
    - name: agent-runner
      image: otto-agent-runner:latest
      env:
        # Note: Claude Code CLI uses OAuth, not API keys
        # For OpenAI agent, add OPENAI_API_KEY from secret
        - name: RUN_ID
          value: "example-run-001"
        - name: AGENT
          value: "claude"
        - name: REPO_URL
          value: "https://github.com/example/repo"
        - name: PROMPT
          value: "Implement the requested feature"
      resources:
        requests:
          cpu: "500m"
          memory: "512Mi"
        limits:
          cpu: "2000m"
          memory: "4Gi"
      volumeMounts:
        - name: workspace
          mountPath: /workspace
  volumes:
    - name: workspace
      emptyDir:
        sizeLimit: 10Gi
```

## Troubleshooting

### Missing API Key Error

If you see:
```
[ERROR] OPENAI_API_KEY is required when using OpenAI/Codex agent
```

Ensure the OPENAI_API_KEY environment variable is set when using the OpenAI agent.

> **Note**: Claude Code CLI uses OAuth authentication, not API keys.

### Clone Failed

If repository cloning fails:
1. Check the `REPO_URL` is accessible
2. Ensure the `BRANCH` exists
3. For private repos, authentication tokens should be included in the URL or configured

### Agent Not Found

If you see:
```
[ERROR] Claude CLI not found
```

The image may not have been built correctly. Rebuild the image and verify with:
```bash
docker run --rm otto-agent-runner:latest which claude
```
