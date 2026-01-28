/**
 * Global credential expiration alert banner
 * Displays a persistent alert at the top of the app when Claude credentials are expired
 */

import { useState, useEffect, useRef, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useOrgContext } from '../hooks/useOrgContext'
import { api } from '../lib/api'
import { AlertTriangle, X, RefreshCw } from 'lucide-react'
import { Button } from './ui/button'

interface ClaudeCredentialStatus {
  connected: boolean
  expired?: boolean
  expiresInDays?: number
}

// Poll intervals
const NORMAL_POLL_INTERVAL = 5 * 60 * 1000 // 5 minutes when credentials are OK
const EXPIRED_POLL_INTERVAL = 15 * 1000    // 15 seconds when expired (checking for updates)

export function CredentialAlertBanner() {
  const { orgId, hasOrg } = useOrgContext()
  const [status, setStatus] = useState<ClaudeCredentialStatus | null>(null)
  const [isDismissed, setIsDismissed] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchStatus = useCallback(async () => {
    if (!orgId || !hasOrg) return

    try {
      const data = await api.get<ClaudeCredentialStatus>('/api/claude-auth/status')
      setStatus(data)
      // Reset dismissed state when status changes to expired
      if (data.expired) {
        setIsDismissed(false)
      }
    } catch (err) {
      console.error('Failed to fetch credential status:', err)
    }
  }, [orgId, hasOrg])

  // Manual refresh handler
  const handleRefresh = async () => {
    setIsRefreshing(true)
    await fetchStatus()
    setIsRefreshing(false)
  }

  useEffect(() => {
    if (!orgId || !hasOrg) return

    // Initial fetch
    fetchStatus()

    // Clear any existing interval
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
    }

    // Set up polling - poll more frequently when expired
    const pollInterval = status?.expired ? EXPIRED_POLL_INTERVAL : NORMAL_POLL_INTERVAL
    intervalRef.current = setInterval(fetchStatus, pollInterval)

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current)
      }
    }
  }, [orgId, hasOrg, status?.expired, fetchStatus])

  // Don't show if no org, not loaded, not expired, or dismissed
  if (!hasOrg || !status || !status.expired || isDismissed) {
    return null
  }

  return (
    <div className="bg-red-600 text-white px-4 py-2">
      <div className="flex items-center justify-between max-w-screen-xl mx-auto">
        <div className="flex items-center gap-3">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <p className="text-sm font-medium">
            Claude credentials have expired. Agent runs will fail.{' '}
            <Link
              to="/settings"
              className="underline hover:no-underline font-semibold"
            >
              Update credentials now
            </Link>
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-red-700 hover:text-white h-6 w-6 p-0"
            onClick={handleRefresh}
            disabled={isRefreshing}
            title="Check for updated credentials"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className="sr-only">Refresh</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-white hover:bg-red-700 hover:text-white h-6 w-6 p-0"
            onClick={() => setIsDismissed(true)}
          >
            <X className="h-4 w-4" />
            <span className="sr-only">Dismiss</span>
          </Button>
        </div>
      </div>
    </div>
  )
}
