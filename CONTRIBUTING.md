# Contributing to Otto Agent

Thank you for your interest in contributing to Otto Agent! This guide will help you get started.

## Code of Conduct

This project adheres to the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

## Getting Started

### Prerequisites

- Node.js 18+
- Docker Desktop
- Git

### Development Setup

```bash
# Clone the repository
git clone https://github.com/canivel/otto.git
cd otto

# Install dependencies
npm install

# Copy environment template
cp .env.example .env
# Edit .env with your Clerk keys (see README.md)

# Start Docker services (PostgreSQL + Redis)
npm run docker:up

# Run database migrations
npm run db:migrate

# Start backend (Terminal 1)
npm run dev

# Start frontend (Terminal 2)
npm run client:dev
```

See the [README](README.md) for detailed setup instructions.

## How to Contribute

### Reporting Bugs

- Use the [Bug Report](https://github.com/canivel/otto/issues/new?template=bug_report.md) template
- Include steps to reproduce, expected vs actual behavior
- Include relevant logs and environment details

### Suggesting Features

- Use the [Feature Request](https://github.com/canivel/otto/issues/new?template=feature_request.md) template
- Describe the problem your feature solves
- Consider if it fits the project scope

### Pull Requests

1. Fork the repository
2. Create a feature branch from `main`: `git checkout -b feature/my-feature`
3. Make your changes
4. Ensure code quality:
   ```bash
   npm run lint        # ESLint
   npm run typecheck   # TypeScript validation
   npm test            # Run tests
   ```
5. Commit with a descriptive message following [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat:` for new features
   - `fix:` for bug fixes
   - `docs:` for documentation
   - `refactor:` for code restructuring
   - `test:` for adding tests
   - `chore:` for maintenance tasks
6. Push your branch and open a Pull Request

### Code Style

- **TypeScript** with strict mode enabled
- **ESLint** for linting (run `npm run lint`)
- **Prettier** for formatting (2-space indentation, single quotes, semicolons)
- Follow existing patterns in the codebase

### Architecture Guidelines

- Backend services go in `src/services/`
- API routes go in `src/routes/`
- Database schema changes go in `src/db/schema/`
- Frontend components go in `client/src/components/`
- Frontend pages go in `client/src/pages/`

### Important Rules

- **Never use `ANTHROPIC_API_KEY` or direct LLM API keys** in Otto core. All AI interactions must use Claude Code credentials (OAuth tokens). See `CLAUDE.md` for details.
- All API requests require organization context via `X-Organization-Id` header.
- Keep services focused and single-responsibility.

## Questions?

Open a [Discussion](https://github.com/canivel/otto/discussions) or an issue if you need help getting started.
