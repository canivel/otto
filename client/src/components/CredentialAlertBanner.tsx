/**
 * Global credential expiration alert banner
 * Displays a persistent alert at the top of the app when Claude credentials are expired
 */

import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useOrgContext } from '../hooks/useOrgContext'
import { api } from '../lib/api'
import { AlertTriangle, X } from 'lucide-react'
import { Button } from './ui/button'

interface ClaudeCredentialStatus {
  connected: boolean
  expired?: boolean
  expiresInDays?: number
}

export function CredentialAlertBanner() {
  const { orgId, hasOrg } = useOrgContext()
  const [status, setStatus] = useState<ClaudeCredentialStatus | null>(null)
  const [isDismissed, setIsDismissed] = useState(false)

  useEffect(() => {
    if (!orgId || !hasOrg) return

    async function fetchStatus() {
      try {
        const data = await api.get<ClaudeCredentialStatus>('/api/claude-auth/status')
        setStatus(data)
        // Reset dismissed state when status changes
        if (data.expired) {
          setIsDismissed(false)
        }
      } catch (err) {
        console.error('Failed to fetch credential status:', err)
      }
    }

    fetchStatus()

    // Poll every 5 minutes
    const interval = setInterval(fetchStatus, 5 * 60 * 1000)
    return () => clearInterval(interval)
  }, [orgId, hasOrg])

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
  )
}
