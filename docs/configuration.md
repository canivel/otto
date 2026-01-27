# Otto Configuration

This document covers all configuration options for the Otto platform.

## Environment Variables

### Required Variables

```bash
# Server
PORT=3000
NODE_ENV=development|production|test

# Database
DATABASE_URL=postgresql://user:password@localhost:5432/otto_agent

# Authentication (Clerk)
CLERK_SECRET_KEY=sk_test_xxxxxxxxxxxx
CLERK_PUBLISHABLE_KEY=pk_test_xxxxxxxxxxxx

# Redis
REDIS_URL=redis://localhost:6379
```

### Optional Variables

```bash
# GitHub App Integration
GITHUB_APP_ID=123456
GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n..."
GITHUB_CLIENT_ID=Iv1.xxxxxxxx
GITHUB_CLIENT_SECRET=xxxxxxxx
GITHUB_WEBHOOK_SECRET=whsec_xxxxxxxx

# Stripe Billing
STRIPE_SECRET_KEY=sk_test_xxxxxxxxxxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxx
STRIPE_PRICE_ID_PRO=price_xxxx
STRIPE_PRICE_ID_TEAM=price_xxxx

# S3-compatible Storage (for artifacts)
S3_BUCKET=otto-artifacts
S3_REGION=us-east-1
S3_ENDPOINT=                          # Optional, for non-AWS S3
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=

# Kubernetes (for agent runner)
KUBECONFIG=                           # Optional, uses default if not set
K8S_NAMESPACE_PREFIX=otto-org-
K8S_AGENT_IMAGE=otto-agent-runner:latest
K8S_AGENT_CPU_LIMIT=2
K8S_AGENT_MEMORY_LIMIT=4Gi

# Logging
LOG_LEVEL=info|debug|warn|error
LOG_FORMAT=json|pretty

# Rate Limiting
RATE_LIMIT_ENABLED=true
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=100
```

## Configuration Files

### .env.example

Copy to `.env` and customize:

```bash
cp .env.example .env
```

### Database Configuration

Otto uses Drizzle ORM with PostgreSQL. The schema is defined in `src/db/schema/`.

**Connection Pooling:**

```bash
# Connection pool settings (via DATABASE_URL params)
DATABASE_URL=postgresql://user:pass@host:5432/db?pool_timeout=30&pool_size=20
```

### Redis Configuration

Redis is used for:
- Session caching
- Rate limiting
- Job queues (BullMQ)
- WebSocket pub/sub

```bash
# Standard Redis
REDIS_URL=redis://localhost:6379

# Redis with password
REDIS_URL=redis://:password@localhost:6379

# Redis Cluster
REDIS_URL=redis://node1:6379,node2:6379,node3:6379
```

## Agent Runner Configuration

### Supported Agents

| Agent | Description |
|-------|-------------|
| claude | Anthropic Claude CLI |
| openai | OpenAI Codex CLI |

### Kubernetes Pod Configuration

Agent pods are configured via environment variables:

```bash
# Resource limits
K8S_AGENT_CPU_LIMIT=2
K8S_AGENT_MEMORY_LIMIT=4Gi
K8S_AGENT_CPU_REQUEST=500m
K8S_AGENT_MEMORY_REQUEST=1Gi

# Timeouts
K8S_AGENT_TIMEOUT_SECONDS=3600       # 1 hour max per run
K8S_POD_STARTUP_TIMEOUT=300          # 5 min pod startup

# Image
K8S_AGENT_IMAGE=otto-agent-runner:latest
K8S_IMAGE_PULL_POLICY=IfNotPresent
K8S_IMAGE_PULL_SECRET=                # Optional registry secret
```

### Agent-Specific Configuration

```bash
# Claude Code CLI - uses OAuth authentication, no API key needed
# The CLI authenticates via `claude login` command

# OpenAI (only needed if using OpenAI agent)
OPENAI_API_KEY=sk-xxxx
OPENAI_MODEL=gpt-4-turbo
```

## Local Otto Loop Configuration

When using the local Otto loop (`.agents/otto/`), configure via:

### config.sh

```bash
# .agents/otto/config.sh

# Default agent (codex, claude, droid, opencode)
DEFAULT_AGENT="claude"

# Agent command override
AGENT_CMD=".agents/otto/claude-stream.sh {prompt}"

# Build settings
MAX_ITERATIONS=25
NO_COMMIT=false

# Stale story timeout (seconds, 0 to disable)
STALE_SECONDS=1800

# Retry settings
MAX_RETRIES=3
RETRY_DELAY=10
MAX_STORY_FAILURES=3

# Paths (relative to repo root)
PRD_PATH=".agents/tasks/prd.json"
PROGRESS_PATH=".otto/progress.md"
GUARDRAILS_PATH=".otto/guardrails.md"
ERRORS_LOG_PATH=".otto/errors.log"
ACTIVITY_LOG_PATH=".otto/activity.log"
TMP_DIR=".otto/.tmp"
RUNS_DIR=".otto/runs"
```

### agents.sh

```bash
# .agents/otto/agents.sh

# Claude CLI
AGENT_CLAUDE_CMD="claude --dangerously-skip-permissions -p --verbose < {prompt}"
AGENT_CLAUDE_INTERACTIVE_CMD="claude --dangerously-skip-permissions -"

# Codex CLI
AGENT_CODEX_CMD="codex exec --yolo --skip-git-repo-check -"
AGENT_CODEX_INTERACTIVE_CMD="codex --yolo {prompt}"

# Factory Droid
AGENT_DROID_CMD="droid exec --skip-permissions-unsafe -f {prompt}"
AGENT_DROID_INTERACTIVE_CMD="droid --skip-permissions-unsafe {prompt}"

# OpenCode
AGENT_OPENCODE_CMD="opencode run \"\$(cat {prompt})\""
AGENT_OPENCODE_INTERACTIVE_CMD="opencode --prompt {prompt}"
```

## Client Configuration

### Frontend Environment

Create `client/.env`:

```bash
# API URL
VITE_API_URL=http://localhost:3000

# Clerk
VITE_CLERK_PUBLISHABLE_KEY=pk_test_xxxx

# Feature Flags
VITE_ENABLE_BILLING=true
VITE_ENABLE_GITHUB=true
```

### Build Configuration

```bash
# Production build
npm run client:build

# Development
npm run client:dev
```

## Security Configuration

### Clerk Authentication

1. Create a Clerk application at https://clerk.com
2. Configure OAuth providers (Google, GitHub, etc.)
3. Set webhook endpoint: `https://api.otto.dev/api/auth/sync`
4. Copy API keys to environment

### API Key Settings

```bash
# API key prefix
API_KEY_PREFIX=otto_

# Key expiration (0 for no expiration)
API_KEY_DEFAULT_EXPIRATION_DAYS=0

# Max keys per organization
API_KEY_MAX_PER_ORG=10
```

### Rate Limiting

```bash
# Global settings
RATE_LIMIT_ENABLED=true
RATE_LIMIT_SKIP_SUCCESSFUL_REQUESTS=false

# Tier limits (requests per minute)
RATE_LIMIT_AUTH=10
RATE_LIMIT_RUNS=10
RATE_LIMIT_GENERAL=100

# Trusted IPs (skip rate limiting)
RATE_LIMIT_TRUSTED_IPS=127.0.0.1,::1
```

### CORS Configuration

```bash
# Allowed origins (comma-separated)
CORS_ORIGINS=http://localhost:5173,https://app.otto.dev

# Allow credentials
CORS_CREDENTIALS=true
```

## Billing Configuration

### Stripe Setup

1. Create products and prices in Stripe Dashboard
2. Configure webhook endpoint: `https://api.otto.dev/api/stripe/webhook`
3. Set environment variables

```bash
STRIPE_SECRET_KEY=sk_live_xxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxx

# Product IDs
STRIPE_PRICE_ID_FREE=price_free
STRIPE_PRICE_ID_PRO=price_pro
STRIPE_PRICE_ID_TEAM=price_team
```

### Plan Limits

Configure in code (`src/config/plans.ts`):

```typescript
export const PLANS = {
  free: {
    runsPerMonth: 50,
    tokensPerMonth: 1_000_000,
    projectsPerOrg: 3,
    membersPerOrg: 1,
  },
  pro: {
    runsPerMonth: 500,
    tokensPerMonth: 10_000_000,
    projectsPerOrg: 20,
    membersPerOrg: 5,
  },
  team: {
    runsPerMonth: -1, // unlimited
    tokensPerMonth: -1,
    projectsPerOrg: -1,
    membersPerOrg: -1,
  },
};
```

## Monitoring Configuration

### Prometheus Metrics

Metrics are exposed at `/metrics`:

```bash
# Enable metrics
METRICS_ENABLED=true

# Metric prefix
METRICS_PREFIX=otto_

# Include default Node.js metrics
METRICS_INCLUDE_DEFAULT=true
```

### Health Checks

```bash
# Health check endpoints
# GET /health      - Basic health
# GET /health/live - Liveness probe
# GET /health/ready - Readiness probe (checks DB, Redis)

# Timeout for dependency checks (ms)
HEALTH_CHECK_TIMEOUT=5000
```

### Logging

```bash
# Log level
LOG_LEVEL=info

# Log format
LOG_FORMAT=json          # json or pretty

# Request logging
LOG_REQUESTS=true
LOG_REQUEST_BODY=false   # Be careful with sensitive data
```

## Docker Compose Configuration

For local development:

```yaml
# docker-compose.yml
version: '3.8'

services:
  postgres:
    image: postgres:15
    environment:
      POSTGRES_USER: otto
      POSTGRES_PASSWORD: otto_dev_password
      POSTGRES_DB: otto_agent
    ports:
      - "5432:5432"
    volumes:
      - postgres_data:/var/lib/postgresql/data

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    volumes:
      - redis_data:/data

volumes:
  postgres_data:
  redis_data:
```

Start services:

```bash
docker-compose up -d
```

## Orchestrator Configuration

The orchestrator service manages autonomous work assignment and self-healing.

### Orchestrator Settings

```bash
# Orchestrator polling interval (ms) - how often to check for work
ORCHESTRATOR_POLL_INTERVAL_MS=5000          # Default: 5 seconds

# Maximum projects to process per cycle
ORCHESTRATOR_MAX_CONCURRENT_PROJECTS=10     # Default: 10

# Auto-start orchestrator on server boot
ORCHESTRATOR_AUTO_START=true                # Default: true

# Warnings check interval (ms) - how often to check system health
ORCHESTRATOR_WARNINGS_CHECK_INTERVAL_MS=60000  # Default: 60 seconds

# Auto-remediation - automatically fix issues when possible
ORCHESTRATOR_AUTO_REMEDIATE=true            # Default: true
```

### Self-Healing Configuration

The orchestrator includes automatic self-healing that runs on every cycle:

| Feature | Default | Description |
|---------|---------|-------------|
| Stale run count fix | Always on | Validates `activeRunCount` against actual runs |
| Stuck run detection | 60s interval | Detects runs with no activity for 5+ min |
| Auto-recovery | Enabled | Attempts to recover stuck runs |
| Credential check | 60s interval | Checks for expired Claude credentials |
| Auto-pause | Enabled | Pauses projects when credentials expire |

### Health Event Types

Events logged to `system_health_events` table:

```typescript
type HealthEventType =
  | 'stuck_run_detected'
  | 'recovery_attempted'
  | 'recovery_succeeded'
  | 'recovery_failed'
  | 'orphan_pod_cleaned'
  | 'worker_stalled'
  | 'queue_backed_up'
  | 'orchestrator_started'
  | 'orchestrator_stopped'
  | 'story_reopened'
  | 'priority_changed'
  | 'agent_assigned'
  | 'work_picked'
  | 'stale_run_count_fixed'
  | 'auto_remediation_succeeded'
  | 'auto_remediation_failed'
  | 'projects_auto_paused';
```

## Deployment Provider Configuration

Configure deployment providers at the organization level.

### Supported Providers

| Provider Type | Environment Variable Prefix | Description |
|--------------|----------------------------|-------------|
| `vercel` | VERCEL_ | Vercel PaaS deployments |
| `railway` | RAILWAY_ | Railway PaaS deployments |
| `supabase` | SUPABASE_ | Supabase BaaS |
| `clerk` | CLERK_ | Clerk authentication |
| `aws_ecs` | AWS_ | AWS ECS containers |
| `aws_lambda` | AWS_ | AWS Lambda functions |
| `aws_s3_cloudfront` | AWS_ | AWS S3 + CloudFront |
| `gcp_cloud_run` | GCP_ | GCP Cloud Run |
| `gcp_firebase` | FIREBASE_ | GCP Firebase |
| `azure_app_service` | AZURE_ | Azure App Service |
| `azure_static_web_apps` | AZURE_ | Azure Static Web Apps |

### Provider Credentials

Provider credentials are stored encrypted (AES-256-GCM) in the database. Configure the encryption key:

```bash
# Encryption key for provider credentials (32 bytes, base64 encoded)
# Generate with: openssl rand -base64 32
DEPLOYMENT_ENCRYPTION_KEY=your_base64_encoded_32_byte_key
```

### Provider-Specific Environment Variables

Each provider requires specific environment variables when deploying:

#### Vercel
```bash
VERCEL_TOKEN=your_vercel_api_token
VERCEL_TEAM_ID=team_optional        # Optional for team deployments
```

#### Railway
```bash
RAILWAY_TOKEN=your_railway_api_token
```

#### Supabase
```bash
SUPABASE_ACCESS_TOKEN=your_access_token
SUPABASE_REFRESH_TOKEN=optional_refresh_token
SUPABASE_ORGANIZATION_ID=optional_org_id
```

#### Clerk
```bash
CLERK_SECRET_KEY=sk_live_xxx
CLERK_PUBLISHABLE_KEY=pk_live_xxx
```

#### AWS (ECS, Lambda, S3+CloudFront)
```bash
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=your_secret_key
AWS_REGION=us-east-1
AWS_ROLE_ARN=arn:aws:iam::...        # Optional role to assume
```

#### GCP (Cloud Run, Firebase)
```bash
GCP_PROJECT_ID=your_project_id
GCP_CLIENT_EMAIL=service-account@project.iam.gserviceaccount.com
GCP_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n..."
GCP_REGION=us-central1
```

#### Azure (App Service, Static Web Apps)
```bash
AZURE_SUBSCRIPTION_ID=your_subscription_id
AZURE_TENANT_ID=your_tenant_id
AZURE_CLIENT_ID=your_client_id
AZURE_CLIENT_SECRET=your_client_secret
AZURE_RESOURCE_GROUP=optional_resource_group
```

### Project Environment Variables

These variables are automatically suggested based on provider selection:

| Provider | Variables |
|----------|-----------|
| Clerk | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL` |
| Supabase | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_WEBHOOK_SECRET` |
| Firebase | `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET` |
| AWS | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `AWS_S3_BUCKET` |
| GCP | `GCP_PROJECT_ID`, `GCP_SERVICE_ACCOUNT_KEY`, `GCP_REGION` |
