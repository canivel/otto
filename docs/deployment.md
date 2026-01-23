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
      - DATABASE_URL=postgresql://otto:${DB_PASSWORD}@postgres:5432/otto_cloud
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
      - DATABASE_URL=postgresql://otto:${DB_PASSWORD}@postgres:5432/otto_cloud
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
      - POSTGRES_DB=otto_cloud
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
  DATABASE_URL: "postgresql://otto:password@postgres:5432/otto_cloud"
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
