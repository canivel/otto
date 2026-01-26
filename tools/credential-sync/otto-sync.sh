#!/bin/bash
# Otto Credential Sync - macOS/Linux Launcher
# Usage: ./otto-sync.sh [login|logout|status|daemon|install-service]

set -e

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# Default action
ACTION="${1:-}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    echo -e "${RED}Error: Node.js is not installed${NC}"
    echo "Please install Node.js from https://nodejs.org/"
    exit 1
fi

# Check if dependencies are installed
if [ ! -d "node_modules" ]; then
    echo -e "${YELLOW}Installing dependencies...${NC}"
    npm install
fi

# Determine OS
if [[ "$OSTYPE" == "darwin"* ]]; then
    PLATFORM="macos"
else
    PLATFORM="macos"  # Linux uses same script structure
fi

# Run the appropriate command
case "$ACTION" in
    "")
        echo ""
        echo "Otto Credential Sync - Interactive Mode"
        echo "========================================"
        npx ts-node ${PLATFORM}/otto-sync.ts
        ;;
    "login")
        npx ts-node ${PLATFORM}/otto-sync.ts --login
        ;;
    "logout")
        npx ts-node ${PLATFORM}/otto-sync.ts --logout
        ;;
    "status")
        npx ts-node ${PLATFORM}/otto-sync.ts --status
        ;;
    "daemon")
        npx ts-node ${PLATFORM}/otto-sync.ts --daemon
        ;;
    "install-service")
        npx ts-node ${PLATFORM}/otto-sync.ts --install-service
        ;;
    "uninstall-service")
        npx ts-node ${PLATFORM}/otto-sync.ts --uninstall-service
        ;;
    "help"|"-h"|"--help")
        echo ""
        echo "Otto Credential Sync - macOS/Linux Client"
        echo "=========================================="
        echo ""
        echo "Usage: ./otto-sync.sh [command]"
        echo ""
        echo "Commands:"
        echo "  (none)            Interactive mode - login and sync"
        echo "  login             Login to Otto server"
        echo "  logout            Logout and clear credentials"
        echo "  status            Show sync status"
        echo "  daemon            Run as background daemon"
        echo "  install-service   Install as launchd service (macOS)"
        echo "  uninstall-service Remove launchd service (macOS)"
        echo "  help              Show this help message"
        echo ""
        ;;
    *)
        echo -e "${RED}Unknown command: $ACTION${NC}"
        echo "Run './otto-sync.sh help' for usage"
        exit 1
        ;;
esac
