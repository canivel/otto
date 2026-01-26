# Otto Credential Sync

Desktop client that automatically syncs your Claude CLI credentials to the Otto server.

## Quick Start

### Windows

**Option 1: Double-click the batch file**
```
tools\credential-sync\otto-sync.bat
```

**Option 2: Run from project root**
```bash
npm run sync:login    # Login to Otto
npm run sync:start    # Start syncing
npm run sync:status   # Check status
```

### macOS / Linux

**Option 1: Run the shell script**
```bash
cd tools/credential-sync
chmod +x otto-sync.sh   # First time only
./otto-sync.sh login    # Login to Otto
./otto-sync.sh          # Start syncing
```

**Option 2: Run from project root**
```bash
npm run sync:login    # Login to Otto
npm run sync:start    # Start syncing
npm run sync:status   # Check status
```

## Commands

| Command | Description |
|---------|-------------|
| `login` | Authenticate with Otto via browser |
| `logout` | Clear stored credentials |
| `status` | Show current sync status |
| `daemon` | Run as background process |
| `(none)` | Interactive mode |

## How It Works

1. **Login**: Opens your browser to authenticate with Otto via Clerk
2. **Watch**: Monitors your Claude credentials file for changes
3. **Sync**: Automatically uploads credentials to the Otto server
4. **Keep-Alive**: Periodically refreshes credentials to prevent expiration

## Configuration

Environment variables (optional):

| Variable | Default | Description |
|----------|---------|-------------|
| `OTTO_SERVER_URL` | `http://localhost:3005` | Otto API server URL |
| `OTTO_FRONTEND_URL` | `http://localhost:5173` | Otto frontend URL |

## Prerequisites

- Node.js 18+
- Claude CLI installed and logged in (`claude --login`)

## Troubleshooting

**"No credentials found"**
- Run `claude --login` in your terminal first to authenticate with Claude

**"Login failed"**
- Make sure the Otto server is running
- Check that the URLs are correct for your environment

**Browser doesn't open**
- Manually open the URL shown in the terminal
