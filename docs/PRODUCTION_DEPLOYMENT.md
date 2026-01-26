# Otto Production Deployment Guide

This document tracks security considerations, infrastructure requirements, and configuration changes needed for production deployment of Otto SaaS.

---

## Table of Contents

1. [Secrets Management](#secrets-management)
2. [Database](#database)
3. [Authentication](#authentication)
4. [Kubernetes Infrastructure](#kubernetes-infrastructure)
5. [Monitoring & Observability](#monitoring--observability)
6. [Security Hardening](#security-hardening)
7. [Backup & Recovery](#backup--recovery)

---

## Secrets Management

### Current State (Development)

All secrets are stored in `.env` file:
- Database credentials
- Clerk API keys
- GitHub App credentials
- Stripe keys
- Claude credential encryption key

### Production Requirements

#### System-Level Secrets

These are secrets needed to run the Otto platform itself:

| Secret | Current Location | Production Location |
|--------|------------------|---------------------|
| `DATABASE_URL` | .env | AWS Secrets Manager / HashiCorp Vault |
| `CLERK_SECRET_KEY` | .env | AWS Secrets Manager / HashiCorp Vault |
| `GITHUB_PRIVATE_KEY` | File path in .env | AWS Secrets Manager (base64 encoded) |
| `GITHUB_CLIENT_SECRET` | .env | AWS Secrets Manager / HashiCorp Vault |
| `GITHUB_WEBHOOK_SECRET` | .env | AWS Secrets Manager / HashiCorp Vault |
| `STRIPE_SECRET_KEY` | .env | AWS Secrets Manager / HashiCorp Vault |
| `STRIPE_WEBHOOK_SECRET` | .env | AWS Secrets Manager / HashiCorp Vault |
| `REDIS_URL` | .env | AWS Secrets Manager / HashiCorp Vault |
| `CLAUDE_CREDENTIAL_ENCRYPTION_KEY` | .env | AWS KMS or HashiCorp Vault |

#### User/Organization Secrets

These are secrets belonging to Otto's customers:

| Secret | Current Storage | Production Recommendation |
|--------|-----------------|---------------------------|
| Claude OAuth credentials | PostgreSQL (AES-256-GCM encrypted) | Consider per-org encryption keys via KMS envelope encryption |
| GitHub installation tokens | Fetched on-demand from GitHub API | No change needed |
| API keys | PostgreSQL (hashed) | No change needed |

#### Encryption Key Management

**Current implementation:**
- Single `CLAUDE_CREDENTIAL_ENCRYPTION_KEY` encrypts all orgs' Claude credentials
- Key stored in .env file

**Production recommendations:**

1. **Minimum:** Store the encryption key in a secrets manager (not .env)

2. **Better:** Use envelope encryption with AWS KMS or similar:
   - Master key stored in KMS (never leaves KMS)
   - Each org gets a data encryption key (DEK)
   - DEK is encrypted by master key and stored alongside data
   - On decrypt: KMS decrypts DEK, DEK decrypts data

3. **Best:** Per-organization keys with key rotation:
   - Each org has their own encryption key in KMS
   - Implement key rotation without re-encrypting all data
   - Audit logging for all key access

**Implementation TODO:**
- [ ] Create `src/services/keyManagementService.ts` abstracting encryption key retrieval
- [ ] Add support for AWS KMS / HashiCorp Vault
- [ ] Implement envelope encryption for claude_credentials table
- [ ] Add key rotation capability

---

## Database

### Current State (Development)

- PostgreSQL via Docker Compose
- Local connection, no SSL
- Single database for all data

### Production Requirements

- [ ] **Managed PostgreSQL** (AWS RDS, Google Cloud SQL, or similar)
- [ ] **SSL/TLS connections** required
- [ ] **Connection pooling** (PgBouncer or built-in)
- [ ] **Read replicas** for scaling reads
- [ ] **Automated backups** with point-in-time recovery
- [ ] **Encryption at rest** enabled
- [ ] **Private networking** (VPC, no public access)
- [ ] **Database user with minimal privileges** (not superuser)

### Schema Changes for Production

- [ ] Add database indexes for common queries (review slow query logs)
- [ ] Consider partitioning for large tables (run_logs, audit_logs)
- [ ] Implement soft deletes where appropriate

---

## Authentication

### Current State (Development)

- Clerk for user authentication
- Test API keys

### Production Requirements

- [ ] Production Clerk instance with proper domain
- [ ] Configure allowed origins/redirect URLs
- [ ] Enable MFA enforcement for organization admins
- [ ] Review and restrict OAuth scopes
- [ ] Implement session timeout policies
- [ ] Set up Clerk webhooks for user lifecycle events

---

## Kubernetes Infrastructure

### Current State (Development)

- Local Kubernetes (Docker Desktop / minikube)
- Namespaces created per-org
- Agent pods run with default service account

### Production Requirements

#### Cluster Setup

- [ ] **Managed Kubernetes** (EKS, GKE, AKS)
- [ ] **Multiple node pools** (system, agent workloads)
- [ ] **Autoscaling** enabled (cluster and pod)
- [ ] **Private cluster** (no public API endpoint)
- [ ] **Network policies** to isolate org namespaces

#### Security

- [ ] **Pod Security Standards** enforced (restricted)
- [ ] **Service accounts** with minimal RBAC permissions
- [ ] **Secrets encryption** at rest (KMS provider)
- [ ] **Image scanning** in CI/CD pipeline
- [ ] **Private container registry** (ECR, GCR, ACR)
- [ ] **Network policies** between namespaces

#### Resource Management

- [ ] **Resource quotas** per org namespace
- [ ] **Limit ranges** for agent pods
- [ ] **Priority classes** for system vs user workloads
- [ ] **Pod disruption budgets** for critical components

#### Agent Runner Pods

- [ ] Run as non-root user
- [ ] Read-only root filesystem where possible
- [ ] No privileged containers
- [ ] Resource limits enforced
- [ ] Ephemeral storage limits
- [ ] Network egress controls (what can agents access?)

---

## Monitoring & Observability

### Current State (Development)

- Console logging
- Basic Prometheus metrics endpoint

### Production Requirements

#### Logging

- [ ] **Structured JSON logging** to stdout
- [ ] **Log aggregation** (CloudWatch, Datadog, ELK)
- [ ] **Log retention policies**
- [ ] **PII scrubbing** in logs
- [ ] **Request tracing** (correlation IDs)

#### Metrics

- [ ] **Prometheus/Grafana** or managed equivalent
- [ ] **Custom dashboards** for:
  - API latency and error rates
  - Run queue depth and processing time
  - Agent pod resource usage
  - Database connection pool stats
  - Rate limiting hits

#### Alerting

- [ ] **PagerDuty/Opsgenie** integration
- [ ] **Alert rules** for:
  - High error rates
  - Slow API responses
  - Queue backup
  - Pod failures
  - Database connection issues
  - Certificate expiration

#### Tracing

- [ ] **Distributed tracing** (Jaeger, AWS X-Ray)
- [ ] Trace API requests through workers to K8s pods

---

## Security Hardening

### API Security

- [ ] **Rate limiting** tuned for production traffic
- [ ] **Request size limits**
- [ ] **CORS** properly configured (no wildcards)
- [ ] **Security headers** (CSP, HSTS, etc.)
- [ ] **Input validation** on all endpoints
- [ ] **SQL injection** prevention (parameterized queries - already using Drizzle)
- [ ] **XSS prevention** (React handles this, but audit any dangerouslySetInnerHTML)

### Infrastructure Security

- [ ] **WAF** in front of API (AWS WAF, Cloudflare)
- [ ] **DDoS protection**
- [ ] **TLS 1.3** minimum
- [ ] **Certificate management** (ACM, Let's Encrypt with auto-renewal)
- [ ] **VPC security groups** restricting access
- [ ] **Bastion host** for database access (no direct public access)

### Compliance

- [ ] **Audit logging** for all sensitive operations
- [ ] **Data retention policies** documented
- [ ] **GDPR considerations** (data export, deletion)
- [ ] **SOC 2** preparation (if targeting enterprise)

---

## Backup & Recovery

### Database

- [ ] **Automated daily backups** with 30-day retention
- [ ] **Point-in-time recovery** enabled
- [ ] **Cross-region backup replication** (optional)
- [ ] **Regular restore testing**

### Kubernetes

- [ ] **etcd backups** (if self-managed)
- [ ] **Velero** or similar for cluster backup
- [ ] **GitOps** for reproducible infrastructure (ArgoCD, Flux)

### Disaster Recovery

- [ ] **RTO/RPO targets** defined
- [ ] **Runbook** for common failure scenarios
- [ ] **Multi-region** capability (optional, for high availability)

---

## Environment Configuration

### Production Environment Variables

```bash
# Server
NODE_ENV=production
PORT=3000

# Database (from secrets manager)
DATABASE_URL=<from-secrets-manager>

# Authentication (from secrets manager)
CLERK_SECRET_KEY=<from-secrets-manager>
CLERK_PUBLISHABLE_KEY=<public-key>

# GitHub (from secrets manager)
GITHUB_APP_ID=<app-id>
GITHUB_PRIVATE_KEY_BASE64=<from-secrets-manager>
GITHUB_CLIENT_ID=<client-id>
GITHUB_CLIENT_SECRET=<from-secrets-manager>
GITHUB_WEBHOOK_SECRET=<from-secrets-manager>
GITHUB_APP_SLUG=<app-slug>

# Stripe (from secrets manager)
STRIPE_SECRET_KEY=<from-secrets-manager>
STRIPE_WEBHOOK_SECRET=<from-secrets-manager>

# Redis
REDIS_URL=<from-secrets-manager>

# S3
S3_BUCKET=<bucket-name>
S3_REGION=<region>
AWS_ACCESS_KEY_ID=<use-iam-roles-instead>
AWS_SECRET_ACCESS_KEY=<use-iam-roles-instead>

# Kubernetes
K8S_NAMESPACE_PREFIX=otto-org-
K8S_AGENT_IMAGE=<ecr-registry>/otto-agent-runner:v1.0.0

# Encryption (from KMS or secrets manager)
CLAUDE_CREDENTIAL_ENCRYPTION_KEY=<from-secrets-manager-or-kms>

# Logging
LOG_LEVEL=info
LOG_FORMAT=json

# Rate Limiting
RATE_LIMIT_ENABLED=true
```

---

## Deployment Checklist

### Pre-Launch

- [ ] All secrets moved to secrets manager
- [ ] Database migrated to managed service
- [ ] SSL certificates configured
- [ ] Monitoring and alerting set up
- [ ] Load testing completed
- [ ] Security audit completed
- [ ] Backup/restore tested
- [ ] Runbooks documented

### Launch Day

- [ ] DNS cutover plan
- [ ] Rollback plan documented
- [ ] On-call schedule set
- [ ] Customer communication prepared

### Post-Launch

- [ ] Monitor error rates closely
- [ ] Watch for performance issues
- [ ] Gather customer feedback
- [ ] Plan first patch release

---

## Notes & Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2024-XX-XX | Single encryption key for dev | Simplicity for MVP, will implement KMS for production |
| | | |

---

*Last updated: January 2025*
