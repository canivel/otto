# Otto API Reference

Base URL: `https://api.otto.dev` (production) or `http://localhost:3000` (development)

## Authentication

All API requests require authentication via one of:

### Bearer Token (Clerk JWT)

```bash
Authorization: Bearer <clerk_jwt_token>
```

### API Key

```bash
Authorization: Bearer <api_key>
```

### Organization Context

Most endpoints require an organization context:

```bash
X-Organization-Id: <org_id>
```

## Rate Limits

| Endpoint Type | Limit |
|---------------|-------|
| Authentication | 10 requests/minute |
| Run Creation | 10 requests/minute |
| General API | 100 requests/minute |

Rate limit headers are included in responses:

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 95
X-RateLimit-Reset: 1640000000
```

---

## Organizations

### List Organizations

```http
GET /api/orgs
```

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| limit | number | 20 | Results per page (max: 100) |
| offset | number | 0 | Pagination offset |

**Response:**

```json
{
  "organizations": [
    {
      "id": "org_abc123",
      "name": "Acme Corp",
      "slug": "acme-corp",
      "createdAt": "2024-01-01T00:00:00Z",
      "updatedAt": "2024-01-01T00:00:00Z"
    }
  ],
  "total": 1,
  "limit": 20,
  "offset": 0
}
```

### Create Organization

```http
POST /api/orgs
```

**Request Body:**

```json
{
  "name": "Acme Corp",
  "slug": "acme-corp"
}
```

### Get Organization

```http
GET /api/orgs/:id
```

### Update Organization

```http
PATCH /api/orgs/:id
```

**Request Body:**

```json
{
  "name": "New Name"
}
```

### Delete Organization

```http
DELETE /api/orgs/:id
```

---

## Projects

### List Projects

```http
GET /api/projects
```

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| limit | number | 20 | Results per page (max: 100) |
| offset | number | 0 | Pagination offset |
| status | string | - | Filter by status (active, archived, paused) |

**Response:**

```json
{
  "projects": [
    {
      "id": "proj_abc123",
      "orgId": "org_abc123",
      "name": "My Project",
      "slug": "my-project",
      "description": "A sample project",
      "status": "active",
      "defaultAgent": "claude",
      "githubRepoUrl": "https://github.com/user/repo",
      "createdAt": "2024-01-01T00:00:00Z",
      "updatedAt": "2024-01-01T00:00:00Z"
    }
  ],
  "total": 1,
  "limit": 20,
  "offset": 0
}
```

### Create Project

```http
POST /api/projects
```

**Request Body:**

```json
{
  "name": "My Project",
  "description": "A sample project",
  "defaultAgent": "claude",
  "githubRepoUrl": "https://github.com/user/repo"
}
```

### Get Project

```http
GET /api/projects/:id
```

### Update Project

```http
PATCH /api/projects/:id
```

**Request Body:**

```json
{
  "name": "Updated Name",
  "description": "Updated description",
  "status": "paused"
}
```

### Delete Project

```http
DELETE /api/projects/:id
```

Soft deletes the project (sets status to `archived`).

---

## PRD (Product Requirement Documents)

### Get PRD

```http
GET /api/projects/:projectId/prd
```

**Response:**

```json
{
  "id": "prd_abc123",
  "projectId": "proj_abc123",
  "content": {
    "title": "Project PRD",
    "description": "...",
    "qualityGates": [...],
    "stories": [...]
  },
  "version": 3,
  "createdAt": "2024-01-01T00:00:00Z",
  "updatedAt": "2024-01-15T00:00:00Z"
}
```

### Create/Upload PRD

```http
POST /api/projects/:projectId/prd
```

**Request Body:**

```json
{
  "content": {
    "title": "Project PRD",
    "description": "Project description",
    "qualityGates": [
      "npm run typecheck",
      "npm run build",
      "npm run test"
    ],
    "stories": [
      {
        "id": "US-001",
        "title": "User authentication",
        "description": "Implement user login and registration",
        "status": "open",
        "acceptanceCriteria": [
          "Users can register with email",
          "Users can login with credentials"
        ]
      }
    ]
  }
}
```

### Update PRD

```http
PATCH /api/projects/:projectId/prd
```

**Request Body:**

```json
{
  "content": {
    "stories": [...]
  }
}
```

---

## Stories

### List Stories

```http
GET /api/projects/:projectId/stories
```

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| status | string | Filter by status (open, in_progress, done, blocked) |

**Response:**

```json
{
  "stories": [
    {
      "id": "US-001",
      "title": "User authentication",
      "description": "...",
      "status": "open",
      "priority": 1,
      "estimate": 1000,
      "acceptanceCriteria": [...],
      "dependsOn": [],
      "createdAt": "2024-01-01T00:00:00Z"
    }
  ]
}
```

### Get Story

```http
GET /api/projects/:projectId/stories/:storyId
```

### Update Story

```http
PATCH /api/projects/:projectId/stories/:storyId
```

**Request Body:**

```json
{
  "status": "in_progress",
  "startedAt": "2024-01-15T00:00:00Z"
}
```

---

## Runs

### List Runs

```http
GET /api/projects/:projectId/runs
```

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| limit | number | 20 | Results per page (max: 100) |
| offset | number | 0 | Pagination offset |
| status | string | - | Filter by status |

**Response:**

```json
{
  "runs": [
    {
      "id": "run_abc123",
      "projectId": "proj_abc123",
      "storyId": "US-001",
      "status": "success",
      "agent": "claude",
      "startedAt": "2024-01-15T10:00:00Z",
      "completedAt": "2024-01-15T10:15:00Z",
      "durationMs": 900000,
      "tokensUsed": 50000,
      "cost": "1.25",
      "commitSha": "abc123def456",
      "metadata": {}
    }
  ],
  "total": 50,
  "limit": 20,
  "offset": 0
}
```

### Create Run

```http
POST /api/projects/:projectId/runs
```

**Request Body:**

```json
{
  "storyId": "US-001",
  "agent": "claude",
  "metadata": {
    "branch": "feature/auth"
  }
}
```

If `storyId` is omitted, the next open story is automatically selected.

**Response:**

```json
{
  "id": "run_abc123",
  "projectId": "proj_abc123",
  "storyId": "US-001",
  "status": "pending",
  "agent": "claude",
  "createdAt": "2024-01-15T10:00:00Z"
}
```

### Get Run

```http
GET /api/projects/:projectId/runs/:runId
```

### Get Run Logs

```http
GET /api/projects/:projectId/runs/:runId/logs
```

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| limit | number | 100 | Results per page (max: 1000) |
| offset | number | 0 | Pagination offset |
| type | string | - | Filter by type (stdout, stderr, debug) |

**Response:**

```json
{
  "logs": [
    {
      "id": "log_abc123",
      "timestamp": "2024-01-15T10:00:01Z",
      "type": "stdout",
      "content": "[TOOL] Read: src/index.ts"
    }
  ],
  "total": 500,
  "limit": 100,
  "offset": 0
}
```

---

## API Keys

### List API Keys

```http
GET /api/api-keys
```

**Response:**

```json
{
  "apiKeys": [
    {
      "id": "key_abc123",
      "name": "CI/CD Key",
      "prefix": "otto_abc",
      "lastUsed": "2024-01-15T10:00:00Z",
      "createdAt": "2024-01-01T00:00:00Z"
    }
  ]
}
```

### Create API Key

```http
POST /api/api-keys
```

**Request Body:**

```json
{
  "name": "CI/CD Key"
}
```

**Response:**

```json
{
  "id": "key_abc123",
  "name": "CI/CD Key",
  "key": "otto_abc123xyz789..."
}
```

**Important:** The full key is only returned once at creation time. Store it securely.

### Revoke API Key

```http
DELETE /api/api-keys/:id
```

---

## Webhooks

### List Webhooks

```http
GET /api/projects/:projectId/webhooks
```

### Create Webhook

```http
POST /api/projects/:projectId/webhooks
```

**Request Body:**

```json
{
  "url": "https://example.com/webhook",
  "events": ["run.completed", "run.failed"],
  "enabled": true
}
```

### Update Webhook

```http
PATCH /api/projects/:projectId/webhooks/:webhookId
```

### Delete Webhook

```http
DELETE /api/projects/:projectId/webhooks/:webhookId
```

### Webhook Events

| Event | Description |
|-------|-------------|
| run.created | A new run was created |
| run.started | A run started executing |
| run.completed | A run completed successfully |
| run.failed | A run failed |
| story.completed | A story was marked done |

### Webhook Payload

```json
{
  "event": "run.completed",
  "timestamp": "2024-01-15T10:15:00Z",
  "data": {
    "runId": "run_abc123",
    "projectId": "proj_abc123",
    "storyId": "US-001",
    "status": "success",
    "durationMs": 900000
  }
}
```

Webhooks include an HMAC signature in the `X-Otto-Signature` header for verification.

---

## Billing

### Get Billing Info

```http
GET /api/orgs/:orgId/billing
```

**Response:**

```json
{
  "plan": "pro",
  "status": "active",
  "currentPeriodStart": "2024-01-01T00:00:00Z",
  "currentPeriodEnd": "2024-02-01T00:00:00Z",
  "usage": {
    "runs": 150,
    "tokensUsed": 5000000,
    "cost": "125.00"
  },
  "limits": {
    "runsPerMonth": 500,
    "tokensPerMonth": 10000000
  }
}
```

### Get Usage

```http
GET /api/orgs/:orgId/usage
```

**Query Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| startDate | string | Start of period (ISO 8601) |
| endDate | string | End of period (ISO 8601) |
| groupBy | string | Group by (day, week, month) |

---

## Health & Metrics

### Health Check

```http
GET /health
```

No authentication required.

**Response:**

```json
{
  "status": "ok",
  "version": "1.0.0",
  "uptime": 86400
}
```

### Readiness Check

```http
GET /health/ready
```

Checks database and Redis connectivity.

### Liveness Check

```http
GET /health/live
```

Simple liveness probe.

### Prometheus Metrics

```http
GET /metrics
```

Returns Prometheus-compatible metrics for:
- Request count and latency
- Error rates
- Active connections
- Queue depth

---

## WebSocket API

Connect to `wss://api.otto.dev/ws` (or `ws://localhost:3000/ws` for development).

### Authentication

Pass JWT token as query parameter:

```
ws://localhost:3000/ws?token=<jwt_token>
```

### Message Format

All messages are JSON:

```json
{
  "type": "message_type",
  "data": {}
}
```

### Subscribe to Run Logs

```json
{
  "type": "subscribeRun",
  "data": {
    "runId": "run_abc123"
  }
}
```

### Receive Log Updates

```json
{
  "type": "run.log",
  "data": {
    "runId": "run_abc123",
    "timestamp": "2024-01-15T10:00:01Z",
    "type": "stdout",
    "content": "[TOOL] Read: src/index.ts"
  }
}
```

### Unsubscribe

```json
{
  "type": "unsubscribeRun",
  "data": {
    "runId": "run_abc123"
  }
}
```

### Heartbeat

Send periodically to keep connection alive:

```json
{
  "type": "heartbeat"
}
```

---

## Error Responses

All errors follow this format:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request body",
    "details": [
      {
        "field": "name",
        "message": "Name is required"
      }
    ],
    "requestId": "req_abc123"
  }
}
```

### Common Error Codes

| Code | HTTP Status | Description |
|------|-------------|-------------|
| UNAUTHORIZED | 401 | Missing or invalid authentication |
| FORBIDDEN | 403 | Insufficient permissions |
| NOT_FOUND | 404 | Resource not found |
| VALIDATION_ERROR | 400 | Invalid request data |
| RATE_LIMITED | 429 | Rate limit exceeded |
| INTERNAL_ERROR | 500 | Server error |
