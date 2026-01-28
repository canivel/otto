<div align="center">

# 🤖 Otto Agent

**The Autonomous Coding Agent Platform**

[![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-15-336791?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-Ready-326CE5?logo=kubernetes&logoColor=white)](https://kubernetes.io/)
[![License](https://img.shields.io/badge/License-Proprietary-red)](LICENSE)

[Website](https://ottoagent.dev) • [Documentation](docs/) • [API Reference](docs/api.md)

</div>

---

Otto Agent enables teams to run AI coding agents at scale. It provides a web dashboard, REST API, Kubernetes-based agent execution, and a fully autonomous multi-agent orchestration system.

> **Note:** This is a private, closed-source project.

## Screenshots

<details>
<summary><b>📊 Dashboard</b> - Organization overview with project stats, story progress, and recent activity</summary>

![Dashboard](screenshots/dashboard.png)

</details>

<details>
<summary><b>📋 Project Overview</b> - Project details with runs, stories, and real-time progress tracking</summary>

![Project Overview](screenshots/project-overview.png)

</details>

<details>
<summary><b>📝 Stories Kanban</b> - Visual story board with drag-and-drop status management</summary>

![Stories Kanban](screenshots/stories-kanban.png)

</details>

<details>
<summary><b>🤖 Agents & Orchestration</b> - Multi-agent pool management with real-time work assignments</summary>

![Agents Orchestration](screenshots/agents-orchestration.png)

</details>

<details>
<summary><b>🚀 Deployment Configuration</b> - Multi-provider deployment setup with auto-detection</summary>

![Deployment Config](screenshots/deployment-config.png)

</details>

<details>
<summary><b>💚 System Health</b> - Health monitoring with stuck run detection and auto-recovery</summary>

![System Health](screenshots/system-health.png)

</details>

<details>
<summary><b>💳 Billing</b> - Usage tracking, token consumption, and cost estimation</summary>

![Billing](screenshots/billing.png)

</details>

<details>
<summary><b>⚙️ Settings</b> - Claude authentication and credential management</summary>

![Settings](screenshots/settings-claude-auth.png)

</details>

<details>
<summary><b>📚 API Documentation</b> - Interactive Swagger API explorer</summary>

![API Docs](screenshots/api-docs.png)

</details>

<details>
<summary><b>✨ PRD Generation</b> - AI-powered Product Requirements Document generation</summary>

![PRD Generation](screenshots/prd-generation.png)

</details>

## Architecture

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

## Components

| Component | Description |
|-----------|-------------|
| **API Server** | Express.js REST API with WebSocket support |
| **Frontend** | React + Vite dashboard for managing projects |
| **PostgreSQL** | Primary database (Drizzle ORM) |
| **Redis** | Job queues (BullMQ), rate limiting, caching |
| **Kubernetes** | Agent runner pods for isolated execution |
| **Orchestrator** | Autonomous multi-agent work assignment and health monitoring |
| **Otto CLI** | Local agent runner for development |

## Autonomous Orchestration

Otto features a fully autonomous multi-agent orchestration system that enables 24/7 continuous development without human intervention. The system is designed to be **self-healing** and **proactive**, automatically detecting and fixing issues to keep projects running continuously.

### Key Features

- **Autonomous Work Loop** - Continuously picks up stories by priority and assigns agents
- **Dynamic Agent Assignment** - Selects the best agent type (PM, Backend, Frontend, DevOps) per story
- **PM Validation** - PM agent validates completed work against acceptance criteria
- **Auto-Reopening** - Stories failing validation are reopened with feedback for retry
- **Self-Healing State Management** - Automatically detects and fixes stale orchestration state
- **Health Monitoring** - Detects stuck runs and automatically recovers
- **Priority Management** - Work is processed by priority with dependency awareness
- **System Warnings** - Proactive detection of issues with auto-remediation

### Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  ORCHESTRATOR SERVICE (runs continuously)                       │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Work Picker Loop (every 5s)                                 ││
│  │  0. Validate & fix stale activeRunCount (self-healing)      ││
│  │  1. Find active projects with capacity                      ││
│  │  2. Select next story by priority + dependencies            ││
│  │  3. Assign appropriate agent type                           ││
│  │  4. Create run and enqueue job                              ││
│  └─────────────────────────────────────────────────────────────┘│
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ Health Monitor (every 60s)                                  ││
│  │  1. Detect stuck runs (no logs for 5+ minutes)              ││
│  │  2. Recover or retry automatically                          ││
│  │  3. Check system warnings across all orgs                   ││
│  │  4. Auto-remediate issues when possible                     ││
│  │  5. Log health events for monitoring                        ││
│  └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

### Self-Healing Capabilities

The orchestrator includes automatic self-healing to ensure continuous operation:

| Issue | Detection | Auto-Fix |
|-------|-----------|----------|
| **Stale Run Count** | Every 5s: compares `activeRunCount` to actual running runs | Resets count to actual value, clearing blockage |
| **Stuck Runs** | Every 60s: detects runs with no activity for 5+ minutes | Retries run or marks as failed |
| **Expired Credentials** | Every 60s: checks credential expiration | Pauses affected projects until credentials refreshed |
| **Orphan Pods** | Periodic cleanup: finds pods without active runs | Deletes orphaned Kubernetes pods |

### Health Events

All self-healing actions are logged as health events for monitoring:

| Event Type | Description |
|------------|-------------|
| `stale_run_count_fixed` | Detected and corrected a stale activeRunCount |
| `stuck_run_detected` | A run was identified as stuck |
| `recovery_succeeded` | Successfully recovered a stuck run |
| `auto_remediation_succeeded` | Auto-fix applied successfully |
| `projects_auto_paused` | Projects paused due to credential issues |

### Orchestration API

| Endpoint | Description |
|----------|-------------|
| `GET /api/orchestration/status` | Get orchestrator status |
| `POST /api/orchestration/projects/:id/activate` | Activate autonomous mode for project |
| `POST /api/orchestration/projects/:id/pause` | Pause project orchestration |
| `GET /api/orchestration/agents/workload` | Get agent workload summary |
| `GET /api/orchestration/agents/active-work` | Get current active work assignments |
| `GET /api/system-health/warnings/:orgId` | Get system warnings for organization |

### Agent Types

| Type | Description |
|------|-------------|
| `product_manager` | Validates work, manages priorities, reviews acceptance criteria |
| `backend_developer` | APIs, databases, server-side logic |
| `frontend_developer` | React, TypeScript, UI components |
| `devops_engineer` | CI/CD, infrastructure, deployment |
| `qa_engineer` | Testing, quality assurance |
| `architect` | System design, architecture decisions |

## Deployment Integration

Otto includes a comprehensive deployment integration system that enables automatic deployment of projects to cloud providers.

### Supported Providers

| Provider | Type | Purpose |
|----------|------|---------|
| **Vercel** | PaaS | Frontend hosting, serverless functions |
| **Railway** | PaaS | Full-stack apps, databases |
| **Supabase** | BaaS | Database, auth, storage |
| **Clerk** | Auth | Modern authentication |
| **AWS ECS** | Container | Scalable container hosting |
| **AWS Lambda** | Serverless | Serverless functions |
| **AWS S3+CloudFront** | Static | Static site hosting with CDN |
| **GCP Cloud Run** | Container | Serverless containers |
| **GCP Firebase** | BaaS | Full-stack with Firestore |
| **Azure App Service** | Container | Container hosting |
| **Azure Static Web Apps** | Static | Static sites with serverless API |

### Features

- **Auto-Detection** - Automatically detects project type and recommends providers from PRD
- **Multi-Provider** - Configure different providers for hosting, database, auth, storage
- **Environment Management** - Manage Dev, Staging, and Production environments
- **Environment Variables** - Automatic env var suggestions based on selected providers
- **Encrypted Secrets** - AES-256-GCM encryption for all credentials
- **Preview Deployments** - Auto-deploy preview environments for PRs

### Provider Selection by Purpose

| Purpose | Recommended | Alternatives |
|---------|-------------|--------------|
| **Hosting** | Vercel (frontend), Railway (backend) | AWS ECS, GCP Cloud Run, Azure |
| **Database** | Supabase, Railway | Firebase, AWS RDS |
| **Authentication** | Clerk | Supabase Auth, Firebase Auth |
| **Storage** | Supabase Storage | AWS S3, Firebase Storage |
| **Serverless** | Vercel Functions | AWS Lambda, GCP Functions |
| **Payments** | Stripe | - |

See [docs/deployment.md](docs/deployment.md) for full deployment configuration details.

## Quick Start

### Prerequisites

Before running Otto Agent, ensure you have the following installed:

| Requirement | Version | Description |
|-------------|---------|-------------|
| **Node.js** | 18+ | JavaScript runtime ([download](https://nodejs.org/)) |
| **npm** | 9+ | Package manager (comes with Node.js) |
| **Docker Desktop** | Latest | Container runtime ([download](https://www.docker.com/products/docker-desktop/)) |
| **Git** | Latest | Version control ([download](https://git-scm.com/)) |

**External Services (required):**
| Service | Purpose | Sign Up |
|---------|---------|---------|
| **Clerk** | Authentication & user management | [clerk.com](https://clerk.com) (free tier available) |

**Optional Services:**
| Service | Purpose | Sign Up |
|---------|---------|---------|
| **GitHub App** | Repository integration | [GitHub Developer Settings](https://github.com/settings/apps) |
| **Stripe** | Billing & payments | [stripe.com](https://stripe.com) |
| **AWS S3** | File storage | [aws.amazon.com](https://aws.amazon.com) |

---

### Installation

```bash
# 1. Clone the repository
git clone <repository-url>
cd otto

# 2. Install all dependencies (root + client)
npm install
```

---

### Running Locally (Step-by-Step)

Otto requires **3 terminal windows** to run all services:

#### Terminal 1: Docker Services (PostgreSQL + Redis)

```bash
# Start the database and cache services
npm run docker:up

# This starts:
# - PostgreSQL on port 5433 (not 5432 to avoid conflicts)
# - Redis on port 6379

# Verify services are running:
docker ps
# You should see: otto-postgres and otto-redis containers
```

#### Terminal 2: Backend API Server

```bash
# First time only: Set up environment and database
cp .env.example .env
# Edit .env with your Clerk keys (see Environment Configuration below)

# Run database migrations
npm run db:migrate

# Start the backend server
npm run dev

# Backend runs on http://localhost:3005
# You should see: "Server running on port 3005"
```

#### Terminal 3: Frontend Development Server

```bash
# Start the React frontend
npm run client:dev

# Frontend runs on http://localhost:5173
# You should see: "VITE ready in XXXms"
```

#### Open the Application

Once all 3 services are running, open your browser to:

**http://localhost:5173**

---

### Quick Reference Commands

| Command | Description |
|---------|-------------|
| `npm run docker:up` | Start PostgreSQL and Redis containers |
| `npm run docker:down` | Stop containers (data persists) |
| `npm run dev` | Start backend server (port 3005) |
| `npm run client:dev` | Start frontend dev server (port 5173) |
| `npm run db:migrate` | Apply database migrations |
| `npm run db:studio` | Open Drizzle Studio (database GUI) |
| `npm run build` | Build for production |
| `npm test` | Run all tests |

---

### Environment Configuration

#### Backend Environment (`.env` in project root)

Create a `.env` file in the project root with the following:

```bash
# ============================================
# REQUIRED CONFIGURATION
# ============================================

# Server
PORT=3005
NODE_ENV=development

# Database (Docker Compose defaults)
DATABASE_URL=postgresql://otto:otto_dev_password@localhost:5433/otto_cloud

# Redis (Docker Compose defaults)
REDIS_URL=redis://localhost:6379

# Authentication - REQUIRED
# Get these from https://dashboard.clerk.com
# 1. Create a new application
# 2. Go to API Keys in the sidebar
# 3. Copy the keys below
CLERK_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx
CLERK_PUBLISHABLE_KEY=pk_test_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# ============================================
# OPTIONAL CONFIGURATION
# ============================================

# GitHub Integration (for repository sync)
GITHUB_APP_ID=
GITHUB_APP_PRIVATE_KEY=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=

# Stripe (for billing)
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=

# AWS S3 (for file storage)
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_REGION=us-east-1
S3_BUCKET=

# LLM Provider Keys (for agent execution)
ANTHROPIC_API_KEY=
OPENAI_API_KEY=

# Kubernetes (for production agent execution)
K8S_NAMESPACE=otto-agents
K8S_SERVICE_ACCOUNT=otto-agent-runner
```

#### Frontend Environment (`client/.env`)

Create a `client/.env` file:

```bash
# API endpoint
VITE_API_URL=http://localhost:3005

# Clerk Publishable Key (same as backend)
VITE_CLERK_PUBLISHABLE_KEY=pk_test_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

---

### Troubleshooting

#### Docker Issues

```bash
# If containers won't start, try:
docker-compose down -v  # Remove volumes and reset
npm run docker:up       # Start fresh

# Check container logs:
docker logs otto-postgres
docker logs otto-redis
```

#### Database Issues

```bash
# Reset database completely:
docker-compose down -v
npm run docker:up
npm run db:migrate

# View database with GUI:
npm run db:studio
```

#### Port Conflicts

| Service | Default Port | Alternative |
|---------|--------------|-------------|
| Backend | 3005 | Change `PORT` in `.env` |
| Frontend | 5173 | Vite auto-selects next available |
| PostgreSQL | 5433 | Change in `docker-compose.yml` |
| Redis | 6379 | Change in `docker-compose.yml` |

#### Common Errors

| Error | Solution |
|-------|----------|
| `CLERK_SECRET_KEY is required` | Add Clerk keys to `.env` file |
| `Connection refused on port 5433` | Run `npm run docker:up` first |
| `Redis connection failed` | Ensure Docker is running |
| `Module not found` | Run `npm install` again |

## API Reference

Base URL:
- Production: `https://api.ottoagent.dev`
- Development: `http://localhost:3005`

### Authentication

All API requests require authentication via:
- **Bearer Token**: Clerk JWT token
- **API Key**: `Authorization: Bearer otto_xxxxx`

Include organization context: `X-Organization-Id: <org_id>`

### Key Endpoints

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

### WebSocket API

Connect to `ws://localhost:3005/ws?token=<jwt>` for real-time updates.

```javascript
// Subscribe to run logs
{ "type": "subscribeRun", "data": { "runId": "run_abc123" } }

// Receive log updates
{ "type": "run.log", "data": { "runId": "run_abc123", "content": "..." } }
```

## Development

### Docker Services

The project uses Docker Compose for local development dependencies.

**Start services:**

```bash
# Start PostgreSQL (port 5433) and Redis (port 6379)
npm run docker:up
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

**Note:** PostgreSQL runs on port 5433 to avoid conflicts with local PostgreSQL installations.

### Running Tests

```bash
# Run all tests
npm test

# Run SaaS API tests
npm run test:api

# Run dashboard tests
npm run test:dashboard
```

### Database Migrations

```bash
# Generate migration from schema changes
npm run db:generate

# Apply migrations
npm run db:migrate

# Open Drizzle Studio
npm run db:studio
```

## Desktop Credential Sync

Otto includes a desktop client that automatically syncs your Claude CLI credentials to the server, enabling seamless authentication for SaaS users.

### Quick Start

**Windows:**
```bash
# Login (one-time)
npm run sync:login

# Start syncing
npm run sync:start

# Or double-click: tools\credential-sync\otto-sync.bat
```

**macOS/Linux:**
```bash
# Login (one-time)
npm run sync:login

# Start syncing
npm run sync:start

# Or run: ./tools/credential-sync/otto-sync.sh
```

### Features

- **OAuth Authentication** - Authenticates via Clerk (same as web UI)
- **Auto-Sync** - Watches for credential file changes and syncs automatically
- **Keep-Alive** - Pings Claude CLI to keep credentials fresh
- **Background Mode** - Run as daemon with `npm run sync:daemon`

### Commands

| Command | Description |
|---------|-------------|
| `npm run sync:login` | Login to Otto server |
| `npm run sync:start` | Start syncing (interactive) |
| `npm run sync:status` | Show current sync status |
| `npm run sync:daemon` | Run as background daemon |

See [tools/credential-sync/README.md](tools/credential-sync/README.md) for more details.

## Production Deployment

See [docs/deployment.md](docs/deployment.md) for:
- Docker Compose deployment
- Kubernetes deployment with Helm
- SSL/TLS configuration
- Monitoring setup (Prometheus/Grafana)
- Database migrations and backups

## Documentation

| Document | Description |
|----------|-------------|
| [docs/architecture.md](docs/architecture.md) | System architecture |
| [docs/api.md](docs/api.md) | REST API & WebSocket reference |
| [docs/configuration.md](docs/configuration.md) | Environment variables |
| [docs/deployment.md](docs/deployment.md) | Production deployment |

---

## Otto CLI (Local Agent Runner)

Otto CLI is a minimal, file-based agent loop for running autonomous coding agents locally. It's useful for development and testing before deploying to Otto Agent.

### How It Works

Otto treats **files and git** as memory, not the model context:

- **PRD (JSON)** - Defines stories, quality gates, and status
- **Loop** - Executes one story per iteration
- **State** - Persists in `.otto/` directory

![Otto architecture](diagram.svg)

### CLI Installation

After cloning the repository:

```bash
npm link
```

### CLI Commands

| Command | Description |
|---------|-------------|
| `otto prd ["<request>"]` | Generate a PRD JSON file via agent |
| `otto build [n]` | Run n build iterations (default: continuous) |
| `otto config` | Configure or change default agent |
| `otto dashboard` | Start the local dashboard web server |
| `otto-watch [n]` | Run build with watchdog (auto-restart on hang) |

### Supported Agents

| Agent | Install Command |
|-------|-----------------|
| Claude | `curl -fsSL https://claude.ai/install.sh \| bash` |
| Codex | `npm i -g @openai/codex` |
| Droid | `curl -fsSL https://app.factory.ai/cli \| sh` |
| OpenCode | `curl -fsSL https://opencode.ai/install.sh \| bash` |

### CLI Quick Start

```bash
# 1. Navigate to your project
cd my-project

# 2. Generate a PRD (first run prompts for agent selection)
otto prd "A task management app with projects and due dates"

# 3. Build one story at a time
otto build 1
```

### CLI Features

- **Web Dashboard** - Real-time monitoring UI (`otto dashboard`)
- **Watchdog Mode** - Auto-detects hung processes and restarts (`otto-watch`)
- **Rate Limit Handling** - Detects Claude rate limits and auto-waits
- **Automatic Retry** - Transient errors trigger automatic retries with exponential backoff
- **Story Blocking** - Stories that fail repeatedly are automatically blocked
- **Git Cleanup** - Failed iterations automatically clean up uncommitted changes

### State Files

All state is stored in `.otto/` in your project:

| File | Purpose |
|------|---------|
| `progress.md` | Append-only progress log |
| `guardrails.md` | Lessons learned ("Signs") |
| `activity.log` | Activity and timing log |
| `errors.log` | Repeated failures and notes |
| `runs/` | Raw run logs and summaries |

---

> **Inspired by:** [@iannuttall/ralph](https://github.com/iannuttall/ralph) - the original file-based agent loop concept.

## License

Proprietary - All rights reserved.
