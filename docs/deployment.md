# Otto Deployment Guide

This guide covers deploying the Otto platform to production.

## Prerequisites

- Docker and Docker Compose
- Kubernetes cluster (for agent runner)
- PostgreSQL 15+
- Redis 7+
- Node.js 18+

## Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│                    Load Balancer                         │
│                   (nginx/traefik)                        │
└────────────────────────┬────────────────────────────────┘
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

## Deployment Options

### Option 1: Docker Compose (Simple)

For small deployments or staging environments.

#### docker-compose.prod.yml

```yaml
version: '3.8'

services:
  api:
    image: otto-api:latest
    environment:
      - NODE_ENV=production
      - DATABASE_URL=postgresql://otto:${DB_PASSWORD}@postgres:5432/otto_agent
      - REDIS_URL=redis://redis:6379
    ports:
      - "3000:3000"
    depends_on:
      - postgres
      - redis
    restart: unless-stopped

  worker:
    image: otto-api:latest
    command: npm run worker
    environment:
      - NODE_ENV=production
      - DATABASE_URL=postgresql://otto:${DB_PASSWORD}@postgres:5432/otto_agent
      - REDIS_URL=redis://redis:6379
    depends_on:
      - postgres
      - redis
    restart: unless-stopped

  postgres:
    image: postgres:15
    environment:
      - POSTGRES_USER=otto
      - POSTGRES_PASSWORD=${DB_PASSWORD}
      - POSTGRES_DB=otto_agent
    volumes:
      - postgres_data:/var/lib/postgresql/data
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    volumes:
      - redis_data:/data
    restart: unless-stopped

  nginx:
    image: nginx:alpine
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx.conf:/etc/nginx/nginx.conf
      - ./certs:/etc/nginx/certs
    depends_on:
      - api
    restart: unless-stopped

volumes:
  postgres_data:
  redis_data:
```

#### Deploy

```bash
# Set environment
export DB_PASSWORD=your_secure_password

# Build and deploy
docker-compose -f docker-compose.prod.yml up -d

# View logs
docker-compose -f docker-compose.prod.yml logs -f
```

### Option 2: Kubernetes (Production)

For production deployments with high availability.

#### Namespace

```yaml
# k8s/namespace.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: otto
```

#### ConfigMap

```yaml
# k8s/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: otto-config
  namespace: otto
data:
  NODE_ENV: "production"
  LOG_LEVEL: "info"
  LOG_FORMAT: "json"
```

#### Secrets

```yaml
# k8s/secrets.yaml
apiVersion: v1
kind: Secret
metadata:
  name: otto-secrets
  namespace: otto
type: Opaque
stringData:
  DATABASE_URL: "postgresql://otto:password@postgres:5432/otto_agent"
  REDIS_URL: "redis://redis:6379"
  CLERK_SECRET_KEY: "sk_live_xxx"
  STRIPE_SECRET_KEY: "sk_live_xxx"
```

#### API Deployment

```yaml
# k8s/api-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: otto-api
  namespace: otto
spec:
  replicas: 3
  selector:
    matchLabels:
      app: otto-api
  template:
    metadata:
      labels:
        app: otto-api
    spec:
      containers:
        - name: api
          image: otto-api:latest
          ports:
            - containerPort: 3000
          envFrom:
            - configMapRef:
                name: otto-config
            - secretRef:
                name: otto-secrets
          resources:
            requests:
              cpu: 250m
              memory: 512Mi
            limits:
              cpu: 1000m
              memory: 1Gi
          livenessProbe:
            httpGet:
              path: /health/live
              port: 3000
            initialDelaySeconds: 10
            periodSeconds: 10
          readinessProbe:
            httpGet:
              path: /health/ready
              port: 3000
            initialDelaySeconds: 5
            periodSeconds: 5
```

#### Worker Deployment

```yaml
# k8s/worker-deployment.yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: otto-worker
  namespace: otto
spec:
  replicas: 2
  selector:
    matchLabels:
      app: otto-worker
  template:
    metadata:
      labels:
        app: otto-worker
    spec:
      containers:
        - name: worker
          image: otto-api:latest
          command: ["npm", "run", "worker"]
          envFrom:
            - configMapRef:
                name: otto-config
            - secretRef:
                name: otto-secrets
          resources:
            requests:
              cpu: 500m
              memory: 1Gi
            limits:
              cpu: 2000m
              memory: 4Gi
```

#### Service

```yaml
# k8s/service.yaml
apiVersion: v1
kind: Service
metadata:
  name: otto-api
  namespace: otto
spec:
  selector:
    app: otto-api
  ports:
    - port: 80
      targetPort: 3000
  type: ClusterIP
```

#### Ingress

```yaml
# k8s/ingress.yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: otto-ingress
  namespace: otto
  annotations:
    kubernetes.io/ingress.class: nginx
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  tls:
    - hosts:
        - api.otto.dev
      secretName: otto-tls
  rules:
    - host: api.otto.dev
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: otto-api
                port:
                  number: 80
```

#### Deploy

```bash
# Apply all resources
kubectl apply -f k8s/

# Check status
kubectl get pods -n otto

# View logs
kubectl logs -f -l app=otto-api -n otto
```

## Database Migrations

### Run Migrations

```bash
# Development
npm run db:migrate

# Production (via Docker)
docker run --rm \
  -e DATABASE_URL=$DATABASE_URL \
  otto-api:latest \
  npm run db:migrate
```

### Rollback

```bash
npm run db:rollback
```

## Frontend Deployment

### Build

```bash
cd client
npm run build
```

### Deploy to CDN

The `client/dist` folder can be deployed to any static hosting:

- Vercel
- Netlify
- Cloudflare Pages
- AWS S3 + CloudFront

### Environment Variables

Set these in your hosting platform:

```
VITE_API_URL=https://api.otto.dev
VITE_CLERK_PUBLISHABLE_KEY=pk_live_xxx
```

## SSL/TLS Configuration

### Using Let's Encrypt with Cert-Manager

```yaml
# k8s/cluster-issuer.yaml
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata:
  name: letsencrypt-prod
spec:
  acme:
    server: https://acme-v02.api.letsencrypt.org/directory
    email: admin@otto.dev
    privateKeySecretRef:
      name: letsencrypt-prod
    solvers:
      - http01:
          ingress:
            class: nginx
```

## Monitoring Setup

### Prometheus

```yaml
# k8s/servicemonitor.yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
metadata:
  name: otto-api
  namespace: otto
spec:
  selector:
    matchLabels:
      app: otto-api
  endpoints:
    - port: http
      path: /metrics
      interval: 30s
```

### Grafana Dashboard

Import the Otto dashboard from `monitoring/grafana-dashboard.json`.

### Alerts

```yaml
# k8s/prometheusrule.yaml
apiVersion: monitoring.coreos.com/v1
kind: PrometheusRule
metadata:
  name: otto-alerts
  namespace: otto
spec:
  groups:
    - name: otto
      rules:
        - alert: HighErrorRate
          expr: rate(otto_http_errors_total[5m]) > 0.1
          for: 5m
          labels:
            severity: warning
          annotations:
            summary: High error rate detected
```

## Backup and Recovery

### Database Backup

```bash
# Backup
pg_dump $DATABASE_URL > backup.sql

# Restore
psql $DATABASE_URL < backup.sql
```

### Automated Backups (CronJob)

```yaml
# k8s/backup-cronjob.yaml
apiVersion: batch/v1
kind: CronJob
metadata:
  name: otto-backup
  namespace: otto
spec:
  schedule: "0 2 * * *"  # Daily at 2 AM
  jobTemplate:
    spec:
      template:
        spec:
          containers:
            - name: backup
              image: postgres:15
              command:
                - /bin/sh
                - -c
                - pg_dump $DATABASE_URL | gzip > /backups/otto-$(date +%Y%m%d).sql.gz
              envFrom:
                - secretRef:
                    name: otto-secrets
              volumeMounts:
                - name: backups
                  mountPath: /backups
          restartPolicy: OnFailure
          volumes:
            - name: backups
              persistentVolumeClaim:
                claimName: otto-backups
```

## Scaling

### Horizontal Pod Autoscaler

```yaml
# k8s/hpa.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: otto-api
  namespace: otto
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: otto-api
  minReplicas: 3
  maxReplicas: 10
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
```

### Database Scaling

For high-traffic deployments:

1. **Read Replicas**: Add PostgreSQL read replicas
2. **Connection Pooling**: Use PgBouncer
3. **Partitioning**: Partition large tables (run_logs, audit_logs)

## Troubleshooting

### Common Issues

#### Database Connection Errors

```bash
# Check connectivity
kubectl exec -it otto-api-xxx -n otto -- nc -zv postgres 5432

# Check credentials
kubectl get secret otto-secrets -n otto -o yaml
```

#### Redis Connection Issues

```bash
# Test Redis
kubectl exec -it otto-api-xxx -n otto -- redis-cli -u $REDIS_URL ping
```

#### Pod Not Starting

```bash
# Check events
kubectl describe pod otto-api-xxx -n otto

# Check logs
kubectl logs otto-api-xxx -n otto --previous
```

### Health Checks

```bash
# API health
curl https://api.otto.dev/health

# Readiness
curl https://api.otto.dev/health/ready

# Metrics
curl https://api.otto.dev/metrics
```

## Security Checklist

- [ ] TLS enabled for all endpoints
- [ ] Database credentials rotated regularly
- [ ] API keys have appropriate expiration
- [ ] Rate limiting configured
- [ ] CORS origins restricted
- [ ] Secrets stored securely (K8s secrets, Vault)
- [ ] Network policies applied
- [ ] Pod security standards enforced
- [ ] Audit logging enabled
- [ ] Backups encrypted

---

## Project Deployment Integration

Otto includes a comprehensive system for deploying user projects to cloud providers. This section covers configuring and using the deployment integration.

### Supported Deployment Providers

Otto supports deploying projects to multiple cloud providers, organized by purpose:

| Provider | Type | Purposes | Best For |
|----------|------|----------|----------|
| **Vercel** | PaaS | Hosting, Serverless | Next.js, React, static sites |
| **Railway** | PaaS | Hosting, Database | Full-stack apps, quick deploys |
| **Supabase** | BaaS | Database, Auth, Storage | PostgreSQL, real-time apps |
| **Clerk** | Auth | Authentication | Modern auth with great DX |
| **AWS ECS** | Container | Hosting | Production containers at scale |
| **AWS Lambda** | Serverless | Functions | Event-driven backends |
| **AWS S3+CloudFront** | Static | Hosting, Storage | Static sites with global CDN |
| **GCP Cloud Run** | Container | Hosting | Serverless containers |
| **GCP Firebase** | BaaS | Hosting, DB, Auth, Storage | Full Firebase ecosystem |
| **Azure App Service** | Container | Hosting | Enterprise container hosting |
| **Azure Static Web Apps** | Static | Hosting | Static sites with Azure Functions |

### Provider Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           PROJECT DEPLOYMENT FLOW                            │
│                                                                              │
│  ┌─────────────┐      ┌─────────────┐      ┌─────────────┐                  │
│  │  PRD Stack  │─────►│  Provider   │─────►│  Deployment │                  │
│  │  Detection  │      │  Selection  │      │  Config     │                  │
│  └─────────────┘      └─────────────┘      └──────┬──────┘                  │
│                                                    │                         │
│                       ┌────────────────────────────┼────────────────────┐   │
│                       │                            │                    │   │
│                       ▼                            ▼                    ▼   │
│               ┌─────────────┐              ┌─────────────┐      ┌──────────┐│
│               │  Hosting    │              │  Database   │      │   Auth   ││
│               │  Provider   │              │  Provider   │      │ Provider ││
│               │ (Vercel)    │              │ (Supabase)  │      │ (Clerk)  ││
│               └──────┬──────┘              └──────┬──────┘      └────┬─────┘│
│                      │                            │                  │      │
│                      └────────────────────────────┴──────────────────┘      │
│                                          │                                   │
│                                          ▼                                   │
│                               ┌─────────────────────┐                       │
│                               │  Environment Vars   │                       │
│                               │  (auto-suggested)   │                       │
│                               └─────────────────────┘                       │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Database Schema

The deployment system uses these tables:

| Table | Purpose |
|-------|---------|
| `deployment_providers` | Organization-level provider credentials (encrypted) |
| `project_deployments` | Per-project deployment configuration |
| `deployment_environments` | Environment definitions (dev/staging/prod) |
| `deployment_secrets` | Encrypted environment variables per environment |
| `deployment_runs` | Deployment history and logs |

### Configuring Provider Credentials

Provider credentials are stored encrypted at the organization level:

```bash
# API: Add a deployment provider
POST /api/deployment-providers
Content-Type: application/json
X-Organization-Id: org_xxxxx

{
  "provider": "vercel",
  "name": "Production Vercel",
  "credentials": {
    "token": "your_vercel_api_token",
    "teamId": "team_optional"
  }
}
```

### Provider Credential Requirements

| Provider | Required Credentials |
|----------|---------------------|
| **Vercel** | `token` (API token), `teamId` (optional) |
| **Railway** | `token` (API token) |
| **Supabase** | `accessToken`, `refreshToken` (optional), `organizationId` (optional) |
| **Clerk** | `secretKey`, `publishableKey` |
| **AWS (all)** | `accessKeyId`, `secretAccessKey`, `region`, `roleArn` (optional) |
| **GCP (all)** | `projectId`, `clientEmail`, `privateKey`, `region` (optional) |
| **Azure (all)** | `subscriptionId`, `tenantId`, `clientId`, `clientSecret`, `resourceGroup` (optional) |

### Environment Variables by Provider

The system automatically suggests environment variables based on selected providers:

#### Clerk (Authentication)
```bash
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_xxx    # Required
CLERK_SECRET_KEY=sk_live_xxx                      # Required
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in           # Optional
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/sign-up           # Optional
```

#### Supabase (Database/Auth/Storage)
```bash
NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co # Required
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbG...          # Required
SUPABASE_SERVICE_ROLE_KEY=eyJhbG...              # Optional (backend)
DATABASE_URL=postgresql://user:pass@host/db       # Required
```

#### Stripe (Payments)
```bash
STRIPE_SECRET_KEY=sk_live_xxx                    # Required
STRIPE_PUBLISHABLE_KEY=pk_live_xxx               # Required
STRIPE_WEBHOOK_SECRET=whsec_xxx                  # Optional
```

#### AWS
```bash
AWS_ACCESS_KEY_ID=AKIA...                        # Required
AWS_SECRET_ACCESS_KEY=xxx                        # Required
AWS_REGION=us-east-1                             # Required
AWS_S3_BUCKET=my-app-bucket                      # For S3/CloudFront
```

#### GCP
```bash
GCP_PROJECT_ID=my-project-123                    # Required
GCP_SERVICE_ACCOUNT_KEY={"type":"service_account"...}  # Required
GCP_REGION=us-central1                           # Required
```

#### Firebase
```bash
FIREBASE_API_KEY=xxx                             # Required
FIREBASE_AUTH_DOMAIN=my-app.firebaseapp.com      # Required
FIREBASE_PROJECT_ID=my-app-12345                 # Required
FIREBASE_STORAGE_BUCKET=my-app.appspot.com       # Optional
```

### Project Type Detection

Otto automatically detects project type from the PRD and recommends appropriate providers:

| Detected Type | Characteristics | Recommended Providers |
|--------------|-----------------|----------------------|
| **frontend** | React, Vue, Angular | Vercel (hosting), Clerk (auth) |
| **backend** | Express, FastAPI, Go | Railway (hosting), Supabase (database) |
| **fullstack** | Next.js, Remix | Vercel (hosting), Supabase (database), Clerk (auth) |
| **static** | HTML, Hugo, Jekyll | Vercel or AWS S3+CloudFront |
| **api** | REST/GraphQL API only | Railway or AWS Lambda |

### Deployment API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/deployment-providers` | GET | List organization providers |
| `/api/deployment-providers` | POST | Add provider credentials |
| `/api/deployment-providers/:id` | PATCH | Update provider |
| `/api/deployment-providers/:id` | DELETE | Remove provider |
| `/api/deployment-providers/:id/test` | POST | Test credentials |
| `/api/projects/:id/deployment` | GET | Get project deployment config |
| `/api/projects/:id/deployment` | POST | Create/update deployment config |
| `/api/projects/:id/deployment/detect` | GET | Auto-detect project type |
| `/api/projects/:id/deployment/environments` | GET | List environments |
| `/api/projects/:id/deployment/environments` | POST | Create environment |
| `/api/projects/:id/deployment/environments/:envId/deploy` | POST | Trigger deployment |
| `/api/projects/:id/deployment/runs` | GET | Deployment history |
| `/api/projects/:id/deployment/runs/:runId/logs` | GET | Deployment logs |

### Auto-Deploy Configuration

Enable automatic deployments on story completion:

```bash
# API: Configure auto-deploy
PATCH /api/projects/:id/deployment
Content-Type: application/json

{
  "autoDeployOnMerge": true,
  "previewEnvironments": true
}
```

When enabled:
1. Story completion triggers a preview deployment
2. Preview URL is attached to the run for PM validation
3. Merges to main branch trigger production deployment

### Security Considerations

- **Credential Encryption**: All provider credentials use AES-256-GCM encryption
- **Environment Isolation**: Secrets are scoped per environment (dev/staging/prod)
- **Audit Logging**: All deployment actions are logged
- **Least Privilege**: Recommend using scoped tokens/roles per environment
- **Secret Rotation**: Support for rotating credentials without downtime
