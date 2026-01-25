# Progress Log
Started: Tue, Jan 20, 2026  7:33:32 PM

## Codebase Patterns
- ESLint config uses .cjs extension for ES module projects
- src/ contains TypeScript source, dist/ contains compiled output
- vitest for testing with supertest for HTTP endpoint tests
- Express server exports `app` for testing, `startServer()` for production
- Drizzle schema files use .js extensions in imports (NodeNext module resolution), db scripts use tsx
- BullMQ uses connection URL string (not Redis instance) to avoid ioredis version conflicts
- Client (React) lives in client/ with separate package.json. Root scripts use --prefix client
- CLI lives in cli/ with separate package.json (@otto-cloud/cli). Uses commander + chalk for CLI framework.

---

### US-001: Initialize greenfield project with Node.js + TypeScript
- Commit: 72de70f feat(US-001): Initialize greenfield project with Node.js + TypeScript
- Key files: src/index.ts, tsconfig.json, .eslintrc.cjs, vitest.config.ts, package.json
- Notes: Added ES module support ("type": "module"), renamed bin/otto to bin/otto.cjs

### US-002: Set up project directory structure
- Commit: 89525a2 feat(US-002): Set up project directory structure
- Key files: src/routes/index.ts, src/services/index.ts, src/middleware/index.ts, src/models/index.ts, src/utils/index.ts, src/types/index.ts, src/config/index.ts
- Notes: Config module loads PORT and NODE_ENV with getEnvVar helper functions

### US-003: Configure Supabase PostgreSQL connection
- Commit: 7174364 feat(US-003): Configure Supabase PostgreSQL connection
- Key files: src/db/index.ts, src/db/schema/index.ts, drizzle.config.ts, package.json
- Notes: Drizzle ORM with pg, scripts db:generate/db:migrate/db:push, healthCheck() returns version

### US-004: Create Organization and User database schemas
- Commit: 19eae4f feat(US-004): Create Organization and User database schemas
- Key files: src/db/schema/organizations.ts, users.ts, orgMemberships.ts, drizzle/0000_cold_golden_guardian.sql
- Notes: Drizzle db:generate scripts use tsx for ESM compatibility. Enums: plan (free|starter|pro|enterprise), role (owner|admin|member)

### US-005: Create Project and PRD database schemas
- Commit: 65a6539 feat(US-005): Create Project and PRD database schemas
- Key files: src/db/schema/projects.ts, prds.ts, stories.ts, drizzle/0001_broken_sharon_ventura.sql
- Notes: New enums: agent (claude|openai), project_status, story_status. Composite unique constraints on (org_id, slug), (project_id, version), (prd_id, story_id)

### US-006: Create Run and RunLog database schemas
- Commit: 4392dfc feat(US-006): Create Run and RunLog database schemas
- Key files: src/db/schema/runs.ts, runLogs.ts, artifacts.ts, drizzle/0002_stormy_titania.sql
- Notes: New enums: run_status (pending|running|success|failed|cancelled), log_type (stdout|stderr|system). Composite index on run_logs(run_id, timestamp)

### US-007: Create GitHub, Webhook, and API Key schemas
- Commit: 0414523 feat(US-007): Create GitHub, Webhook, and API Key schemas
- Key files: src/db/schema/githubInstallations.ts, webhooks.ts, webhookDeliveries.ts, apiKeys.ts, drizzle/0003_nasty_lockjaw.sql
- Notes: installationId uses bigint with unique constraint. Webhook secret stored as text (encrypted). API keyHash for hashed storage.

### US-008: Create UsageRecord and AuditLog schemas
- Commit: 305c8bd feat(US-008): Create UsageRecord and AuditLog schemas
- Key files: src/db/schema/usageRecords.ts, auditLogs.ts, drizzle/0004_sudden_captain_universe.sql
- Notes: UsageRecord for billing (orgId, recordedAt) index. AuditLog for SOC 2 with (orgId, createdAt) and (resourceType, resourceId) indexes.

### US-009: Integrate Clerk authentication
- Commit: e1236bc feat(US-009): Integrate Clerk authentication
- Key files: src/middleware/auth.ts, src/middleware/requireAuth.ts, src/services/userService.ts, src/routes/auth.ts
- Notes: @clerk/express middleware with clerkMiddleware() for global auth. requireAuth middleware returns 401 for unauthenticated. syncUserFromClerk creates/updates local user from Clerk data. Tests mock @clerk/express at module level.

### US-010: Implement Clerk organization sync
- Commit: c13cc6a feat(US-010): Implement Clerk organization sync
- Key files: src/services/organizationService.ts, src/routes/organizations.ts, src/middleware/requireAuth.ts
- Notes: syncOrgFromClerk/syncMembershipFromClerk functions. Endpoints: POST /api/orgs/sync, GET /api/orgs, GET /api/orgs/:orgId (returns 403 for non-members). requireAuth now extracts orgId/orgRole from Clerk session.

### US-011: Create organization context middleware
- Commit: 98d6d89 feat(US-011): Create organization context middleware
- Key files: src/middleware/orgContext.ts, src/types/express.d.ts
- Notes: requireOrgContext middleware reads orgId from Clerk session or x-org-id header. Validates membership and attaches user/org/membership to req. Returns 400 for missing context, 403 for non-members.

### US-012: Implement Projects CRUD API
- Commit: 8db09f6 feat(US-012): Implement Projects CRUD API
- Key files: src/services/projectService.ts, src/routes/projects.ts, src/index.ts
- Notes: Full CRUD with pagination. Auto-generates slug from name. Validates slug uniqueness within org (409 on duplicate). Soft delete via archived status. All mutations logged to audit_logs.

### US-013: Implement PRD CRUD API
- Commit: 98e5a5e feat(US-013): Implement PRD CRUD API
- Key files: src/services/prdService.ts, src/routes/prds.ts, src/index.ts
- Notes: PRD routes nested under /api/projects/:projectId/prd. Version history with auto-increment. Story extraction from PRD content with upsert. Validates Otto PRD format.

### US-014: Implement Stories API
- Commit: 6d6c844 feat(US-014): Implement Stories API
- Key files: src/services/storyService.ts, src/routes/stories.ts
- Notes: Story routes at /api/projects/:projectId/stories. Status filtering (open,done,blocked), dependency resolution in responses. completedAt auto-set on done status.

### US-015: Set up GitHub App integration
- Commit: 5b0034d feat(US-015): Set up GitHub App integration
- Key files: src/services/githubService.ts, src/routes/github.ts
- Notes: @octokit/rest + @octokit/auth-app. Endpoints: /api/github/install-url, /callback, /repos, /installation. getInstallationToken for repo access. 403 for no installation.

### US-016: Implement repository cloning service
- Commit: bbf1aef feat(US-016): Implement repository cloning service
- Key files: src/services/gitCloneService.ts, src/services/gitCloneService.test.ts
- Notes: simple-git for cloning. cloneRepo uses installation token for auth. Shallow clone to temp dir. cleanupRepo/cleanupAllRepos for tracking. Clear error messages for non-existent repo/branch.

### US-017: Create Runs API for starting agent execution
- Commit: 284da65 feat(US-017): Create Runs API for starting agent execution
- Key files: src/services/runService.ts, src/routes/runs.ts
- Notes: POST/GET /api/projects/:projectId/runs endpoints. Auto-selects next open story with dependency resolution. Returns 400 when no open stories. Status filtering and pagination supported.

### US-018: Implement run execution queue with BullMQ
- Commit: f5a28bf feat(US-018): Implement run execution queue with BullMQ
- Key files: src/queues/runQueue.ts, src/workers/runWorker.ts, src/config/index.ts
- Notes: BullMQ queue with exponential backoff retry (3 attempts). Worker updates run status to 'running'. Job progress tracking (0-100%). Queue job on run creation.

### US-019: Implement Kubernetes pod execution
- Commit: 868e69e feat(US-019): Implement Kubernetes pod execution
- Key files: src/services/k8sService.ts, src/workers/runWorker.ts, src/config/index.ts
- Notes: @kubernetes/client-node for K8s API. Namespace per org for isolation. Resource limits on pods. runWorker creates pod, waits for completion, cleans up.

### US-020: Create agent execution container images
- Commit: cb89a65 feat(US-020): Create agent execution container images
- Key files: docker/agent-runner/Dockerfile, docker/agent-runner/entrypoint.sh, docker/agent-runner/README.md
- Notes: Dockerfile with Node.js 20, Python 3, git, build tools. Installs Claude CLI and OpenAI SDK. Entrypoint validates API keys. Runs as non-root user (UID 1000).

### US-021: Implement prompt generation for runs
- Commit: 8128717 feat(US-021): Implement prompt generation for runs
- Key files: src/services/promptService.ts, src/workers/runWorker.ts
- Notes: generatePrompt function with project context, story, acceptance criteria, quality gates, recent progress. StoryValidationError for missing data. Prompt stored in run metadata.

### US-022: Implement run log streaming to database
- Commit: 1e906d3 feat(US-022): Implement run log streaming to database
- Key files: src/services/runLogService.ts, src/workers/runWorker.ts
- Notes: appendLog batches inserts (100 entries max, 1s timeout). parseLogLine classifies stdout/stderr/system. runWorker streams logs during execution with flushLogs on termination.

### US-023: Implement run completion and git commit
- Commit: a502dfd feat(US-023): Implement run completion and git commit
- Key files: docker/agent-runner/entrypoint.sh, src/workers/runWorker.ts, src/services/gitCommitService.ts, src/services/storyService.ts
- Notes: Git commit/push in pod via entrypoint.sh. Worker parses `[OTTO_COMMIT_RESULT] SUCCESS <sha>` from logs. Updates run.commitSha and story.status='done'.

### US-024: Set up WebSocket server for real-time updates
- Commit: c37c3e9 feat(US-024): Set up WebSocket server for real-time updates
- Key files: src/websocket/index.ts, src/websocket/index.test.ts, src/index.ts
- Notes: OttoWebSocketServer class with Clerk token auth (verifyToken). Room system for org/project/run scopes. Broadcast helpers. Heartbeat (30s) and cleanup (60s timeout).

### US-025: Implement real-time run log streaming via WebSocket
- Commit: 377970e feat(US-025): Implement real-time run log streaming via WebSocket
- Key files: src/websocket/handlers/runLogs.ts, src/websocket/handlers/runLogs.test.ts, src/websocket/index.ts
- Notes: subscribeRun handler with 500ms polling. Rate limiting (10 msgs/sec). Org membership validation for access control. Cleanup on disconnect.

### US-026: Set up React frontend with Vite and TypeScript
- Commit: 569877e feat(US-026): Set up React frontend with Vite and TypeScript
- Key files: client/, vite.config.ts, package.json (scripts), AGENTS.md
- Notes: Vite + React 19 + TypeScript template. Tailwind CSS v4 with @tailwindcss/vite. shadcn/ui initialized. Path aliases @/*. Proxy /api and /ws to backend. BrowserRouter with placeholder pages.

### US-027: Integrate Clerk authentication in frontend
- Commit: 07684f1 feat(US-027): Integrate Clerk authentication in frontend
- Key files: client/src/providers/ClerkProvider.tsx, pages/LoginPage.tsx, pages/SignupPage.tsx, components/UserButton.tsx, App.tsx
- Notes: @clerk/clerk-react with env-based publishable key. Protected routes via SignedIn/SignedOut. AuthSync calls /api/auth/sync after login. User redirected to /login if unauthenticated.

### US-041: Integrate Stripe for billing
- Commit: e2483d2 feat(US-041): Integrate Stripe for billing
- Key files: src/services/stripeService.ts, src/routes/stripe.ts, src/config/index.ts, src/services/organizationService.ts
- Notes: Stripe v20+ with Billing Meters API. createCustomer/getOrCreateCustomer, createCheckoutSession, createUsageRecord (meter events). Org sync auto-creates Stripe customer. POST /api/stripe/checkout, /webhook endpoints.

### US-042: Implement usage tracking and metered billing
- Commit: 9c6bc08 feat(US-042): Implement usage tracking and metered billing
- Key files: src/services/usageService.ts, src/routes/usage.ts, src/workers/runWorker.ts
- Notes: Records usage after run completion. Tracks tokens/cost, reports to Stripe via meter events. GET /api/orgs/:orgId/usage endpoint with aggregation. Failed runs track partial usage.

### US-046: Implement Webhooks management
- Commit: e30cdb8 feat(US-046): Implement Webhooks management
- Key files: src/services/webhookService.ts, src/routes/webhooks.ts
- Notes: CRUD for webhooks under /api/projects/:projectId/webhooks. HMAC-SHA256 signature verification. Exponential backoff retry (3 attempts). Events: run.started, run.completed, run.failed, story.completed.

### US-028: Implement organization switcher in frontend
- Commit: e7ff187 feat(US-028): Implement organization switcher in frontend
- Key files: client/src/components/OrgSwitcher.tsx, client/src/contexts/OrgContext.tsx, client/src/lib/api.ts
- Notes: Clerk OrganizationSwitcher integration. OrgContext syncs to /api/orgs/sync on org switch. API client adds x-org-id header. NoOrgPrompt for users without orgs.

### US-044: Implement API Keys management
- Commit: e662dc1 feat(US-044): Implement API Keys management
- Key files: src/services/apiKeyService.ts, src/routes/apiKeys.ts, src/middleware/apiKeyAuth.ts
- Notes: Secure API key generation (otto_ prefix, 256-bit entropy). SHA-256 hash stored, full key shown once. GET/POST/DELETE /api/api-keys. Dual-auth middleware supports Clerk + API key.

### US-043: Implement Billing page in frontend
- Commit: dec833d feat(US-043): Implement Billing page in frontend
- Key files: client/src/pages/BillingPage.tsx, client/src/components/ui/{card,table,skeleton,button}.tsx
- Notes: Billing page with usage summary cards, payment method display (masked), Stripe checkout integration, invoices table with download links, 7-day usage chart. No payment method shows setup prompt.

### US-045: Implement User Settings page
- Commit: 0ee6ad2 feat(US-045): Implement User Settings page
- Key files: client/src/pages/SettingsPage.tsx, client/src/components/ui/{tabs,input,label,switch,dialog,alert-dialog}.tsx
- Notes: Three tabs: Profile (Clerk UserProfile), API Keys (list/create/revoke with copy-once key), Preferences (dark mode/notifications in localStorage). Warning shown when revoking last key.

### US-048: Create CLI package structure
- Commit: d0dfefb feat(US-048): Create CLI package structure
- Key files: cli/package.json, cli/tsconfig.json, cli/src/index.ts, cli/bin/otto-cloud, cli/src/commands/
- Notes: Separate package @otto-cloud/cli with commander + chalk. Commands: login, logout, projects, runs. Build to cli/dist. Future auth implementation in US-049.

### US-047: Implement Project Settings page with webhooks
- Commit: 09a83b2 feat(US-047): Implement Project Settings page with webhooks
- Key files: client/src/components/ProjectSettings.tsx, src/routes/webhooks.ts, client/src/components/ui/{badge,select,textarea}.tsx
- Notes: Three tabs - General (name/description/agent), Webhooks (CRUD + test + delivery history), Danger Zone (delete with name confirmation). Added test webhook endpoint.

### US-029: Create main app layout and navigation
- Commit: d90c122 feat(US-029): Create main app layout and navigation
- Key files: client/src/layouts/AppLayout.tsx, PublicLayout.tsx, client/src/components/ui/tooltip.tsx
- Notes: Collapsible sidebar with Dashboard, Projects, Team, Billing, Settings nav items. Header with org switcher and user button. Dark mode toggle with localStorage persistence. PublicLayout for login/signup pages.

### US-049: Implement CLI authentication with device flow
- Commit: 29187ff feat(US-049): Implement CLI authentication with device flow
- Key files: cli/src/commands/login.ts, cli/src/commands/logout.ts, cli/src/utils/auth.ts, src/routes/device.ts, src/services/deviceCodeService.ts
- Notes: OAuth 2.0 Device Authorization Grant (RFC 8628). Token stored in ~/.otto-cloud/config.json. Supports --api-key flag as alternative. Device codes expire in 5 minutes.

### US-050: Implement CLI project commands
- Commit: 738a795 feat(US-050): Implement CLI project commands
- Key files: cli/src/commands/projects.ts, cli/src/utils/api.ts, cli/src/utils/table.ts, cli/src/utils/project.ts
- Notes: Commands: list, create, link, show, unlink. Table output with colors using @inquirer/prompts for interactive input. .otto-cloud.json for local project linking. --json flag for machine-readable output.

### US-051: Implement CLI run commands
- Commit: 235eba8 feat(US-051): Implement CLI run commands
- Key files: cli/src/commands/runs.ts, src/routes/runs.ts
- Notes: Commands: start (--story, --agent, --watch), list (--status, --json), logs [runId] (--follow), watch [runId]. WebSocket for real-time log streaming with HTTP polling fallback. Progress spinner. Non-zero exit on failure.

### US-056: Add comprehensive error handling and logging
- Commit: 3b60171 feat(US-056): Add comprehensive error handling and logging
- Key files: src/utils/logger.ts, src/utils/errors.ts, src/middleware/errorHandler.ts, src/middleware/requestLogger.ts
- Notes: Winston logger with console (dev) and JSON (prod) formats. Custom error classes (NotFoundError, ValidationError, etc.). Global error handler never exposes internal errors. Request ID in all logs/responses.

### US-057: Implement rate limiting
- Commit: 42c2082 feat(US-057): Implement rate limiting
- Key files: src/middleware/rateLimiter.ts, src/index.ts, src/routes/runs.ts
- Notes: express-rate-limit + rate-limit-redis. Limits: auth 10/min, API 100/min, runs 10/min. Redis-based distributed limiting. Org-based separate limits. 429 with retry-after header.

### US-058: Implement health checks and monitoring endpoints
- Commit: de5351a feat(US-059): Add Docker Compose (includes US-058)
- Key files: src/routes/health.ts, src/routes/metrics.ts, src/services/metricsService.ts, src/middleware/metricsMiddleware.ts
- Notes: GET /health, /health/ready (DB+Redis+K8s), /health/live endpoints. Prometheus /metrics with prom-client. Request count, latency, error rate tracking. 5s timeout on health checks.

### US-060: Create CI/CD pipeline with GitHub Actions
- Commit: 9e149a3 feat(US-060): Create CI/CD pipeline with GitHub Actions
- Key files: .github/workflows/ci.yml, .github/workflows/deploy.yml, README.md
- Notes: CI runs on push/PR to main (lint, typecheck, test, build). Deploy triggers on release/tag, publishes to npm and GitHub Container Registry. Status badges added to README.

### US-059: Add Docker Compose for local development
- Commit: de5351a feat(US-059): Add Docker Compose for local development
- Key files: docker-compose.yml, docker-compose.override.yml, package.json, README.md
- Notes: PostgreSQL 16 and Redis 7 with volumes for persistence. otto-network bridge network. npm scripts: docker:up, docker:down. Fixed lint/typecheck issues in health/metrics routes.

### US-030: Implement Dashboard page
- Commit: 2604dab feat(US-030): Implement Dashboard page
- Key files: client/src/pages/DashboardPage.tsx
- Notes: Stats cards (projects, runs, stories), story progress bar, recent runs with status, activity feed, quick actions, skeleton loading, empty org onboarding prompt.

### US-031: Implement Projects list page
- Commit: cc8c87d feat(US-031): Implement Projects list page
- Key files: client/src/pages/ProjectsPage.tsx
- Notes: Cards with name/description/story progress, search/filter by name, sort by name or updated, pagination (12/page), empty state with CTA, New Project button.

### US-032: Implement New Project wizard
- Commit: 9e9db35 feat(US-032): Implement New Project wizard
- Key files: client/src/pages/NewProjectPage.tsx, client/src/App.tsx
- Notes: 4-step wizard: project details, GitHub repo connection, branch/agent config, optional PRD upload. Shows install prompt when GitHub not connected.

### US-033: Implement Project detail page with tabs
- Commit: 10a9520 feat(US-033): Implement Project detail page with tabs
- Key files: client/src/pages/ProjectPage.tsx, client/src/App.tsx
- Notes: Six tabs (Overview, PRD, Stories, Runs, Files, Settings), URL params for tab persistence, Start Run button, active run banner, 404 for invalid project ID.

### US-034: Implement PRD editor tab
- Commit: 1b8c91e feat(US-034): Implement PRD editor tab
- Key files: client/src/components/PRDEditor.tsx, client/src/pages/ProjectPage.tsx
- Notes: Monaco editor for JSON editing, view/edit toggle, JSON validation with inline errors, version history, auto-save to localStorage (5s debounce).

### US-036: Implement Runs list and detail pages
- Commit: 957c74c feat(US-036): Implement Runs list and detail pages
- Key files: client/src/components/RunsList.tsx, client/src/pages/RunDetailPage.tsx, client/src/App.tsx
- Notes: Timeline with status badges, status filtering, click-to-navigate to detail page, logs viewer with pagination, GitHub commit links for successful runs.

### US-037: Implement terminal emulator for live run viewing
- Commit: 4047927 feat(US-037): Implement terminal emulator for live run viewing
- Key files: client/src/components/Terminal.tsx, client/src/pages/RunDetailPage.tsx
- Notes: xterm.js with WebGL renderer, WebSocket real-time logs, color coding (stdout=white, stderr=red, system=yellow), auto-scroll with pause, fullscreen toggle, reconnecting on disconnect.

### US-038: Implement file browser for project artifacts
- Commit: 1da935e feat(US-038): Implement file browser for project artifacts
- Key files: src/services/fileService.ts, src/routes/files.ts, client/src/components/FileBrowser.tsx
- Notes: Backend fetches files from GitHub via Octokit. Tree view with expand/collapse. Syntax highlighting via Monaco. Image preview. Binary files show download option.

### US-039: Implement Team Management page
- Commit: b927075 feat(US-039): Implement Team Management page
- Key files: client/src/pages/TeamPage.tsx
- Notes: Clerk's useOrganization hook for member/invitation management. Role badges, invite dialog, role change dialog, remove member confirmation. Only admins/owners see action buttons.

### US-040: Implement Audit Log page
- Commit: 73cbe14 feat(US-040): Implement Audit Log page
- Key files: src/routes/auditLog.ts, src/services/auditLogService.ts, client/src/pages/AuditLogPage.tsx
- Notes: Admin-only audit log viewer with filtering by date/user/action/resourceType. Pagination (50/page). CSV export (up to 10k records). Link from Team page for admins.

### US-052: Create API documentation page
- Commit: 51bccff feat(US-052): Create API documentation page
- Key files: src/docs/openapi.yaml, src/routes/docs.ts, client/src/pages/DocsPage.tsx
- Notes: Swagger UI at /api/docs. OpenAPI 3.0 spec with all endpoints, auth section, webhook events. DocsPage with tabs for explorer, code examples, webhooks, auth. Sidebar link added.

### US-053: Implement web browsing capability for agents
- Commit: 957c74c feat(US-036): Implement Runs list and detail pages (bundled)
- Key files: skills/web-browse/, docker/agent-runner/Dockerfile
- Notes: Puppeteer-based web browsing skill with sandboxed access. Blocks internal networks (10.x, 172.16-31.x, 192.168.x, localhost). 30s timeout. Audit logging of all URLs. fetch/screenshot commands via CLI.

### US-054: Implement artifact storage with S3-compatible storage
- Commit: eadb238 feat(US-054): Implement artifact storage with S3-compatible storage
- Key files: src/services/storageService.ts, src/routes/artifacts.ts, src/workers/runWorker.ts
- Notes: S3 storage with presigned URLs. Artifacts organized by org/project/run path. Upload after run completion via [OTTO_ARTIFACT] log markers. 403 for cross-org access.

### US-055: Implement landing page
- Commit: 957c74c feat(US-036): Implement Runs list and detail pages (bundled)
- Key files: client/src/pages/LandingPage.tsx
- Notes: Full landing page with hero, features (6 cards), how it works (4 steps), pricing (Free/Pro/Enterprise), FAQ (6 items), footer. Dark mode toggle. Auth users redirected to dashboard. Responsive design.

### Autonomous Multi-Agent Orchestration System
- Key files: src/services/orchestratorService.ts, src/services/agentCapacityService.ts, src/services/storyPriorityService.ts, src/services/healthMonitorService.ts, src/routes/orchestration.ts, client/src/pages/AgentsPage.tsx
- Database: drizzle/0007_orchestration_system.sql, src/db/schema/projectOrchestration.ts, src/db/schema/agentWorkAssignments.ts, src/db/schema/agentContext.ts, src/db/schema/agentEvaluations.ts, src/db/schema/systemHealthEvents.ts
- Notes: Autonomous orchestration loop picks up work every 5s, assigns agents dynamically based on story type, health monitor detects stuck runs (no logs for 5min) and recovers. PM validation validates completed work against acceptance criteria. Stories failing validation are reopened with feedback.
- Features:
  - Work Picker Loop: Finds active projects, selects stories by priority, assigns appropriate agent types
  - Health Monitor: Detects stuck runs, auto-recovery with requeue
  - Agent Capacity: Tracks agent workload, ensures capacity before assignment
  - Priority Management: Stories ordered by priority DESC, dependencies checked
  - PM Validation: Evaluates completed work, reopens with feedback if issues found
- Tables created: agents, project_agents, agent_work_assignments, project_orchestration, system_health_events, agent_context, agent_evaluations
- API endpoints: /api/orchestration/status, /projects/:id/activate, /projects/:id/pause, /agents/workload, /agents/active-work
