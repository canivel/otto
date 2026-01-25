/**
 * Terminal emulator component for live run log viewing
 * Uses xterm.js with WebGL renderer for performance
 * Connects to WebSocket for real-time log streaming
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { useAuth } from '@clerk/clerk-react'
import { Button } from '@/components/ui/button'
import { Maximize2, Minimize2, Wifi, WifiOff, Loader2 } from 'lucide-react'

/**
 * Log entry from WebSocket
 */
interface LogEntry {
  id: string
  timestamp: string
  type: 'stdout' | 'stderr' | 'system'
  content: string
}

/**
 * WebSocket message types
 */
interface RunLogMessage {
  type: 'run.log'
  runId: string
  logs: LogEntry[]
}

interface SubscribedMessage {
  type: 'subscribed'
  runId: string
}

interface UnsubscribedMessage {
  type: 'unsubscribed'
  runId: string
}

interface ErrorMessage {
  type: 'error'
  error: string
  runId?: string
}

interface PongMessage {
  type: 'pong'
  data?: { connected: boolean; userId: string }
}

type WebSocketMessage = RunLogMessage | SubscribedMessage | UnsubscribedMessage | ErrorMessage | PongMessage

/**
 * Connection status
 */
type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'reconnecting' | 'error'

/**
 * Terminal component props
 */
interface TerminalProps {
  runId: string
  isRunning?: boolean
  className?: string
}

/**
 * ANSI color codes for log types
 */
const COLORS = {
  stdout: '\x1b[37m', // White
  stderr: '\x1b[31m', // Red
  system: '\x1b[33m', // Yellow
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  timestamp: '\x1b[90m', // Gray
}

/**
 * Format timestamp for display
 */
function formatTimestamp(isoString: string): string {
  const date = new Date(isoString)
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

/**
 * Get the color code for a log type
 */
function getLogColor(type: LogEntry['type']): string {
  switch (type) {
    case 'stdout':
      return COLORS.stdout
    case 'stderr':
      return COLORS.stderr
    case 'system':
      return COLORS.system
    default:
      return COLORS.reset
  }
}

/**
 * Build WebSocket URL with auth token
 */
function buildWsUrl(token: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  const host = window.location.host
  return `${protocol}//${host}/ws?token=${encodeURIComponent(token)}`
}

/**
 * Terminal emulator component
 */
export function Terminal({ runId, isRunning = false, className = '' }: TerminalProps) {
  const { getToken } = useAuth()
  const terminalRef = useRef<HTMLDivElement>(null)
  const xtermRef = useRef<XTerm | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seenLogIdsRef = useRef<Set<string>>(new Set())
  const isAutoScrollingRef = useRef(true)

  const [status, setStatus] = useState<ConnectionStatus>('disconnected')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [autoScroll, setAutoScroll] = useState(true)

  /**
   * Write a log entry to the terminal
   */
  const writeLog = useCallback((log: LogEntry) => {
    const xterm = xtermRef.current
    if (!xterm) return

    // Skip duplicates
    if (seenLogIdsRef.current.has(log.id)) return
    seenLogIdsRef.current.add(log.id)

    const color = getLogColor(log.type)
    const timestamp = formatTimestamp(log.timestamp)
    const line = `${COLORS.timestamp}[${timestamp}]${COLORS.reset} ${color}${log.content}${COLORS.reset}\r\n`
    xterm.write(line)

    // Auto-scroll if enabled
    if (isAutoScrollingRef.current) {
      xterm.scrollToBottom()
    }
  }, [])

  /**
   * Initialize xterm
   */
  useEffect(() => {
    if (!terminalRef.current) return

    const xterm = new XTerm({
      cursorBlink: false,
      cursorStyle: 'bar',
      disableStdin: true,
      fontFamily: 'Menlo, Monaco, "Courier New", monospace',
      fontSize: 13,
      lineHeight: 1.2,
      scrollback: 10000,
      theme: {
        background: '#1e1e2e',
        foreground: '#cdd6f4',
        cursor: '#f5e0dc',
        cursorAccent: '#1e1e2e',
        selectionBackground: '#585b70',
        black: '#45475a',
        red: '#f38ba8',
        green: '#a6e3a1',
        yellow: '#f9e2af',
        blue: '#89b4fa',
        magenta: '#f5c2e7',
        cyan: '#94e2d5',
        white: '#bac2de',
        brightBlack: '#585b70',
        brightRed: '#f38ba8',
        brightGreen: '#a6e3a1',
        brightYellow: '#f9e2af',
        brightBlue: '#89b4fa',
        brightMagenta: '#f5c2e7',
        brightCyan: '#94e2d5',
        brightWhite: '#a6adc8',
      },
    })

    const fitAddon = new FitAddon()
    xterm.loadAddon(fitAddon)

    xterm.open(terminalRef.current)

    // Try to load WebGL addon for better performance
    try {
      const webglAddon = new WebglAddon()
      webglAddon.onContextLoss(() => {
        webglAddon.dispose()
      })
      xterm.loadAddon(webglAddon)
    } catch (e) {
      console.warn('WebGL addon could not be loaded, using canvas renderer:', e)
    }

    fitAddon.fit()

    xtermRef.current = xterm
    fitAddonRef.current = fitAddon

    // Handle resize
    const resizeObserver = new ResizeObserver(() => {
      if (fitAddonRef.current) {
        fitAddonRef.current.fit()
      }
    })
    resizeObserver.observe(terminalRef.current)

    // Detect user scroll to pause auto-scroll
    xterm.onScroll(() => {
      const buffer = xterm.buffer.active
      const isAtBottom = buffer.viewportY >= buffer.baseY
      isAutoScrollingRef.current = isAtBottom
      setAutoScroll(isAtBottom)
    })

    // Welcome message
    xterm.writeln(`${COLORS.system}[Terminal] Connecting to run ${runId.slice(0, 8)}...${COLORS.reset}`)

    return () => {
      resizeObserver.disconnect()
      xterm.dispose()
      xtermRef.current = null
      fitAddonRef.current = null
    }
  }, [runId])

  /**
   * Connect to WebSocket
   */
  useEffect(() => {
    let isMounted = true
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null
    let connectionTimeout: ReturnType<typeof setTimeout> | null = null

    const connect = async (): Promise<void> => {
      // Clean up existing connection
      if (wsRef.current) {
        wsRef.current.close()
        wsRef.current = null
      }

      if (!isMounted) return

      setStatus('connecting')

      try {
        const token = await getToken()
        if (!token || !isMounted) {
          if (isMounted) {
            setStatus('error')
            if (xtermRef.current) {
              xtermRef.current.writeln(`${COLORS.stderr}[Terminal] Failed to get authentication token${COLORS.reset}`)
            }
          }
          return
        }

        const wsUrl = buildWsUrl(token)
        const ws = new WebSocket(wsUrl)
        wsRef.current = ws

        // Set a connection timeout - if we don't get connected within 10 seconds, show error
        connectionTimeout = setTimeout(() => {
          if (isMounted && ws.readyState !== WebSocket.OPEN) {
            if (xtermRef.current) {
              xtermRef.current.writeln(`${COLORS.stderr}[Terminal] Connection timeout - server may be unavailable${COLORS.reset}`)
            }
            setStatus('error')
            ws.close()
          }
        }, 10000)

        ws.onopen = () => {
          // Clear connection timeout
          if (connectionTimeout) {
            clearTimeout(connectionTimeout)
            connectionTimeout = null
          }
          // Subscribe to run logs
          ws.send(JSON.stringify({
            type: 'subscribe',
            runId,
          }))
        }

        ws.onmessage = (event: MessageEvent) => {
          try {
            const message = JSON.parse(event.data as string) as WebSocketMessage

            switch (message.type) {
              case 'run.log':
                for (const log of message.logs) {
                  writeLog(log)
                }
                break
              case 'subscribed':
                if (isMounted) {
                  setStatus('connected')
                  if (xtermRef.current) {
                    xtermRef.current.writeln(`${COLORS.system}[Terminal] Connected to run ${runId.slice(0, 8)}${COLORS.reset}`)
                  }
                }
                break
              case 'error':
                console.error('WebSocket error:', message.error)
                // Display error in terminal
                if (xtermRef.current) {
                  xtermRef.current.writeln(`${COLORS.stderr}[Terminal] Error: ${message.error}${COLORS.reset}`)
                }
                // Set error status for access/subscription errors
                if (message.error?.includes('Access denied') || message.error?.includes('not found')) {
                  if (isMounted) setStatus('error')
                }
                break
              case 'pong':
                if (message.data?.connected && isMounted) {
                  setStatus('connected')
                }
                break
            }
          } catch (err) {
            console.error('Failed to parse WebSocket message:', err)
          }
        }

        ws.onerror = (err) => {
          console.error('WebSocket error:', err)
          // Clear connection timeout on error
          if (connectionTimeout) {
            clearTimeout(connectionTimeout)
            connectionTimeout = null
          }
          if (isMounted) {
            setStatus('error')
            if (xtermRef.current) {
              xtermRef.current.writeln(`${COLORS.stderr}[Terminal] WebSocket connection error${COLORS.reset}`)
            }
          }
        }

        ws.onclose = (event) => {
          wsRef.current = null

          // Only reconnect if mounted, run is still active, and not an intentional close
          if (isMounted && isRunning && event.code !== 1000) {
            setStatus('reconnecting')
            // Schedule reconnect after delay
            reconnectTimeout = setTimeout(() => {
              if (isMounted) {
                void connect()
              }
            }, 3000)
            reconnectTimeoutRef.current = reconnectTimeout
          } else if (isMounted) {
            setStatus('disconnected')
          }
        }
      } catch (err) {
        console.error('Failed to connect:', err)
        if (isMounted) setStatus('error')
      }
    }

    void connect()

    return () => {
      isMounted = false
      // Clean up WebSocket
      if (wsRef.current) {
        wsRef.current.close(1000, 'Component unmount')
        wsRef.current = null
      }
      // Clear connection timeout
      if (connectionTimeout) {
        clearTimeout(connectionTimeout)
      }
      // Clear reconnect timeout
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout)
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current)
        reconnectTimeoutRef.current = null
      }
    }
  }, [getToken, runId, isRunning, writeLog])

  /**
   * Handle fullscreen toggle
   */
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev)
    // Fit terminal after state updates
    setTimeout(() => {
      if (fitAddonRef.current) {
        fitAddonRef.current.fit()
      }
    }, 100)
  }, [])

  /**
   * Resume auto-scroll
   */
  const resumeAutoScroll = useCallback(() => {
    isAutoScrollingRef.current = true
    setAutoScroll(true)
    if (xtermRef.current) {
      xtermRef.current.scrollToBottom()
    }
  }, [])

  /**
   * Get status indicator
   */
  const getStatusIndicator = () => {
    switch (status) {
      case 'connecting':
        return (
          <div className="flex items-center gap-1.5 text-yellow-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-xs">Connecting</span>
          </div>
        )
      case 'connected':
        return (
          <div className="flex items-center gap-1.5 text-green-500">
            <Wifi className="h-4 w-4" />
            <span className="text-xs">Connected</span>
          </div>
        )
      case 'reconnecting':
        return (
          <div className="flex items-center gap-1.5 text-yellow-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="text-xs">Reconnecting</span>
          </div>
        )
      case 'disconnected':
        return (
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <WifiOff className="h-4 w-4" />
            <span className="text-xs">Disconnected</span>
          </div>
        )
      case 'error':
        return (
          <div className="flex items-center gap-1.5 text-red-500">
            <WifiOff className="h-4 w-4" />
            <span className="text-xs">Error</span>
          </div>
        )
    }
  }

  const containerClass = isFullscreen
    ? 'fixed inset-0 z-50 bg-background flex flex-col'
    : `relative flex flex-col ${className}`

  return (
    <div className={containerClass}>
      {/* Header */}
      <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">Terminal</span>
          {getStatusIndicator()}
        </div>
        <div className="flex items-center gap-2">
          {!autoScroll && (
            <Button
              variant="ghost"
              size="sm"
              onClick={resumeAutoScroll}
              className="h-7 text-xs"
            >
              Resume scroll
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleFullscreen}
            className="h-7 w-7"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4" />
            ) : (
              <Maximize2 className="h-4 w-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Terminal */}
      <div
        ref={terminalRef}
        className={`flex-1 ${isFullscreen ? 'h-full' : 'min-h-[400px]'}`}
      />
    </div>
  )
}
