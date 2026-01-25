/**
 * System Health Page
 * Displays system health monitoring, stuck runs, queue metrics, and health events
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOrgContext } from '@/hooks/useOrgContext'
import { api } from '@/lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Activity,
  Clock,
  Play,
  Zap,
  Server,
  ArrowRight,
  AlertCircle,
} from 'lucide-react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'

// Types
interface HealthSummary {
  status: 'healthy' | 'warning' | 'critical'
  stuckRunCount: number
  pendingRunCount: number
  runningRunCount: number
  recentRecoveries: number
  recentFailures: number
}

interface StuckRun {
  runId: string
  projectId: string
  storyId: string | null
  status: string
  agent: string
  reason: 'pending_timeout' | 'no_logs' | 'no_heartbeat'
  stuckSince: string
  minutesStuck: number
  recoveryAttempts: number
  podName: string | null
  podNamespace: string | null
  createdAt: string
}

interface QueueMetrics {
  name: string
  waiting: number
  active: number
  completed: number
  failed: number
  delayed: number
  paused: number
  isPaused: boolean
}

interface AllQueueMetrics {
  queues: QueueMetrics[]
  totalWaiting: number
  totalActive: number
  totalFailed: number
  isHealthy: boolean
}

interface HealthEvent {
  id: string
  eventType: string
  runId: string | null
  projectId: string | null
  details: Record<string, unknown>
  createdAt: string
}

// Helper functions
function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffSec = Math.floor(diffMs / 1000)
  const diffMin = Math.floor(diffSec / 60)
  const diffHour = Math.floor(diffMin / 60)
  const diffDay = Math.floor(diffHour / 24)

  if (diffSec < 60) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  if (diffHour < 24) return `${diffHour}h ago`
  if (diffDay < 7) return `${diffDay}d ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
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

function getStatusIcon(status: HealthSummary['status']) {
  switch (status) {
    case 'healthy':
      return <CheckCircle2 className="h-6 w-6 text-green-500" />
    case 'warning':
      return <AlertTriangle className="h-6 w-6 text-yellow-500" />
    case 'critical':
      return <XCircle className="h-6 w-6 text-red-500" />
    default:
      return <Activity className="h-6 w-6 text-muted-foreground" />
  }
}

function getReasonBadge(reason: StuckRun['reason']) {
  switch (reason) {
    case 'pending_timeout':
      return <Badge variant="warning">Pending Timeout</Badge>
    case 'no_logs':
      return <Badge variant="destructive">No Logs</Badge>
    case 'no_heartbeat':
      return <Badge variant="destructive">No Heartbeat</Badge>
    default:
      return <Badge variant="secondary">{reason}</Badge>
  }
}

function getEventTypeIcon(eventType: string) {
  switch (eventType) {
    case 'stuck_run_detected':
      return <AlertTriangle className="h-4 w-4 text-yellow-500" />
    case 'recovery_attempted':
      return <RefreshCw className="h-4 w-4 text-blue-500" />
    case 'recovery_succeeded':
      return <CheckCircle2 className="h-4 w-4 text-green-500" />
    case 'recovery_failed':
      return <XCircle className="h-4 w-4 text-red-500" />
    case 'orphan_pod_cleaned':
      return <Server className="h-4 w-4 text-purple-500" />
    case 'worker_stalled':
      return <AlertCircle className="h-4 w-4 text-orange-500" />
    case 'queue_backed_up':
      return <Clock className="h-4 w-4 text-red-500" />
    default:
      return <Activity className="h-4 w-4 text-muted-foreground" />
  }
}

// Loading skeletons
function SummaryCardSkeleton() {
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

function TableSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border p-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="flex-1 space-y-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  )
}

export function SystemHealthPage() {
  const { hasOrg } = useOrgContext()
  const navigate = useNavigate()

  // State
  const [summary, setSummary] = useState<HealthSummary | null>(null)
  const [stuckRuns, setStuckRuns] = useState<StuckRun[]>([])
  const [queueMetrics, setQueueMetrics] = useState<AllQueueMetrics | null>(null)
  const [events, setEvents] = useState<HealthEvent[]>([])
  const [eventsTotal, setEventsTotal] = useState(0)

  const [isLoadingSummary, setIsLoadingSummary] = useState(true)
  const [isLoadingStuckRuns, setIsLoadingStuckRuns] = useState(true)
  const [isLoadingQueues, setIsLoadingQueues] = useState(true)
  const [isLoadingEvents, setIsLoadingEvents] = useState(true)
  const [isRecovering, setIsRecovering] = useState<string | null>(null)
  const [isRunningHealthCheck, setIsRunningHealthCheck] = useState(false)

  const [error, setError] = useState<string | null>(null)

  // Fetch health summary
  const fetchSummary = useCallback(async () => {
    setIsLoadingSummary(true)
    try {
      const data = await api.get<{ summary: HealthSummary }>('/api/health/system/summary')
      setSummary(data.summary)
    } catch (err) {
      console.error('Failed to fetch health summary:', err)
      setError('Failed to load health summary')
    } finally {
      setIsLoadingSummary(false)
    }
  }, [])

  // Fetch stuck runs
  const fetchStuckRuns = useCallback(async () => {
    setIsLoadingStuckRuns(true)
    try {
      const data = await api.get<{ stuckRuns: StuckRun[] }>('/api/health/system/stuck-runs')
      setStuckRuns(data.stuckRuns)
    } catch (err) {
      console.error('Failed to fetch stuck runs:', err)
    } finally {
      setIsLoadingStuckRuns(false)
    }
  }, [])

  // Fetch queue metrics
  const fetchQueueMetrics = useCallback(async () => {
    setIsLoadingQueues(true)
    try {
      const data = await api.get<AllQueueMetrics>('/api/health/system/queues')
      setQueueMetrics(data)
    } catch (err) {
      console.error('Failed to fetch queue metrics:', err)
    } finally {
      setIsLoadingQueues(false)
    }
  }, [])

  // Fetch health events
  const fetchEvents = useCallback(async () => {
    setIsLoadingEvents(true)
    try {
      const data = await api.get<{ events: HealthEvent[]; total: number }>(
        '/api/health/system/events?limit=20'
      )
      setEvents(data.events)
      setEventsTotal(data.total)
    } catch (err) {
      console.error('Failed to fetch health events:', err)
    } finally {
      setIsLoadingEvents(false)
    }
  }, [])

  // Fetch all data
  const fetchAllData = useCallback(async () => {
    setError(null)
    await Promise.all([fetchSummary(), fetchStuckRuns(), fetchQueueMetrics(), fetchEvents()])
  }, [fetchSummary, fetchStuckRuns, fetchQueueMetrics, fetchEvents])

  useEffect(() => {
    if (hasOrg) {
      fetchAllData()
    }
  }, [hasOrg, fetchAllData])

  // Auto-refresh every 30 seconds
  useEffect(() => {
    if (!hasOrg) return

    const interval = setInterval(fetchAllData, 30000)
    return () => clearInterval(interval)
  }, [hasOrg, fetchAllData])

  // Recover stuck run
  const handleRecover = async (runId: string) => {
    setIsRecovering(runId)
    try {
      await api.post(`/api/health/system/runs/${runId}/recover`, {})
      await fetchAllData()
    } catch (err) {
      console.error('Failed to recover run:', err)
      setError('Failed to recover run')
    } finally {
      setIsRecovering(null)
    }
  }

  // Trigger manual health check
  const handleHealthCheck = async () => {
    setIsRunningHealthCheck(true)
    try {
      await api.post('/api/health/system/check', {})
      await fetchAllData()
    } catch (err) {
      console.error('Failed to run health check:', err)
      setError('Failed to run health check')
    } finally {
      setIsRunningHealthCheck(false)
    }
  }

  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Activity className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization to view system health.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">System Health</h1>
          <p className="mt-2 text-muted-foreground">
            Monitor system health, stuck runs, and queue status
          </p>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={fetchAllData}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button onClick={handleHealthCheck} disabled={isRunningHealthCheck}>
            {isRunningHealthCheck ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                Running...
              </>
            ) : (
              <>
                <Zap className="mr-2 h-4 w-4" />
                Run Health Check
              </>
            )}
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        {isLoadingSummary ? (
          <>
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
          </>
        ) : summary ? (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-2">
                  {getStatusIcon(summary.status)}
                  Overall Status
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className={`text-2xl font-bold capitalize ${getStatusColor(summary.status)}`}>
                  {summary.status}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" />
                  Stuck Runs
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{summary.stuckRunCount}</p>
                <p className="text-xs text-muted-foreground">Needs attention</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Clock className="h-4 w-4" />
                  Pending
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{summary.pendingRunCount}</p>
                <p className="text-xs text-muted-foreground">Waiting to start</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Play className="h-4 w-4" />
                  Running
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{summary.runningRunCount}</p>
                <p className="text-xs text-muted-foreground">In progress</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <RefreshCw className="h-4 w-4" />
                  Recoveries (1h)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold text-green-500">{summary.recentRecoveries}</p>
                <p className="text-xs text-muted-foreground">
                  {summary.recentFailures > 0 && (
                    <span className="text-red-500">{summary.recentFailures} failed</span>
                  )}
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>

      {/* Tabs for different views */}
      <Tabs defaultValue="stuck-runs">
        <TabsList>
          <TabsTrigger value="stuck-runs">
            Stuck Runs
            {stuckRuns.length > 0 && (
              <Badge variant="destructive" className="ml-2">
                {stuckRuns.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="queues">Queue Metrics</TabsTrigger>
          <TabsTrigger value="events">Health Events</TabsTrigger>
        </TabsList>

        {/* Stuck Runs Tab */}
        <TabsContent value="stuck-runs" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Stuck Runs</CardTitle>
              <CardDescription>
                Runs that need attention - pending too long or no recent activity
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingStuckRuns ? (
                <TableSkeleton />
              ) : stuckRuns.length === 0 ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <CheckCircle2 className="h-12 w-12 text-green-500" />
                  <p className="mt-4 text-lg font-medium">All runs are healthy</p>
                  <p className="text-sm text-muted-foreground">No stuck runs detected</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Run ID</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Stuck For</TableHead>
                      <TableHead>Attempts</TableHead>
                      <TableHead>Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stuckRuns.map((run) => (
                      <TableRow key={run.runId}>
                        <TableCell>
                          <button
                            className="font-mono text-sm hover:underline"
                            onClick={() =>
                              navigate(`/projects/${run.projectId}/runs/${run.runId}`)
                            }
                          >
                            {run.runId.slice(0, 8)}...
                          </button>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{run.status}</Badge>
                        </TableCell>
                        <TableCell>{getReasonBadge(run.reason)}</TableCell>
                        <TableCell>
                          <span className="text-sm text-muted-foreground">
                            {run.minutesStuck}m
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="text-sm">{run.recoveryAttempts}/3</span>
                        </TableCell>
                        <TableCell>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleRecover(run.runId)}
                            disabled={isRecovering === run.runId || run.recoveryAttempts >= 3}
                          >
                            {isRecovering === run.runId ? (
                              <RefreshCw className="h-4 w-4 animate-spin" />
                            ) : (
                              <>
                                <RefreshCw className="mr-1 h-3 w-3" />
                                Recover
                              </>
                            )}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Queue Metrics Tab */}
        <TabsContent value="queues" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2">
            {isLoadingQueues ? (
              <>
                <Card>
                  <CardHeader>
                    <Skeleton className="h-6 w-32" />
                  </CardHeader>
                  <CardContent>
                    <TableSkeleton />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <Skeleton className="h-6 w-32" />
                  </CardHeader>
                  <CardContent>
                    <TableSkeleton />
                  </CardContent>
                </Card>
              </>
            ) : queueMetrics ? (
              queueMetrics.queues.map((queue) => (
                <Card key={queue.name}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base">{queue.name}</CardTitle>
                      {queue.isPaused ? (
                        <Badge variant="warning">Paused</Badge>
                      ) : (
                        <Badge variant="success">Active</Badge>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="text-center">
                        <p className="text-2xl font-bold text-yellow-500">{queue.waiting}</p>
                        <p className="text-xs text-muted-foreground">Waiting</p>
                      </div>
                      <div className="text-center">
                        <p className="text-2xl font-bold text-blue-500">{queue.active}</p>
                        <p className="text-xs text-muted-foreground">Active</p>
                      </div>
                      <div className="text-center">
                        <p className="text-2xl font-bold text-red-500">{queue.failed}</p>
                        <p className="text-xs text-muted-foreground">Failed</p>
                      </div>
                    </div>
                    <div className="mt-4 flex justify-between text-sm text-muted-foreground">
                      <span>Completed: {queue.completed}</span>
                      <span>Delayed: {queue.delayed}</span>
                    </div>
                  </CardContent>
                </Card>
              ))
            ) : null}
          </div>

          {queueMetrics && (
            <Card className="mt-4">
              <CardHeader>
                <CardTitle className="text-base">Queue Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4">
                    <div>
                      <span className="text-sm text-muted-foreground">Total Waiting: </span>
                      <span className="font-bold">{queueMetrics.totalWaiting}</span>
                    </div>
                    <div>
                      <span className="text-sm text-muted-foreground">Total Active: </span>
                      <span className="font-bold">{queueMetrics.totalActive}</span>
                    </div>
                    <div>
                      <span className="text-sm text-muted-foreground">Total Failed: </span>
                      <span className="font-bold text-red-500">{queueMetrics.totalFailed}</span>
                    </div>
                  </div>
                  <Badge variant={queueMetrics.isHealthy ? 'success' : 'destructive'}>
                    {queueMetrics.isHealthy ? 'Healthy' : 'Unhealthy'}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* Health Events Tab */}
        <TabsContent value="events" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Health Events</CardTitle>
              <CardDescription>
                {eventsTotal} total events
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingEvents ? (
                <TableSkeleton />
              ) : events.length === 0 ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <Activity className="h-8 w-8 text-muted-foreground" />
                  <p className="mt-2 text-sm text-muted-foreground">No health events yet</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {events.map((event) => (
                    <div
                      key={event.id}
                      className="flex items-start gap-3 rounded-lg border p-3"
                    >
                      <div className="mt-0.5">{getEventTypeIcon(event.eventType)}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">
                            {event.eventType.replace(/_/g, ' ')}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {formatRelativeTime(event.createdAt)}
                          </span>
                        </div>
                        {event.runId && (
                          <button
                            className="text-xs text-primary hover:underline"
                            onClick={() =>
                              event.projectId &&
                              navigate(`/projects/${event.projectId}/runs/${event.runId}`)
                            }
                          >
                            Run: {event.runId.slice(0, 8)}...
                          </button>
                        )}
                        {event.details && Object.keys(event.details).length > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {JSON.stringify(event.details).slice(0, 100)}
                            {JSON.stringify(event.details).length > 100 && '...'}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
