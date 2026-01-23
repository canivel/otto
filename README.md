# Otto

[![CI](https://github.com/canivel/otto/actions/workflows/ci.yml/badge.svg)](https://github.com/canivel/otto/actions/workflows/ci.yml)
[![Deploy](https://github.com/canivel/otto/actions/workflows/deploy.yml/badge.svg)](https://github.com/canivel/otto/actions/workflows/deploy.yml)

![Otto](otto.png)

Otto is a minimal, file-based agent loop for autonomous coding. Each iteration starts fresh, reads the same on-disk state, and commits work for one story at a time.

## Key Features

### Core Capabilities

- **Web Dashboard** - Real-time monitoring UI for multiple projects (`otto dashboard`)
- **Watchdog Mode** - Auto-detects hung processes and restarts (`otto-watch`)
- **Rate Limit Handling** - Detects Claude rate limits and auto-waits until reset
- **Automatic Retry** - Transient errors (API timeouts, rate limits) trigger automatic retries with exponential backoff
- **Story Blocking** - Stories that fail repeatedly are automatically blocked to prevent infinite loops
- **Git Cleanup** - Failed iterations automatically clean up uncommitted changes
- **Lean Progress Log** - Detailed run info moved to `.otto/runs/`, keeping progress.md concise
- **First-run agent selection** - Prompted to choose your default agent on first use
- **`otto config` command** - Reconfigure your default agent anytime
- **Improved Claude support** - Uses stdin mode (`-p -`) for reliable prompt passing
- **Better Windows compatibility** - Fixed shell quoting and Python detection
- **Global config storage** - Settings persist in `~/.otto/config.json`

## How It Works

Otto treats **files and git** as memory, not the model context:

- **PRD (JSON)** - Defines stories, quality gates, and status
- **Loop** - Executes one story per iteration
- **State** - Persists in `.otto/` directory

![Otto architecture](diagram.svg)

## Installation

### From npm (recommended)

```bash
npm i -g @canivel/otto
```

### From source

```bash
git clone https://github.com/canivel/otto.git
cd otto
npm install
npm link
```

### Prerequisites

You need at least one AI agent CLI installed:

| Agent | Install Command |
|-------|-----------------|
| Claude | `curl -fsSL https://claude.ai/install.sh \| bash` |
| Codex | `npm i -g @openai/codex` |
| Droid | `curl -fsSL https://app.factory.ai/cli \| sh` |
| OpenCode | `curl -fsSL https://opencode.ai/install.sh \| bash` |

## Quick Start

```bash
# 1. Navigate to your project
cd my-project

# 2. Generate a PRD (first run prompts for agent selection)
otto prd "A task management app with projects and due dates"

# 3. Build one story at a time
otto build 1
```

On first run, you'll see the agent selection prompt:

```
Otto Configuration
? Select your default agent
> claude (Anthropic Claude CLI)
  codex (OpenAI Codex CLI)
  droid (Factory Droid CLI)
  opencode (OpenCode CLI)
```

## Commands

| Command | Description |
|---------|-------------|
| `otto prd ["<request>"]` | Generate a PRD JSON file via agent |
| `otto build [n]` | Run n build iterations (default: continuous) |
| `otto config` | Configure or change default agent |
| `otto install` | Copy templates to current repo for customization |
| `otto install --skills` | Install required skills (commit, dev-browser, prd) |
| `otto overview` | Generate human-readable overview from PRD |
| `otto ping` | Health check for agent connectivity |
| `otto log "<message>"` | Append to activity log |
| `otto dashboard` | Start the Otto dashboard web server |
| `otto-watch [n]` | Run build with watchdog (auto-restart on hang) |
| `otto help` | Show help message |

### Options

| Option | Description |
|--------|-------------|
| `--agent <name>` | Override agent (codex, claude, droid, opencode) |
| `--prd <path>` | Override PRD file path |
| `--out <path>` | Override PRD output path (for `prd` command) |
| `--progress <path>` | Override progress log path |
| `--no-commit` | Dry run without committing (for `build` command) |
| `--force` | Force overwrite (for `install` command) |

## Usage Examples

### Generate a PRD

```bash
# Interactive mode - prompts for description
otto prd

# Direct mode - pass description as argument
otto prd "A REST API for user authentication with JWT tokens"

# Specify output path
otto prd --out .agents/tasks/prd-auth.json "Auth API"
```

### Build Stories

```bash
# Build one story
otto build 1

# Build 5 stories
otto build 5

# Dry run (no commits)
otto build 1 --no-commit

# Use specific PRD file
otto build 1 --prd .agents/tasks/prd-auth.json

# Override agent for this run
otto build 1 --agent codex
```

### Configuration

```bash
# Change default agent
otto config

# Install templates for customization
otto install

# Install skills (commit, dev-browser, prd)
otto install --skills
```

## Configuration

### Global Config

Otto stores global settings in `~/.otto/config.json`:

```json
{
  "defaultAgent": "claude",
  "configuredAt": "2026-01-19T12:00:00.000Z"
}
```

To change your default agent:

```bash
otto config
```

### Project Config

After running `otto install`, you can customize behavior in `.agents/otto/config.sh`:

```bash
# Override agent command (Claude uses stdin mode by default)
# AGENT_CMD="claude --dangerously-skip-permissions -p -"

# Build settings
NO_COMMIT=false
MAX_ITERATIONS=25
STALE_SECONDS=0
```

## Template Hierarchy

Otto looks for templates in this order:

1. `.agents/otto/` in current project (if present)
2. Bundled defaults from the package

State and logs always go to `.otto/` in the project.

## PRD Story Status

The build loop automatically updates story status:

| Status | Meaning |
|--------|---------|
| `open` | Available for selection |
| `in_progress` | Currently being worked on (with `startedAt`) |
| `done` | Completed (with `completedAt`) |
| `blocked` | Too many failures (with `blockedReason`) |

If a loop crashes while a story is `in_progress`, set `STALE_SECONDS` in config to auto-reopen stalled stories.

## Watchdog Mode

For long-running builds, use `otto-watch` to automatically detect and recover from hung processes:

```bash
# Run with watchdog (auto-restart on hang)
otto-watch 50

# Custom timeout (20 minutes instead of default 15)
otto-watch 50 --timeout 20
```

### How It Works

1. **Monitors activity** - Watches `.otto/activity.log` for changes
2. **Detects hangs** - If no log activity for 15 minutes (configurable), assumes the agent is stuck
3. **Auto-restarts** - Kills the stuck process and restarts Otto
4. **Rate limit aware** - Won't restart if waiting for a rate limit reset
5. **Max restarts** - Gives up after 10 consecutive restarts

### Example Output

```
╔═══════════════════════════════════════════════════════════════╗
║  Otto Watchdog
║  - Auto-restarts on hang (no activity for 15 min)
║  - Max restarts: 10
║  - Press Ctrl+C to stop
╚═══════════════════════════════════════════════════════════════╝

  [Watchdog] No activity for 5m, restart in 10m if no change
```

## Rate Limit Handling

Otto automatically detects Claude's rate limit messages and waits for the reset:

```
You've hit your limit · resets 10pm (America/New_York)

╔═══════════════════════════════════════════════════════════════════════╗
║  RATE LIMIT HIT - Waiting for reset
║  Will resume at: 22:01:00 (in 2h 30m 0s)
╚═══════════════════════════════════════════════════════════════════════╝

  Waiting... 2h 29m 0s remaining
```

Features:
- Parses reset time from Claude's message
- Shows countdown with estimated resume time
- Automatically resumes when the limit resets
- Doesn't count rate limits against retry attempts

## Error Handling & Retry

Otto includes robust error handling for transient failures:

### Automatic Retry

When the agent fails with a transient error (API timeouts, rate limits, connection resets), Otto automatically retries:

```
╔═══════════════════════════════════════════════════════════╗
║  Transient error detected, retrying (1/3)...
╚═══════════════════════════════════════════════════════════╝
```

Detected transient errors:
- "No messages returned" (Claude CLI)
- Rate limit errors
- API overload errors
- Connection resets (ECONNRESET, ETIMEDOUT)
- Socket hang up

### Story Blocking

If a story fails repeatedly (default: 3 times), it's automatically marked as `blocked`:

```json
{
  "id": "US-001",
  "status": "blocked",
  "blockedReason": "Failed 3 times"
}
```

Blocked stories are skipped in subsequent iterations. To retry a blocked story, manually change its status back to `open` in the PRD JSON.

### Git Cleanup

When an iteration fails, Otto automatically cleans up uncommitted changes to prevent polluting the next iteration:

```bash
# Automatic cleanup on failure
git checkout -- .
git clean -fd
```

### Configuration

Control retry behavior in `.agents/otto/config.sh`:

```bash
# Number of retries per iteration for transient errors (default: 3)
MAX_RETRIES=3

# Delay between retries in seconds (default: 5)
RETRY_DELAY=5

# Max failures before blocking a story (default: 3)
MAX_STORY_FAILURES=3
```

## State Files

All state is stored in `.otto/` in your project:

| File | Purpose |
|------|---------|
| `progress.md` | Append-only progress log |
| `guardrails.md` | Lessons learned ("Signs") |
| `activity.log` | Activity and timing log |
| `errors.log` | Repeated failures and notes |
| `runs/` | Raw run logs and summaries |

## Dashboard

Otto includes a web-based dashboard for monitoring multiple projects running in parallel. Built with React, TypeScript, and Express.

### Quick Start

```bash
# Start dashboard and open in browser
otto dashboard --open

# The dashboard will be available at http://localhost:4242
```

### Starting the Dashboard

```bash
# Start dashboard on default port (4242)
otto dashboard

# Custom port
otto dashboard --port 8080

# Auto-open browser
otto dashboard --open

# Register multiple projects
otto dashboard --projects /path/to/project1,/path/to/project2

# Bind to all interfaces (for remote access)
otto dashboard --host 0.0.0.0
```

### Dashboard Options

| Option | Description |
|--------|-------------|
| `--port <number>` | Port to run the server on (default: 4242) |
| `--host <hostname>` | Host to bind to (default: localhost) |
| `--open` | Open browser automatically after starting |
| `--projects <paths>` | Comma-separated project paths to register |

### Features

The dashboard provides a comprehensive view of your Otto projects:

| Tab | Description |
|-----|-------------|
| **Overview** | Story summary, quality gates, activity feed, current iteration status |
| **Stories** | Kanban board with Open/In Progress/Done columns |
| **Runs** | Timeline of all iterations with duration, status, and expandable details |
| **Logs** | Activity log, error log, and per-run logs with search and filtering |
| **Progress** | Rendered progress.md with syntax highlighting |
| **Guardrails** | Rendered guardrails.md with color-coded Sign entries |
| **Metrics** | Charts showing completion rate, iteration durations, success/failure rates |

### Key Capabilities

- **Real-time Updates** - WebSocket-based live updates when files change
- **Multi-project Support** - Monitor multiple Otto projects simultaneously
- **Dark/Light Mode** - Toggle between themes
- **Responsive Design** - Works on desktop and mobile
- **Connection Status** - Visual indicator for WebSocket connection state

### Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui, Recharts
- **Backend**: Express, WebSocket (ws), chokidar (file watching)
- **State**: Zustand for client state management

### Adding Projects

Projects can be added in three ways:

1. **Automatic**: The current directory is registered if it contains `.otto/`
2. **Command line**: Use `--projects` flag with comma-separated paths
3. **UI**: Click "Add Project" in the dashboard and enter the project path

### Running Dashboard Tests

```bash
# Run all dashboard tests (113 tests)
npm run test:dashboard

# Tests cover:
# - Data parsers (PRD, activity log, errors log, progress.md, guardrails.md)
# - Project manager service
# - API endpoints
```

## Advanced

### Multiple PRD Files

If you have multiple PRD JSON files in `.agents/tasks/` and don't specify `--prd`, Otto will prompt you to choose.

### OpenCode Server Mode

For faster performance with OpenCode, run `opencode serve` in a separate terminal and uncomment the server mode lines in `.agents/otto/agents.sh`:

```bash
AGENT_OPENCODE_CMD="opencode run --attach http://localhost:4096 \"\$(cat {prompt})\""
```

### Custom Agent Commands

Agents are passed prompts via stdin by default. Use `{prompt}` placeholder when the agent needs a file path instead:

```bash
# Stdin mode (default for claude, codex)
AGENT_CMD="my-agent -"

# File path mode (for agents that require a file)
AGENT_CMD="my-agent --file {prompt}"
```

## Otto Cloud (SaaS Platform)

Otto Cloud is the hosted platform for running autonomous AI coding agents at scale. It provides a web dashboard, REST API, CLI, and Kubernetes-based agent execution.

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Load Balancer                             │
└────────────────────────┬────────────────────────────────────┘
                         │
         ┌───────────────┼───────────────┐
         │               │               │
         ▼               ▼               ▼
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│   API #1    │  │   API #2    │  │   API #3    │
│  (Express)  │  │  (Express)  │  │  (Express)  │
└──────┬──────┘  └──────┬──────┘  └──────┬──────┘
       │                │                │
       └────────────────┼────────────────┘
                        │
         ┌──────────────┼──────────────┐
         │              │              │
         ▼              ▼              ▼
┌─────────────┐  ┌─────────────┐  ┌─────────────┐
│  PostgreSQL │  │    Redis    │  │ Kubernetes  │
│   (Primary) │  │  (Cluster)  │  │  (Agents)   │
└─────────────┘  └─────────────┘  └─────────────┘
```

### Components

| Component | Description |
|-----------|-------------|
| **API Server** | Express.js REST API with WebSocket support |
| **Frontend** | React + Vite dashboard for managing projects |
| **PostgreSQL** | Primary database (Drizzle ORM) |
| **Redis** | Job queues (BullMQ), rate limiting, caching |
| **Kubernetes** | Agent runner pods for isolated execution |

### Running Locally

#### Prerequisites

- Docker Desktop
- Node.js 18+
- Clerk account (free tier) for authentication

#### Quick Start

```bash
# 1. Start Docker services (PostgreSQL + Redis)
npm run docker:up

# 2. Copy and configure environment
cp .env.example .env
# Edit .env with your Clerk keys from https://clerk.com

# 3. Run database migrations
npm run db:migrate

# 4. Start backend (port 3005)
npm run dev

# 5. Start frontend (port 5173)
npm run client:dev

# 6. Open http://localhost:5173
```

#### Environment Configuration

Create a `.env` file in the project root:

```bash
# Server
PORT=3005
NODE_ENV=development

# Database (Docker Compose)
DATABASE_URL=postgresql://otto:otto_dev_password@localhost:5433/otto_cloud

# Authentication (required - get from https://clerk.com)
CLERK_SECRET_KEY=sk_test_xxxxx
CLERK_PUBLISHABLE_KEY=pk_test_xxxxx

# Redis
REDIS_URL=redis://localhost:6379

# Optional services
GITHUB_APP_ID=
STRIPE_SECRET_KEY=
S3_BUCKET=
```

Create `client/.env` for the frontend:

```bash
VITE_API_URL=http://localhost:3005
VITE_CLERK_PUBLISHABLE_KEY=pk_test_xxxxx
```

### API Reference

Base URL: `http://localhost:3005` (development)

#### Authentication

All API requests require authentication via:
- **Bearer Token**: Clerk JWT token
- **API Key**: `Authorization: Bearer otto_xxxxx`

Include organization context: `X-Organization-Id: <org_id>`

#### Key Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /health` | Health check |
| `GET /api/docs` | Swagger API documentation |
| `GET /api/orgs` | List organizations |
| `GET /api/projects` | List projects |
| `POST /api/projects` | Create project |
| `GET /api/projects/:id/prd` | Get PRD |
| `POST /api/projects/:id/runs` | Create run |
| `GET /api/projects/:id/runs/:runId/logs` | Get run logs |

#### WebSocket API

Connect to `ws://localhost:3005/ws?token=<jwt>` for real-time updates.

```javascript
// Subscribe to run logs
{ "type": "subscribeRun", "data": { "runId": "run_abc123" } }

// Receive log updates
{ "type": "run.log", "data": { "runId": "run_abc123", "content": "..." } }
```

### CLI Tool

Install the Otto Cloud CLI:

```bash
npm install -g @otto-cloud/cli
```

#### Commands

```bash
# Login
otto-cloud login

# Create project
otto-cloud projects create --name "my-project" --agent claude

# Link current directory
otto-cloud projects link

# Create and follow a run
otto-cloud runs create --follow

# View logs
otto-cloud runs logs <run-id>
```

### Production Deployment

See [docs/deployment.md](docs/deployment.md) for:
- Docker Compose deployment
- Kubernetes deployment with Helm
- SSL/TLS configuration
- Monitoring setup (Prometheus/Grafana)
- Database migrations and backups

### Documentation

| Document | Description |
|----------|-------------|
| [docs/architecture.md](docs/architecture.md) | System architecture |
| [docs/api.md](docs/api.md) | REST API & WebSocket reference |
| [docs/cli.md](docs/cli.md) | CLI tool reference |
| [docs/configuration.md](docs/configuration.md) | Environment variables |
| [docs/deployment.md](docs/deployment.md) | Production deployment |

---

## Development

### Local Setup with Docker

The project uses Docker Compose for local development dependencies (PostgreSQL and Redis).

**Prerequisites:**
- [Docker](https://docs.docker.com/get-docker/) installed and running

**Start services:**

```bash
# Start PostgreSQL (port 5433) and Redis (port 6379)
npm run docker:up

# Or use docker-compose directly
docker-compose up -d
```

**Stop services:**

```bash
# Stop services (data persists in volumes)
npm run docker:down

# Stop and remove volumes (deletes all data)
docker-compose down -v
```

**Default connection strings:**
- PostgreSQL: `postgresql://otto:otto_dev_password@localhost:5433/otto_cloud`
- Redis: `redis://localhost:6379`

Copy `.env.example` to `.env` and update the connection strings if needed.

**Note:** PostgreSQL runs on port 5433 to avoid conflicts with local PostgreSQL installations.

**Troubleshooting:**

If Docker is not installed or not running, you'll see an error like:
```
Cannot connect to the Docker daemon. Is the docker daemon running?
```

Make sure Docker Desktop (or Docker daemon) is running before executing the docker commands.

### Running Tests

```bash
# Dry-run smoke tests (no agent required)
npm test

# Fast agent health check
npm run test:ping

# Integration tests (requires agents)
OTTO_INTEGRATION=1 npm test

# Full real-agent loop test
npm run test:real
```

### Publishing

```bash
npm login
npm publish --access public
```

> **Inspired by:** [@iannuttall/ralph](https://github.com/iannuttall/ralph) - the original file-based agent loop concept.

## License

MIT
