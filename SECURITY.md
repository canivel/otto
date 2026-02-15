# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Otto Agent, please report it responsibly.

**Do NOT open a public GitHub issue for security vulnerabilities.**

Instead, please use one of the following methods:

1. **GitHub Security Advisories** (preferred): Go to the [Security tab](https://github.com/canivel/otto/security/advisories) and create a new private security advisory.

2. **Email**: Send details to the repository maintainer via the contact information on their GitHub profile.

### What to include

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

## Response Timeline

- **Acknowledgment**: Within 48 hours
- **Initial assessment**: Within 1 week
- **Fix timeline**: Depends on severity, typically within 2-4 weeks

## Scope

### In scope

- Otto Agent backend API (`src/`)
- Authentication and authorization flows
- Credential storage and encryption
- Kubernetes pod execution security
- Frontend XSS or injection vulnerabilities
- Agent runner (`docker/agent-runner/`) security

### Out of scope

- Vulnerabilities in third-party dependencies (report upstream)
- Social engineering attacks
- Denial of service attacks on local development instances

## Supported Versions

| Version | Supported |
|---------|-----------|
| Latest  | Yes       |
| < Latest | No       |

## Security Best Practices for Contributors

- Never commit `.env` files, API keys, or credentials
- Use environment variables for all secrets
- Follow the CLAUDE.md rule: never use `ANTHROPIC_API_KEY` directly in Otto core
- All credential storage must use AES-256-GCM encryption
- Validate and sanitize all user inputs
- Use parameterized queries (Drizzle ORM handles this)
