# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Otto Agent is an autonomous AI coding agent platform that enables teams to run AI agents at scale. It consists of:
- **Backend API** (Express.js) - REST API with WebSocket support for real-time updates
- **Frontend** (React 19 + Vite) - Dashboard at `client/`
- **CLI** - Local agent runner and npm package at `cli/`
- **Agent Execution** - Kubernetes-based isolated pods for running agents

## Critical Architecture Rule

**NEVER use `ANTHROPIC_API_KEY` or any direct LLM API keys in Otto core.**

All AI interactions in Otto MUST use Claude Code credentials (OAuth tokens) via:
- `claude` CLI with `CLAUDE_CODE_OAUTH_TOKEN` environment variable
- Claude Code SDK with OAuth authentication

This applies to: bug triage, PRD analysis, story generation, PM Agent monitoring, evaluation, and all AI-powered features.

**Exception:** Projects *created by* Otto (e.g., deployed chatbots) can use their own API keys as project secrets.

## Development Commands

```bash
# Start services (requires 3 terminals)
npm run docker:up       # Terminal 1: PostgreSQL (5433) + Redis (6379)
npm run dev             # Terminal 2: Backend API (localhost:3005)
npm run client:dev      # Terminal 3: React frontend (localhost:5173)

# Database
npm run db:migrate      # Apply migrations
npm run db:generate     # Generate migration from schema changes
npm run db:studio       # Open Drizzle Studio GUI

# Testing
npm test                # Run all Vitest unit tests
npm run test:watch      # Watch mode
npm run test:cli        # CLI smoke tests
npm run test:dashboard  # Dashboard tests

# Code quality
npm run lint            # ESLint
npm run typecheck       # TypeScript validation

# Build
npm run build           # Backend TypeScript compilation
npm run client:build    # Frontend production build
```

## Architecture

### Backend Structure (`src/`)
- **routes/** - 45+ API endpoint handlers
- **services/** - 70+ business logic services (orchestrator, health monitor, PM agent, etc.)
- **db/schema/** - 37 Drizzle ORM table definitions
- **workers/** - BullMQ job processors (run, evaluation, PM monitor)
- **queues/** - Job queue definitions
- **websocket/** - Real-time update handlers
- **middleware/** - Auth (Clerk), rate limiting, org context

### Frontend Structure (`client/src/`)
- **pages/** - Route components
- **components/** - UI including Kanban, Terminal (XTerm.js), PRD Editor, Monaco code editor
- **contexts/** - React Context state
- Uses Tailwind CSS 4 + shadcn/ui components

### Key Services
| Service | Purpose |
|---------|---------|
| `orchestratorService` | Autonomous work picker loop (every 5s) |
| `healthMonitorService` | Stuck run detection, self-healing (every 60s) |
| `pmAgentMonitorService` | PM validation of completed work |
| `bugTriageService` | AI-powered bug analysis using Claude CLI |
| `runService` | Agent run execution and logging |
| `claudeAuthService` | OAuth token management |
| `k8sService` | Kubernetes pod lifecycle |

### Job Queues (BullMQ + Redis)
- `runQueue` - Agent run execution
- `evaluationQueue` - Run result evaluation
- `pmMonitorQueue` - PM agent validation
- `featureRequestQueue` - Feature request processing

## Key Patterns

### Claude Code CLI Usage
```typescript
import { spawn } from 'child_process';

const env = {
  ...process.env,
  CLAUDE_CODE_OAUTH_TOKEN: oauthToken,
  NO_COLOR: '1',
};

const child = spawn('claude', ['--print'], { env, shell: true });
child.stdin.write(prompt);
child.stdin.end();
```

### Organization Context
All API requests require `X-Organization-Id` header. The `orgContextMiddleware` extracts and validates this.

### Authentication
- Primary: Clerk JWT tokens (OAuth flow)
- Secondary: API keys (`Authorization: Bearer otto_xxxxx`)

## Database

PostgreSQL 16 with Drizzle ORM. Schema files in `src/db/schema/`.

Default local connection: `postgresql://otto:otto_dev_password@localhost:5433/otto_cloud`

## Agent Types

| Type | Purpose |
|------|---------|
| `product_manager` | Validates work, reviews acceptance criteria |
| `backend_developer` | APIs, databases, server-side logic |
| `frontend_developer` | React, TypeScript, UI components |
| `devops_engineer` | CI/CD, infrastructure, deployment |
| `qa_engineer` | Testing, quality assurance |
| `architect` | System design decisions |

## Environment Variables

Required in `.env`:
- `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY` - Authentication
- `DATABASE_URL` - PostgreSQL connection
- `REDIS_URL` - Redis for queues/caching
- `CLAUDE_CREDENTIAL_ENCRYPTION_KEY` - AES-256-GCM key for stored credentials

Optional: GitHub App credentials, Stripe keys, AWS S3, Kubernetes config.

Frontend requires `client/.env` with `VITE_CLERK_PUBLISHABLE_KEY`.
