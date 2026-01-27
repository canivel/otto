# Otto Architecture

This document describes the technical architecture of the Otto SaaS platform.

## System Overview

Otto is a multi-tier application designed for running autonomous AI coding agents at scale. It consists of four main components:

```
┌─────────────────────────────────────────────────────────────────┐
│                    Frontend (React/Vite)                         │
│                  client/ - port 5173 (dev)                       │
└──────────────────────────┬──────────────────────────────────────┘
                           │ REST API + WebSocket
┌──────────────────────────┴──────────────────────────────────────┐
│                    Backend API (Express)                         │
│                     src/ - port 3000                             │
│                                                                  │
│  ├─ REST API Endpoints                                          │
│  ├─ WebSocket Server (Real-time updates)                        │
│  ├─ Authentication (Clerk)                                      │
│  ├─ Rate Limiting (Redis)                                       │
│  └─ Task Queue (BullMQ + Redis)                                 │
└──────────────────────────┬──────────────────────────────────────┘
                           │
┌──────────────────────────┴──────────────────────────────────────┐
│                 Infrastructure & Services                        │
│                                                                  │
│  ├─ PostgreSQL Database (Drizzle ORM)                           │
│  ├─ Redis (Cache, Queues, Rate Limiting)                        │
│  ├─ GitHub Integration (OAuth, Webhooks)                        │
│  ├─ Stripe Billing                                              │
│  ├─ Kubernetes Agent Runner                                     │
│  └─ S3-compatible Storage (Artifacts)                           │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│                     CLI (@otto-agent/cli)                        │
│                        cli/src/                                  │
│                                                                  │
│  ├─ Device Code Flow Authentication                             │
│  ├─ Project Management                                          │
│  ├─ Run Management                                              │
│  └─ WebSocket Client for Live Logs                              │
└──────────────────────────────────────────────────────────────────┘
```

## Component Details

### Backend API (Express)

The backend is built with Express.js and TypeScript, providing:

- **REST API**: CRUD operations for organizations, projects, PRDs, stories, and runs
- **WebSocket Server**: Real-time updates for run logs and status changes
- **Authentication**: Clerk-based JWT authentication with API key support
- **Rate Limiting**: Redis-backed distributed rate limiting
- **Task Queue**: BullMQ for background job processing

#### Key Directories

```
src/
├── config/          # Environment configuration
├── db/
│   └── schema/      # Drizzle ORM schema definitions
├── middleware/      # Express middleware (auth, rate limit, etc.)
├── routes/          # API route handlers
├── services/        # Business logic services
├── workers/         # Background job workers
├── queues/          # BullMQ queue definitions
└── websocket/       # WebSocket server implementation
```

### Frontend (React)

A modern React application with:

- **Framework**: React 19 + TypeScript + Vite
- **Styling**: Tailwind CSS + shadcn/ui components
- **State**: Zustand for client state
- **Auth**: Clerk React SDK

#### Key Pages

| Page | Description |
|------|-------------|
| Dashboard | Project overview and statistics |
| Projects | List and manage projects |
| Project Detail | PRD editor, story kanban, run history |
| Settings | User and project settings |
| Billing | Subscription and usage management |

### CLI

A Node.js CLI for interacting with Otto from the terminal:

- **Framework**: Commander.js
- **Auth**: Device code flow (OAuth 2.0)
- **Features**: Project management, run creation, live log streaming

### Agent Runner

Kubernetes-based agent execution:

- **Isolation**: Each run gets its own pod
- **Resource Limits**: CPU/memory limits per agent type
- **Log Streaming**: Real-time log capture via Kubernetes API
- **Cleanup**: Automatic pod cleanup after completion

## Data Flow

### Run Execution Flow

```
1. User creates run (API/CLI/UI)
        │
        ▼
2. Run record created in database (status: pending)
        │
        ▼
3. Job added to BullMQ queue
        │
        ▼
4. Worker picks up job
        │
        ▼
5. K8s pod created with agent container
        │
        ▼
6. Agent clones repo and executes
        │
        ▼
7. Logs streamed to database + WebSocket
        │
        ▼
8. Agent commits changes
        │
        ▼
9. Run completed (status: success/failed)
        │
        ▼
10. Pod cleaned up
```

### Real-time Updates

```
┌─────────┐     ┌─────────┐     ┌─────────┐
│  Client │◄────│   WS    │◄────│  Worker │
│  (UI)   │     │ Server  │     │  (Job)  │
└─────────┘     └─────────┘     └─────────┘
     │               │               │
     │  subscribe    │               │
     │──────────────►│               │
     │               │               │
     │               │   run.log     │
     │   run.log     │◄──────────────│
     │◄──────────────│               │
     │               │               │
```

## Database Schema

### Core Tables

| Table | Purpose |
|-------|---------|
| users | User accounts (synced from Clerk) |
| organizations | Organizations/teams |
| org_memberships | User-org relationships |
| projects | Projects within organizations |
| prds | Product Requirement Documents |
| stories | Stories within PRDs |
| runs | Execution runs |
| run_logs | Log entries for runs |

### Supporting Tables

| Table | Purpose |
|-------|---------|
| api_keys | API keys for programmatic access |
| webhooks | Webhook configurations |
| webhook_deliveries | Webhook delivery history |
| github_installations | GitHub App installations |
| usage_records | Usage tracking for billing |
| audit_logs | Audit trail of actions |
| device_codes | CLI device flow auth codes |

## Authentication

### Web Application

1. User signs in via Clerk
2. Clerk issues JWT token
3. Token validated by backend middleware
4. User info and org context set on request

### CLI

1. CLI requests device code from API
2. User visits verification URL
3. User approves in browser
4. CLI polls for access token
5. Token stored locally for subsequent requests

### API Keys

1. User creates API key in dashboard
2. Key hashed and stored in database
3. Key included in Authorization header
4. Backend validates hash and loads user context

## Scaling Considerations

### Horizontal Scaling

- **API Servers**: Stateless, scale horizontally behind load balancer
- **Workers**: Scale based on queue depth
- **WebSocket**: Sticky sessions or Redis pub/sub for multi-instance

### Database

- **PostgreSQL**: Read replicas for scaling reads
- **Redis**: Cluster mode for high availability
- **Indexes**: Optimized for common query patterns

### Kubernetes

- **Namespaces**: Per-organization isolation
- **Resource Quotas**: Prevent runaway resource usage
- **Pod Autoscaling**: Scale agent pods based on demand

## Security

### Authentication

- Clerk for identity management
- JWT tokens with short expiration
- API keys with hashed storage

### Authorization

- Organization-based access control
- Role-based permissions (admin, member)
- Resource-level checks in services

### Data Protection

- TLS for all connections
- Encrypted secrets in Kubernetes
- Audit logging for compliance

### Rate Limiting

- Per-user and per-organization limits
- Tiered limits based on subscription
- Redis-backed for distributed enforcement

## Orchestration System

Otto includes a fully autonomous multi-agent orchestration system that manages work assignment, health monitoring, and self-healing.

### Orchestrator Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    ORCHESTRATOR SERVICE                                  │
│                                                                          │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │ Main Loop (every 5 seconds)                                        │ │
│  │                                                                    │ │
│  │  ┌──────────────────┐    ┌──────────────────┐    ┌──────────────┐ │ │
│  │  │ Validate State   │───►│ Find Work        │───►│ Assign Agent │ │ │
│  │  │ (self-healing)   │    │ (by priority)    │    │ (by type)    │ │ │
│  │  └──────────────────┘    └──────────────────┘    └──────────────┘ │ │
│  │           │                      │                      │         │ │
│  │           ▼                      ▼                      ▼         │ │
│  │  ┌──────────────────┐    ┌──────────────────┐    ┌──────────────┐ │ │
│  │  │ Fix stale counts │    │ Check deps       │    │ Create run   │ │ │
│  │  │ Reset if needed  │    │ Skip blocked     │    │ Enqueue job  │ │ │
│  │  └──────────────────┘    └──────────────────┘    └──────────────┘ │ │
│  └────────────────────────────────────────────────────────────────────┘ │
│                                                                          │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │ Health Monitor Loop (every 60 seconds)                             │ │
│  │                                                                    │ │
│  │  ┌──────────────────┐    ┌──────────────────┐    ┌──────────────┐ │ │
│  │  │ Check Warnings   │───►│ Auto-Remediate   │───►│ Log Events   │ │ │
│  │  │ (all orgs)       │    │ (if possible)    │    │ (for audit)  │ │ │
│  │  └──────────────────┘    └──────────────────┘    └──────────────┘ │ │
│  └────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────┘
```

### Self-Healing Mechanism

The orchestrator validates and fixes stale state on every cycle:

```typescript
// Every 5 seconds:
1. Query all active orchestrations with activeRunCount > 0
2. For each, count actual pending/running runs in database
3. If counts don't match:
   - Log warning with stale vs actual count
   - Update activeRunCount to correct value
   - Clear currentRunId if no runs active
   - Log health event for monitoring
```

This prevents projects from becoming permanently stuck if a run completes but the count decrement fails.

### Health Events

All system events are logged to `system_health_events` table:

| Event Type | Trigger | Details |
|------------|---------|---------|
| `orchestrator_started` | Server boot | Config settings |
| `orchestrator_stopped` | Graceful shutdown | Run stats |
| `work_picked` | New run assigned | Story, agent type, priority |
| `stale_run_count_fixed` | State mismatch detected | Stale vs actual count |
| `stuck_run_detected` | Run inactive 5+ minutes | Run ID, duration |
| `recovery_succeeded` | Stuck run recovered | Recovery method |
| `recovery_failed` | Recovery unsuccessful | Error details |
| `auto_remediation_succeeded` | Auto-fix applied | Warning type |
| `projects_auto_paused` | Credentials expired | Affected projects |

### Orchestration Tables

| Table | Purpose |
|-------|---------|
| `project_orchestration` | Per-project orchestration state |
| `agents` | Agent definitions (type, capabilities) |
| `project_agents` | Agent assignments to projects |
| `agent_work_assignments` | Current work assignments |
| `system_health_events` | Health event log |

## Deployment Integration

Otto supports deploying user projects to cloud providers.

### Deployment Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    DEPLOYMENT SYSTEM                                     │
│                                                                          │
│  ┌───────────────────┐                                                  │
│  │ deployment_       │  Organization-level credentials                  │
│  │ providers         │  (AES-256-GCM encrypted)                         │
│  └─────────┬─────────┘                                                  │
│            │                                                             │
│            ▼                                                             │
│  ┌───────────────────┐                                                  │
│  │ project_          │  Per-project deployment config                   │
│  │ deployments       │  (provider, type, auto-deploy settings)          │
│  └─────────┬─────────┘                                                  │
│            │                                                             │
│            ▼                                                             │
│  ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────┐   │
│  │ development       │  │ staging           │  │ production        │   │
│  │ environment       │  │ environment       │  │ environment       │   │
│  └─────────┬─────────┘  └─────────┬─────────┘  └─────────┬─────────┘   │
│            │                      │                      │              │
│            ▼                      ▼                      ▼              │
│  ┌───────────────────┐  ┌───────────────────┐  ┌───────────────────┐   │
│  │ deployment_       │  │ deployment_       │  │ deployment_       │   │
│  │ secrets           │  │ secrets           │  │ secrets           │   │
│  │ (encrypted)       │  │ (encrypted)       │  │ (encrypted)       │   │
│  └───────────────────┘  └───────────────────┘  └───────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
```

### Provider Abstraction

All providers implement a common interface:

```typescript
interface DeploymentProvider {
  name: string;
  type: DeploymentProviderType;
  supportedProjectTypes: ProjectType[];

  deploy(options: DeployOptions): Promise<DeployResult>;
  getStatus(deploymentId: string): Promise<DeploymentStatus>;
  getLogs(deploymentId: string): Promise<string>;
  rollback(environmentId: string, targetDeploymentId: string): Promise<DeployResult>;
  cancel(deploymentId: string): Promise<boolean>;
  testCredentials(): Promise<boolean>;
}
```

### Supported Providers

| Provider | Type | Project Types |
|----------|------|---------------|
| Vercel | PaaS | frontend, fullstack, static |
| Railway | PaaS | backend, fullstack, api |
| Supabase | BaaS | backend (database/auth) |
| Clerk | Auth | frontend, fullstack (auth) |
| AWS ECS | Container | backend, api |
| AWS Lambda | Serverless | api, serverless |
| AWS S3+CloudFront | Static | frontend, static |
| GCP Cloud Run | Container | backend, api |
| GCP Firebase | BaaS | fullstack |
| Azure App Service | Container | backend, api |
| Azure Static Web Apps | Static | frontend, static |

### Deployment Tables

| Table | Purpose |
|-------|---------|
| `deployment_providers` | Organization-level provider credentials |
| `project_deployments` | Per-project deployment configuration |
| `deployment_environments` | Environment definitions (dev/staging/prod) |
| `deployment_secrets` | Encrypted environment variables |
| `deployment_runs` | Deployment history and logs |

### Auto-Deploy Flow

```
Story Completed
       │
       ▼
┌──────────────────┐
│ Check auto-deploy│
│ settings         │
└────────┬─────────┘
         │
    ┌────┴────┐
    │         │
    ▼         ▼
Preview    Production
Deploy     Deploy
    │         │
    ▼         ▼
Preview    Production
URL        URL
    │
    ▼
PM Agent
Validates
```
