# Otto CLI Reference

The Otto CLI (`otto-agent`) provides command-line access to the Otto platform.

## Installation

```bash
npm install -g @otto-agent/cli
```

## Authentication

### Login with Device Flow

```bash
otto-agent login
```

This opens your browser for authentication. After approving, the CLI stores credentials locally.

### Login with API Key

```bash
otto-agent login --api-key <your_api_key>
```

### Custom API URL

```bash
otto-agent login --api-url https://api.otto.dev
```

### Logout

```bash
otto-agent logout
```

Removes stored credentials from `~/.otto-agent/config.json`.

---

## Projects

### List Projects

```bash
otto-agent projects list
```

**Options:**

| Option | Description |
|--------|-------------|
| `--json` | Output as JSON |
| `--all` | Show all projects (bypass pagination) |

**Example Output:**

```
ID            NAME           STATUS   AGENT   UPDATED
proj_abc123   my-project     active   claude  2024-01-15
proj_def456   another-proj   active   claude  2024-01-10
```

### Create Project

```bash
otto-agent projects create
```

Interactive prompts for project details.

**Options:**

| Option | Description |
|--------|-------------|
| `--name <name>` | Project name |
| `--description <desc>` | Project description |
| `--agent <agent>` | Default agent (claude, openai) |
| `--json` | Output as JSON |

**Example:**

```bash
otto-agent projects create --name "My Project" --agent claude
```

### Link Directory to Project

```bash
otto-agent projects link [project-id]
```

Links the current directory to a project. Creates `.otto-agent.json` locally.

If no project ID is provided, shows an interactive picker.

### Show Project Details

```bash
otto-agent projects show [project-id]
```

Shows details for a project. Uses linked project if no ID provided.

**Options:**

| Option | Description |
|--------|-------------|
| `--json` | Output as JSON |

### Unlink Directory

```bash
otto-agent projects unlink
```

Removes the project link from the current directory.

---

## Runs

### List Runs

```bash
otto-agent runs list [project-id]
```

Lists runs for a project. Uses linked project if no ID provided.

**Options:**

| Option | Description |
|--------|-------------|
| `--limit <n>` | Number of runs to show (default: 20) |
| `--status <status>` | Filter by status |
| `--json` | Output as JSON |

**Example Output:**

```
ID            STORY    STATUS    DURATION   STARTED
run_abc123    US-001   success   15m 30s    2024-01-15 10:00
run_def456    US-002   running   5m 10s     2024-01-15 10:30
run_ghi789    US-003   failed    2m 45s     2024-01-15 09:00
```

### Create Run

```bash
otto-agent runs create [project-id]
```

Creates a new run. Automatically selects the next open story if not specified.

**Options:**

| Option | Description |
|--------|-------------|
| `--story <id>` | Specific story to run |
| `--agent <agent>` | Override agent (claude, openai) |
| `--json` | Output as JSON |
| `--follow` | Follow logs in real-time |

**Example:**

```bash
otto-agent runs create --story US-001 --follow
```

### Get Run Details

```bash
otto-agent runs show <run-id>
```

**Options:**

| Option | Description |
|--------|-------------|
| `--json` | Output as JSON |

### Stream Run Logs

```bash
otto-agent runs logs <run-id>
```

Streams logs in real-time using WebSocket connection.

**Options:**

| Option | Description |
|--------|-------------|
| `--follow` | Keep following new logs (default for running runs) |
| `--type <type>` | Filter by type (stdout, stderr, debug) |
| `--limit <n>` | Number of historical logs to fetch |

**Example Output:**

```
[2024-01-15 10:00:01] [stdout] [TOOL] Read: src/index.ts
[2024-01-15 10:00:02] [stdout] [TOOL] Edit: src/index.ts
[2024-01-15 10:00:05] [stdout] [TOOL] Bash: npm run test
[2024-01-15 10:00:30] [stdout] Tests passed!
```

---

## Configuration

### Config File Location

```
~/.otto-agent/config.json
```

### Config Structure

```json
{
  "apiUrl": "https://api.otto.dev",
  "token": "<jwt_token>",
  "refreshToken": "<refresh_token>",
  "expiresAt": "2024-01-15T12:00:00Z",
  "defaultOrgId": "org_abc123"
}
```

### Local Project Config

```
.otto-agent.json
```

Created when linking a directory to a project:

```json
{
  "projectId": "proj_abc123",
  "linkedAt": "2024-01-15T10:00:00Z"
}
```

---

## Environment Variables

| Variable | Description |
|----------|-------------|
| `OTTO_API_URL` | Override API URL |
| `OTTO_API_KEY` | API key for authentication |
| `OTTO_ORG_ID` | Default organization ID |
| `OTTO_DEBUG` | Enable debug logging |

---

## Exit Codes

| Code | Description |
|------|-------------|
| 0 | Success |
| 1 | General error |
| 2 | Authentication required |
| 3 | Resource not found |
| 4 | Validation error |

---

## Examples

### Complete Workflow

```bash
# Login
otto-agent login

# Create a project
otto-agent projects create --name "my-app" --agent claude

# Link current directory
otto-agent projects link

# Create a run (auto-selects next story)
otto-agent runs create --follow

# Check run status
otto-agent runs list

# View specific run logs
otto-agent runs logs run_abc123
```

### CI/CD Integration

```bash
# Use API key in CI
export OTTO_API_KEY="otto_xxx..."

# Create run and wait for completion
otto-agent runs create --json | jq -r '.id' | xargs -I {} otto-agent runs logs {} --follow

# Check exit code
if [ $? -eq 0 ]; then
  echo "Run succeeded"
else
  echo "Run failed"
fi
```

### Scripting with JSON Output

```bash
# Get all project IDs
otto-agent projects list --json | jq -r '.projects[].id'

# Get failed runs
otto-agent runs list --status failed --json | jq '.runs'

# Create run and extract ID
RUN_ID=$(otto-agent runs create --json | jq -r '.id')
echo "Created run: $RUN_ID"
```
