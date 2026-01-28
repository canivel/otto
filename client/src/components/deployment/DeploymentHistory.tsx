/**
 * Deployment History Component
 * Shows the history of deployments with status, logs, and rollback options
 */

import { useState, useEffect, useCallback } from 'react'
import { api } from '../../lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Skeleton } from '../ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import {
  History,
  RefreshCw,
  ExternalLink,
  FileText,
  RotateCcw,
  Clock,
  GitCommit,
  GitBranch,
  CheckCircle,
  XCircle,
  Loader2,
  AlertTriangle,
  Ban,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'

// Types
type DeploymentStatus =
  | 'pending'
  | 'building'
  | 'deploying'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'rolled_back'

type DeploymentTrigger = 'auto_merge' | 'manual' | 'preview' | 'rollback'

interface DeploymentRun {
  id: string
  environmentId: string
  runId: string | null
  status: DeploymentStatus
  trigger: DeploymentTrigger
  commitSha: string | null
  branch: string | null
  previewUrl: string | null
  buildLogs: string | null
  deployLogs: string | null
  errorMessage: string | null
  durationMs: number | null
  startedAt: string | null
  completedAt: string | null
  createdAt: string
  metadata: Record<string, unknown>
  environment?: {
    id: string
    name: string
    type: 'development' | 'staging' | 'production'
  }
}

interface DeploymentHistoryProps {
  projectId: string
}

// Status configuration
const STATUS_CONFIG: Record<DeploymentStatus, {
  label: string
  variant: 'default' | 'success' | 'destructive' | 'secondary' | 'outline'
  icon: typeof CheckCircle
}> = {
  pending: { label: 'Pending', variant: 'secondary', icon: Clock },
  building: { label: 'Building', variant: 'default', icon: Loader2 },
  deploying: { label: 'Deploying', variant: 'default', icon: Loader2 },
  succeeded: { label: 'Succeeded', variant: 'success', icon: CheckCircle },
  failed: { label: 'Failed', variant: 'destructive', icon: XCircle },
  cancelled: { label: 'Cancelled', variant: 'secondary', icon: Ban },
  rolled_back: { label: 'Rolled Back', variant: 'outline', icon: RotateCcw },
}

// Trigger labels
const TRIGGER_LABELS: Record<DeploymentTrigger, string> = {
  auto_merge: 'Auto (merge)',
  manual: 'Manual',
  preview: 'Preview',
  rollback: 'Rollback',
}

// Helper functions
function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`
  const mins = Math.floor(ms / 60000)
  const secs = Math.floor((ms % 60000) / 1000)
  return `${mins}m ${secs}s`
}

function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffMins = Math.floor(diffMs / (1000 * 60))
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  if (diffHours < 24) return `${diffHours}h ago`
  if (diffDays < 7) return `${diffDays}d ago`

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function truncateCommitSha(sha: string): string {
  return sha.substring(0, 7)
}

export function DeploymentHistory({ projectId }: DeploymentHistoryProps) {
  const [runs, setRuns] = useState<DeploymentRun[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedRun, setSelectedRun] = useState<DeploymentRun | null>(null)
  const [isLogsOpen, setIsLogsOpen] = useState(false)
  const [expandedRun, setExpandedRun] = useState<string | null>(null)
  const [filterEnv, setFilterEnv] = useState<string>('all')
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [isRollingBack, setIsRollingBack] = useState<string | null>(null)

  // Fetch deployment runs
  const fetchRuns = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    try {
      const params = new URLSearchParams()
      if (filterEnv !== 'all') params.set('environmentId', filterEnv)
      if (filterStatus !== 'all') params.set('status', filterStatus)
      params.set('limit', '50')

      const data = await api.get<{ runs: DeploymentRun[] }>(
        `/api/projects/${projectId}/deployment/runs?${params.toString()}`
      )
      setRuns(data.runs)
    } catch (err) {
      console.error('Failed to fetch deployment runs:', err)
      setError('Failed to load deployment history')
    } finally {
      setIsLoading(false)
    }
  }, [projectId, filterEnv, filterStatus])

  useEffect(() => {
    fetchRuns()
  }, [fetchRuns])

  // Get unique environments for filter
  const environments = [...new Map(
    runs
      .filter((r): r is typeof r & { environment: NonNullable<typeof r.environment> } => !!r.environment?.id)
      .map((r) => [r.environment.id, r.environment] as const)
  ).values()]

  // View logs
  const handleViewLogs = (run: DeploymentRun) => {
    setSelectedRun(run)
    setIsLogsOpen(true)
  }

  // Rollback deployment
  const handleRollback = async (run: DeploymentRun) => {
    if (!run.environment?.id) return
    if (!confirm(`Are you sure you want to rollback to this deployment?`)) return

    setIsRollingBack(run.id)
    try {
      await api.post(`/api/projects/${projectId}/deployment/runs/${run.id}/rollback`)
      await fetchRuns()
    } catch (err) {
      console.error('Failed to rollback:', err)
    } finally {
      setIsRollingBack(null)
    }
  }

  // Toggle run details
  const toggleExpanded = (runId: string) => {
    setExpandedRun(expandedRun === runId ? null : runId)
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <History className="h-5 w-5" />
                Deployment History
              </CardTitle>
              <CardDescription>
                View past deployments, logs, and rollback if needed
              </CardDescription>
            </div>
            <Button variant="outline" onClick={fetchRuns} disabled={isLoading}>
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {/* Filters */}
          <div className="flex items-center gap-4 mb-6">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Environment:</span>
              <Select value={filterEnv} onValueChange={setFilterEnv}>
                <SelectTrigger className="w-40">
                  <SelectValue placeholder="All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Environments</SelectItem>
                  {environments.map((env) => (
                    <SelectItem key={env?.id} value={env?.id || ''}>
                      {env?.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Status:</span>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-32">
                  <SelectValue placeholder="All" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="succeeded">Succeeded</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="building">Building</SelectItem>
                  <SelectItem value="deploying">Deploying</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive flex items-center gap-2 mb-4">
              <AlertTriangle className="h-4 w-4" />
              {error}
            </div>
          )}

          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : runs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <History className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No Deployments Yet</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Deployments will appear here once you trigger them
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {runs.map((run) => {
                const statusConfig = STATUS_CONFIG[run.status]
                const StatusIcon = statusConfig?.icon || Clock
                const isExpanded = expandedRun === run.id

                return (
                  <div key={run.id} className="rounded-lg border">
                    {/* Main row */}
                    <div
                      className="flex items-center justify-between p-4 cursor-pointer hover:bg-muted/50"
                      onClick={() => toggleExpanded(run.id)}
                    >
                      <div className="flex items-center gap-4">
                        {/* Status Badge */}
                        <Badge variant={statusConfig?.variant || 'secondary'} className="flex items-center gap-1">
                          <StatusIcon className={`h-3 w-3 ${['building', 'deploying'].includes(run.status) ? 'animate-spin' : ''}`} />
                          {statusConfig?.label || run.status}
                        </Badge>

                        {/* Environment */}
                        {run.environment && (
                          <Badge variant="outline">{run.environment.name}</Badge>
                        )}

                        {/* Branch & Commit */}
                        <div className="flex items-center gap-3 text-sm text-muted-foreground">
                          {run.branch && (
                            <span className="flex items-center gap-1">
                              <GitBranch className="h-3 w-3" />
                              {run.branch}
                            </span>
                          )}
                          {run.commitSha && (
                            <span className="flex items-center gap-1 font-mono">
                              <GitCommit className="h-3 w-3" />
                              {truncateCommitSha(run.commitSha)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        {/* Duration */}
                        {run.durationMs && (
                          <span className="text-sm text-muted-foreground flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatDuration(run.durationMs)}
                          </span>
                        )}

                        {/* Trigger */}
                        <Badge variant="secondary" className="text-xs">
                          {TRIGGER_LABELS[run.trigger] || run.trigger}
                        </Badge>

                        {/* Time */}
                        <span className="text-sm text-muted-foreground">
                          {formatRelativeTime(run.createdAt)}
                        </span>

                        {/* Expand icon */}
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        )}
                      </div>
                    </div>

                    {/* Expanded details */}
                    {isExpanded && (
                      <div className="border-t bg-muted/30 p-4">
                        <div className="flex items-center justify-between">
                          <div className="space-y-2 text-sm">
                            {run.previewUrl && (
                              <div className="flex items-center gap-2">
                                <span className="text-muted-foreground">Preview URL:</span>
                                <a
                                  href={run.previewUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-primary hover:underline flex items-center gap-1"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {run.previewUrl}
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              </div>
                            )}
                            {run.errorMessage && (
                              <div className="flex items-start gap-2 text-destructive">
                                <AlertTriangle className="h-4 w-4 mt-0.5" />
                                <span>{run.errorMessage}</span>
                              </div>
                            )}
                            {run.startedAt && (
                              <div>
                                <span className="text-muted-foreground">Started:</span>{' '}
                                {new Date(run.startedAt).toLocaleString()}
                              </div>
                            )}
                            {run.completedAt && (
                              <div>
                                <span className="text-muted-foreground">Completed:</span>{' '}
                                {new Date(run.completedAt).toLocaleString()}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            {/* View Logs */}
                            {(run.buildLogs || run.deployLogs) && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleViewLogs(run)
                                }}
                              >
                                <FileText className="h-4 w-4" />
                                View Logs
                              </Button>
                            )}

                            {/* Rollback */}
                            {run.status === 'succeeded' && run.environment?.id && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleRollback(run)
                                }}
                                disabled={isRollingBack === run.id}
                              >
                                {isRollingBack === run.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-4 w-4" />
                                )}
                                Rollback
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Logs Dialog */}
      <Dialog open={isLogsOpen} onOpenChange={setIsLogsOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Deployment Logs
            </DialogTitle>
            <DialogDescription>
              {selectedRun?.environment?.name} - {selectedRun?.commitSha ? truncateCommitSha(selectedRun.commitSha) : 'No commit'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 overflow-y-auto max-h-[60vh]">
            {selectedRun?.buildLogs && (
              <div>
                <h4 className="font-medium mb-2">Build Logs</h4>
                <pre className="bg-muted p-4 rounded-lg text-xs overflow-x-auto whitespace-pre-wrap font-mono">
                  {selectedRun.buildLogs}
                </pre>
              </div>
            )}
            {selectedRun?.deployLogs && (
              <div>
                <h4 className="font-medium mb-2">Deploy Logs</h4>
                <pre className="bg-muted p-4 rounded-lg text-xs overflow-x-auto whitespace-pre-wrap font-mono">
                  {selectedRun.deployLogs}
                </pre>
              </div>
            )}
            {!selectedRun?.buildLogs && !selectedRun?.deployLogs && (
              <p className="text-muted-foreground text-center py-8">
                No logs available for this deployment
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
