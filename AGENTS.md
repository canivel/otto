# AGENTS

Keep this file short. It is always loaded into context.

## Build & test
- Build: `npm run build` (TypeScript compilation to dist/)
- Tests: `npm test` (vitest)
- Lint: `npm run lint` (ESLint)
- Typecheck: `npm run typecheck`
- Dev server: `npm run dev` (tsx watch mode)
- CLI tests (dry-run): `npm run test:cli`
- Fast real agent check: `npm run test:ping`
- Full real loop: `npm run test:real`

## CLI shape
- CLI entry: `bin/otto.cjs`
- Templates: `.agents/otto/` (copied to repos on install)
- State/logs: `.otto/` (local only)
- Skills: `skills/`
- Tests: `tests/`
- Docs/examples: `README.md`, `examples/`

## Quirks / Guardrails
**Add any common quirks guiderails here as needed**
