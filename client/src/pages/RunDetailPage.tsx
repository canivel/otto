/**
 * Run Detail Page
 * Displays run metadata, status, and logs with real-time terminal for active runs
 */

import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useOrgContext } from '@/hooks/useOrgContext'
import { api, ApiError } from '@/lib/api'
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
import { Terminal } from '@/components/Terminal'
import {
  ArrowLeft,
  Play,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ExternalLink,
  Github,
  Terminal as TerminalIcon,
  Users,
  RefreshCw,
  Copy,
  Check,
} from 'lucide-react'

// Types
interface Run {
  id: string
  projectId: string
  storyId: string | null
  status: 'pending' | 'running' | 'success' | 'failed' | 'cancelled'
  agent: string
  startedAt: string | null
  completedAt: string | null
  durationMs: number | null
  tokensUsed: number | null
  cost: string | null
  commitSha: string | null
  errorMessage: string | null
  metadata?: Record<string, unknown>
  createdAt: string
}

interface Project {
  id: string
  name: string
  slug: string
  githubRepoUrl: string | null
}

interface Story {
  id: string
  storyId: string
  title: string
  status: string
}

interface LogEntry {
  id: string
  timestamp: string
  type: 'stdout' | 'stderr' | 'system'
  content: string
}

interface LogsResponse {
  logs: LogEntry[]
  pagination: {
    total: number
    limit: number
    offset: number
    hasMore: boolean
  }
}

// Helper functions
function formatDateTime(dateString: string): string {
  const date = new Date(dateString)
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const secs = Math.floor(ms / 1000)
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  const remainingSecs = secs % 60
  if (mins < 60) return `${mins}m ${remainingSecs}s`
  const hours = Math.floor(mins / 60)
  const remainingMins = mins % 60
  return `${hours}h ${remainingMins}m`
}

function getRunStatusIcon(status: Run['status'], className = 'h-5 w-5') {
  switch (status) {
    case 'pending':
      return <Clock className={`${className} text-yellow-500`} />
    case 'running':
      return <Play className={`${className} text-blue-500 animate-pulse`} />
    case 'success':
      return <CheckCircle2 className={`${className} text-green-500`} />
    case 'failed':
      return <XCircle className={`${className} text-red-500`} />
    case 'cancelled':
      return <AlertCircle className={`${className} text-gray-500`} />
    default:
      return <Clock className={`${className} text-muted-foreground`} />
  }
}

function getRunStatusBadgeVariant(
  status: Run['status']
): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' {
  switch (status) {
    case 'success':
      return 'success'
    case 'failed':
      return 'destructive'
    case 'running':
      return 'default'
    case 'pending':
      return 'warning'
    case 'cancelled':
      return 'secondary'
    default:
      return 'outline'
  }
}

function getLogTypeColor(type: LogEntry['type']): string {
  switch (type) {
    case 'stdout':
      return 'text-foreground'
    case 'stderr':
      return 'text-red-500'
    case 'system':
      return 'text-blue-500'
    default:
      return 'text-muted-foreground'
  }
}

// Loading skeleton
function RunDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Skeleton className="h-10 w-10" />
        <div className="space-y-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-20" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-6 w-32" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-24" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    </div>
  )
}

// Not found state
function NotFoundState({ projectId }: { projectId: string }) {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-[400px] items-center justify-center">
      <Card className="max-w-md">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-destructive/10 p-4">
            <AlertCircle className="h-12 w-12 text-destructive" />
          </div>
          <h2 className="mt-6 text-2xl font-bold">Run Not Found</h2>
          <p className="mt-2 text-muted-foreground">
            This run could not be found or you don't have access to it.
          </p>
          <div className="mt-6 flex gap-3">
            <Button onClick={() => navigate(`/projects/${projectId}?tab=runs`)}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Runs
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Log viewer component
function LogViewer({
  logs,
  isLoading,
  onRefresh,
  hasMore,
  onLoadMore,
}: {
  logs: LogEntry[]
  isLoading: boolean
  onRefresh: () => void
  hasMore: boolean
  onLoadMore: () => void
}) {
  const [copied, setCopied] = useState(false)

  const handleCopyLogs = async () => {
    const logText = logs.map((l) => `[${l.timestamp}] [${l.type}] ${l.content}`).join('\n')
    await navigator.clipboard.writeText(logText)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <TerminalIcon className="h-5 w-5" />
            <CardTitle className="text-base">Logs</CardTitle>
            <CardDescription className="ml-2">
              {logs.length} entries
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={handleCopyLogs} disabled={logs.length === 0}>
              {copied ? (
                <>
                  <Check className="mr-2 h-4 w-4" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="mr-2 h-4 w-4" />
                  Copy
                </>
              )}
            </Button>
            <Button variant="outline" size="sm" onClick={onRefresh} disabled={isLoading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {logs.length === 0 ? (
          <div className="flex flex-col items-center py-8 text-center">
            <TerminalIcon className="h-8 w-8 text-muted-foreground" />
            <p className="mt-2 text-sm text-muted-foreground">
              {isLoading ? 'Loading logs...' : 'No logs available yet'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="max-h-[500px] overflow-auto rounded-lg bg-muted/50 p-4 font-mono text-sm">
              {logs.map((log) => (
                <div key={log.id} className={`${getLogTypeColor(log.type)} whitespace-pre-wrap break-all`}>
                  <span className="text-muted-foreground text-xs">
                    [{new Date(log.timestamp).toLocaleTimeString()}]
                  </span>{' '}
                  <span className="text-xs font-medium uppercase">[{log.type}]</span>{' '}
                  {log.content}
                </div>
              ))}
            </div>
            {hasMore && (
              <Button variant="outline" size="sm" onClick={onLoadMore} className="w-full">
                Load More
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// Main component
export function RunDetailPage() {
  const { id: projectId, runId } = useParams<{ id: string; runId: string }>()
  const navigate = useNavigate()
  const { hasOrg } = useOrgContext()

  // State
  const [run, setRun] = useState<Run | null>(null)
  const [project, setProject] = useState<Project | null>(null)
  const [story, setStory] = useState<Story | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<'not_found' | 'error' | null>(null)

  const [logs, setLogs] = useState<LogEntry[]>([])
  const [logsLoading, setLogsLoading] = useState(false)
  const [logsPagination, setLogsPagination] = useState<LogsResponse['pagination'] | null>(null)

  // Fetch run details
  const fetchRunDetails = useCallback(async () => {
    if (!projectId || !runId) return

    setIsLoading(true)
    setError(null)

    try {
      // Fetch run, project, and stories in parallel
      const [runData, projectData, storiesData] = await Promise.all([
        api.get<{ run: Run }>(`/api/projects/${projectId}/runs/${runId}`),
        api.get<{ project: Project }>(`/api/projects/${projectId}`),
        api.get<{ stories: Story[] }>(`/api/projects/${projectId}/stories`),
      ])

      setRun(runData.run)
      setProject(projectData.project)

      // Find the story for this run
      if (runData.run.storyId) {
        const runStory = storiesData.stories.find(
          (s) => s.storyId === runData.run.storyId || s.id === runData.run.storyId
        )
        setStory(runStory || null)
      }
    } catch (err) {
      console.error('Failed to fetch run details:', err)
      if (err instanceof ApiError && err.status === 404) {
        setError('not_found')
      } else {
        setError('error')
      }
    } finally {
      setIsLoading(false)
    }
  }, [projectId, runId])

  // Fetch logs
  const fetchLogs = useCallback(
    async (offset = 0) => {
      if (!projectId || !runId) return

      setLogsLoading(true)
      try {
        const data = await api.get<LogsResponse>(
          `/api/projects/${projectId}/runs/${runId}/logs?limit=100&offset=${offset}&order=asc`
        )

        if (offset === 0) {
          setLogs(data.logs)
        } else {
          setLogs((prev) => [...prev, ...data.logs])
        }
        setLogsPagination(data.pagination)
      } catch (err) {
        console.error('Failed to fetch logs:', err)
      } finally {
        setLogsLoading(false)
      }
    },
    [projectId, runId]
  )

  const handleRefreshLogs = () => {
    fetchLogs(0)
  }

  const handleLoadMoreLogs = () => {
    if (logsPagination) {
      fetchLogs(logsPagination.offset + logsPagination.limit)
    }
  }

  // Initial fetch
  useEffect(() => {
    fetchRunDetails()
  }, [fetchRunDetails])

  useEffect(() => {
    if (run) {
      fetchLogs(0)
    }
  }, [run, fetchLogs])

  // Show org selection prompt if no org
  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Users className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization to view this run.
          </p>
        </div>
      </div>
    )
  }

  if (isLoading) {
    return <RunDetailSkeleton />
  }

  if (error === 'not_found' || !run || !project) {
    return <NotFoundState projectId={projectId || ''} />
  }

  if (error === 'error') {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <h2 className="mt-4 text-lg font-medium">Failed to Load Run</h2>
          <p className="mt-2 text-muted-foreground">Something went wrong.</p>
          <Button variant="outline" onClick={fetchRunDetails} className="mt-4">
            Try Again
          </Button>
        </CardContent>
      </Card>
    )
  }

  const commitUrl =
    project.githubRepoUrl && run.commitSha
      ? `${project.githubRepoUrl}/commit/${run.commitSha}`
      : null

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate(`/projects/${projectId}?tab=runs`)}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              {getRunStatusIcon(run.status, 'h-6 w-6')}
              <h1 className="text-2xl font-bold">Run {run.id.slice(0, 8)}</h1>
              <Badge variant={getRunStatusBadgeVariant(run.status)} className="text-sm">
                {run.status}
              </Badge>
            </div>
            <p className="mt-1 text-muted-foreground">
              <Link
                to={`/projects/${projectId}`}
                className="hover:underline"
              >
                {project.name}
              </Link>
              {story && (
                <>
                  {' / '}
                  <span>
                    {story.storyId}: {story.title}
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        {commitUrl && (
          <a
            href={commitUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm hover:bg-muted"
          >
            <Github className="h-4 w-4" />
            View Commit
            <span className="font-mono text-xs">{run.commitSha?.slice(0, 7)}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>

      {/* Error message if failed */}
      {run.status === 'failed' && run.errorMessage && (
        <Card className="border-destructive bg-destructive/5">
          <CardContent className="py-4">
            <div className="flex items-start gap-3">
              <XCircle className="h-5 w-5 text-destructive mt-0.5" />
              <div>
                <p className="font-medium text-destructive">Run Failed</p>
                <p className="mt-1 text-sm text-muted-foreground">{run.errorMessage}</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Metadata cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Agent</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-medium capitalize">{run.agent}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Duration</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-medium">
              {run.durationMs ? formatDuration(run.durationMs) : '-'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tokens Used</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-medium">
              {run.tokensUsed ? run.tokensUsed.toLocaleString() : '-'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Cost</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-medium">
              {run.cost ? `$${parseFloat(run.cost).toFixed(4)}` : '-'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Timeline */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Created</span>
              <span>{formatDateTime(run.createdAt)}</span>
            </div>
            {run.startedAt && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Started</span>
                <span>{formatDateTime(run.startedAt)}</span>
              </div>
            )}
            {run.completedAt && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Completed</span>
                <span>{formatDateTime(run.completedAt)}</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Logs - Use Terminal for active runs, LogViewer for completed runs */}
      {run.status === 'running' || run.status === 'pending' ? (
        <Card className="overflow-hidden">
          <Terminal
            runId={run.id}
            isRunning={run.status === 'running'}
            className="h-[500px]"
          />
        </Card>
      ) : (
        <LogViewer
          logs={logs}
          isLoading={logsLoading}
          onRefresh={handleRefreshLogs}
          hasMore={logsPagination?.hasMore ?? false}
          onLoadMore={handleLoadMoreLogs}
        />
      )}
    </div>
  )
}
