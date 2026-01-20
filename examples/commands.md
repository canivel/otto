# Otto CLI Examples

Basic usage:

```bash
otto prd "A lightweight uptime monitor (Hono app), deployed on Cloudflare, with email alerts via AWS SES"
otto build 1 # one Otto run
otto build 1 --no-commit # one Otto run
otto overview
```

Agent override:

```bash
otto ping --agent=codex # check agent is installed + responsive
otto build 1 --agent=codex # one Otto run
otto build 1 --agent=claude # one Otto run
otto build 1 --agent=droid # one Otto run
```

PRD overrides:

```bash
otto prd "..." --out .agents/tasks/prd-api.json
otto build 1 --prd .agents/tasks/prd-api.json # one Otto run
otto overview --prd .agents/tasks/prd-api.json
```

Progress override:

```bash
otto build 1 --progress .otto/progress-api.md # one Otto run
```

Install templates:

```bash
otto install
otto install --force
```

Install skills:

```bash
otto install --skills
```
