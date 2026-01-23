# Otto Documentation

Welcome to the Otto documentation. Otto is a platform for running autonomous AI coding agents at scale.

## Overview

Otto provides:

- **SaaS Platform**: Web dashboard for managing projects, PRDs, and agent runs
- **CLI Tool**: Command-line interface for local and cloud operations
- **Local Loop**: File-based agent loop for autonomous coding

## Documentation

| Document | Description |
|----------|-------------|
| [Architecture](./architecture.md) | System architecture and components |
| [API Reference](./api.md) | REST API and WebSocket documentation |
| [CLI Reference](./cli.md) | Command-line interface usage |
| [Configuration](./configuration.md) | Environment variables and settings |
| [Deployment](./deployment.md) | Production deployment guide |

## Quick Links

### Getting Started

- [Installation](#installation)
- [Authentication](#authentication)
- [Creating Your First Project](#creating-your-first-project)

### For Developers

- [API Authentication](./api.md#authentication)
- [WebSocket API](./api.md#websocket-api)
- [Webhooks](./api.md#webhooks)

### For Operators

- [Docker Compose Setup](./deployment.md#option-1-docker-compose-simple)
- [Kubernetes Deployment](./deployment.md#option-2-kubernetes-production)
- [Monitoring](./deployment.md#monitoring-setup)

## Installation

### CLI Installation

```bash
npm install -g @otto-agent/cli
```

### Local Loop Installation

```bash
npm install -g @canivel/otto
```

## Authentication

### CLI Authentication

```bash
# Interactive login (opens browser)
otto-agent login

# API key login
otto-agent login --api-key <your_api_key>
```

### API Authentication

Include your API key or JWT token in requests:

```bash
curl -H "Authorization: Bearer <token>" \
     -H "X-Organization-Id: <org_id>" \
     https://api.otto.dev/api/projects
```

## Creating Your First Project

### Via Web Dashboard

1. Sign up at https://app.otto.dev
2. Create an organization
3. Create a new project
4. Upload or create a PRD
5. Start a run

### Via CLI

```bash
# Login
otto-agent login

# Create project
otto-agent projects create --name "my-project" --agent claude

# Link directory
otto-agent projects link

# Create and follow a run
otto-agent runs create --follow
```

### Via Local Loop

```bash
# Navigate to your project
cd my-project

# Generate a PRD
otto prd "Build a REST API for user authentication"

# Run the build loop
otto build
```

## Support

- GitHub Issues: https://github.com/canivel/otto/issues
- Documentation: https://docs.otto.dev
- API Status: https://status.otto.dev
