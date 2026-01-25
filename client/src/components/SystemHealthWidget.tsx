/**
 * System Health Widget
 * Small widget for dashboard showing overall system health status
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOrgContext } from '@/hooks/useOrgContext'
import { api } from '@/lib/api'
import { Card, CardContent, CardHeader, CardDescription } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Activity,
  ArrowRight,
} from 'lucide-react'
import { cn } from '@/lib/utils'

interface HealthSummary {
  status: 'healthy' | 'warning' | 'critical'
  stuckRunCount: number
  pendingRunCount: number
  runningRunCount: number
  recentRecoveries: number
  recentFailures: number
}

function getStatusIcon(status: HealthSummary['status']) {
  switch (status) {
    case 'healthy':
      return <CheckCircle2 className="h-5 w-5 text-green-500" />
    case 'warning':
      return <AlertTriangle className="h-5 w-5 text-yellow-500" />
    case 'critical':
      return <XCircle className="h-5 w-5 text-red-500" />
    default:
      return <Activity className="h-5 w-5 text-muted-foreground" />
  }
}

function getStatusColor(status: HealthSummary['status']) {
  switch (status) {
    case 'healthy':
      return 'text-green-500'
    case 'warning':
      return 'text-yellow-500'
    case 'critical':
      return 'text-red-500'
    default:
      return 'text-muted-foreground'
  }
}

function getStatusBg(status: HealthSummary['status']) {
  switch (status) {
    case 'healthy':
      return 'bg-green-500/10 border-green-500/20'
    case 'warning':
      return 'bg-yellow-500/10 border-yellow-500/20'
    case 'critical':
      return 'bg-red-500/10 border-red-500/20'
    default:
      return 'bg-muted'
  }
}

export function SystemHealthWidget() {
  const { hasOrg } = useOrgContext()
  const navigate = useNavigate()

  const [summary, setSummary] = useState<HealthSummary | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchSummary = useCallback(async () => {
    if (!hasOrg) return

    try {
      const data = await api.get<{ summary: HealthSummary }>('/api/health/system/summary')
      setSummary(data.summary)
      setError(null)
    } catch (err) {
      console.error('Failed to fetch health summary:', err)
      setError('Unable to load')
    } finally {
      setIsLoading(false)
    }
  }, [hasOrg])

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  // Auto-refresh every 30 seconds
  useEffect(() => {
    if (!hasOrg) return

    const interval = setInterval(fetchSummary, 30000)
    return () => clearInterval(interval)
  }, [hasOrg, fetchSummary])

  if (!hasOrg) {
    return null
  }

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <Skeleton className="h-4 w-24" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-8 w-16" />
          <Skeleton className="mt-2 h-3 w-32" />
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card
        className="cursor-pointer transition-colors hover:bg-muted/50"
        onClick={() => navigate('/system-health')}
      >
        <CardHeader className="pb-2">
          <CardDescription className="flex items-center gap-1">
            <Activity className="h-4 w-4" />
            System Health
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{error}</p>
        </CardContent>
      </Card>
    )
  }

  if (!summary) {
    return null
  }

  return (
    <Card
      className={cn(
        'cursor-pointer transition-all hover:shadow-md',
        getStatusBg(summary.status)
      )}
      onClick={() => navigate('/system-health')}
    >
      <CardHeader className="pb-2">
        <CardDescription className="flex items-center gap-1">
          {getStatusIcon(summary.status)}
          System Health
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between">
          <div>
            <p className={cn('text-2xl font-bold capitalize', getStatusColor(summary.status))}>
              {summary.status}
            </p>
            <p className="text-xs text-muted-foreground">
              {summary.stuckRunCount > 0 ? (
                <span className="text-yellow-600">{summary.stuckRunCount} stuck runs</span>
              ) : (
                'All systems operational'
              )}
            </p>
          </div>
          <ArrowRight className="h-5 w-5 text-muted-foreground" />
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Alert banner for critical health issues
 * Show this at the top of the dashboard when there are stuck runs
 */
export function SystemHealthAlert() {
  const { hasOrg } = useOrgContext()
  const navigate = useNavigate()

  const [summary, setSummary] = useState<HealthSummary | null>(null)
  const [dismissed, setDismissed] = useState(false)

  const fetchSummary = useCallback(async () => {
    if (!hasOrg) return

    try {
      const data = await api.get<{ summary: HealthSummary }>('/api/health/system/summary')
      setSummary(data.summary)
    } catch {
      // Silently fail for the alert banner
    }
  }, [hasOrg])

  useEffect(() => {
    fetchSummary()
  }, [fetchSummary])

  // Auto-refresh every 60 seconds
  useEffect(() => {
    if (!hasOrg) return

    const interval = setInterval(fetchSummary, 60000)
    return () => clearInterval(interval)
  }, [hasOrg, fetchSummary])

  if (!hasOrg || !summary || dismissed) {
    return null
  }

  // Only show alert for warning or critical status
  if (summary.status === 'healthy') {
    return null
  }

  return (
    <div
      className={cn(
        'mb-6 flex items-center justify-between rounded-lg border p-4',
        summary.status === 'critical'
          ? 'border-red-500/50 bg-red-500/10'
          : 'border-yellow-500/50 bg-yellow-500/10'
      )}
    >
      <div className="flex items-center gap-3">
        {summary.status === 'critical' ? (
          <XCircle className="h-5 w-5 text-red-500" />
        ) : (
          <AlertTriangle className="h-5 w-5 text-yellow-500" />
        )}
        <div>
          <p className="font-medium">
            {summary.status === 'critical' ? 'Critical System Issue' : 'System Warning'}
          </p>
          <p className="text-sm text-muted-foreground">
            {summary.stuckRunCount} stuck run{summary.stuckRunCount !== 1 ? 's' : ''} detected.
            {summary.recentFailures > 0 && ` ${summary.recentFailures} recovery failures in the last hour.`}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          className="text-sm text-primary hover:underline"
          onClick={() => navigate('/system-health')}
        >
          View Details
        </button>
        <button
          className="text-sm text-muted-foreground hover:text-foreground"
          onClick={() => setDismissed(true)}
        >
          Dismiss
        </button>
      </div>
    </div>
  )
}
