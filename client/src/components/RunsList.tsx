/**
 * RunsList Component
 * Displays runs as a timeline with status badges, filtering, and navigation
 */

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Play,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ExternalLink,
  Rocket,
  Github,
  FileText,
  BookOpen,
  StopCircle,
} from 'lucide-react'
import { api } from '@/lib/api'

// Types
export interface Run {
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
  createdAt: string
}

export interface Story {
  id: string
  storyId: string
  title: string
  status: string
}

type StatusFilter = Run['status'] | 'all'

interface RunsListProps {
  runs: Run[]
  stories: Story[]
  projectId: string
  githubRepoUrl?: string | null
  isLoading?: boolean
  onStartRun?: () => void
  isStartingRun?: boolean
  showStartButton?: boolean
  hasPrd?: boolean | null
  isCheckingPrd?: boolean
  onRunCancelled?: (runId: string) => void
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

function getRunStatusIcon(status: Run['status']) {
  switch (status) {
    case 'pending':
      return <Clock className="h-4 w-4 text-yellow-500" />
    case 'running':
      return <Play className="h-4 w-4 text-blue-500 animate-pulse" />
    case 'success':
      return <CheckCircle2 className="h-4 w-4 text-green-500" />
    case 'failed':
      return <XCircle className="h-4 w-4 text-red-500" />
    case 'cancelled':
      return <AlertCircle className="h-4 w-4 text-gray-500" />
    default:
      return <Clock className="h-4 w-4 text-muted-foreground" />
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

// Skeleton for loading state
function RunsListSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border p-4">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  )
}

// Empty state
function EmptyRunsState({
  onStartRun,
  isStartingRun,
  hasPrd,
  isCheckingPrd,
  stories,
}: {
  onStartRun?: () => void
  isStartingRun?: boolean
  hasPrd?: boolean | null
  isCheckingPrd?: boolean
  stories?: Story[]
}) {
  const openStories = stories?.filter((s) => s.status === 'open') || []

  // Determine message based on state
  let title = 'No Runs Yet'
  let message = 'Start a run to have an AI agent work on your stories. The agent will pick up the next available story and begin working.'

  if (hasPrd === false) {
    title = 'PRD Required'
    message = 'Create a Product Requirements Document (PRD) first. The PRD defines what you want to build, and stories will be generated from it.'
  } else if (stories && stories.length === 0) {
    title = 'Stories Required'
    message = 'Generate user stories from your PRD first. Stories define the tasks that the AI agent will work on.'
  } else if (stories && openStories.length === 0) {
    title = 'No Open Stories'
    message = 'All stories are either in progress or completed. Create new stories or mark existing ones as open to start a new run.'
  }

  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center py-12 text-center">
        <div className="rounded-full bg-muted p-4">
          <Rocket className="h-12 w-12 text-muted-foreground" />
        </div>
        <h3 className="mt-4 text-lg font-medium">{title}</h3>
        <p className="mt-2 max-w-sm text-muted-foreground">
          {message}
        </p>
        {onStartRun && (
          <Button className="mt-4" onClick={onStartRun} disabled={isStartingRun || isCheckingPrd}>
            {isStartingRun ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Starting...
              </>
            ) : isCheckingPrd ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Loading...
              </>
            ) : hasPrd === false ? (
              <>
                <FileText className="mr-2 h-4 w-4" />
                Create PRD
              </>
            ) : stories && stories.length === 0 ? (
              <>
                <BookOpen className="mr-2 h-4 w-4" />
                Create Stories
              </>
            ) : openStories.length === 0 ? (
              <>
                <AlertCircle className="mr-2 h-4 w-4" />
                No Open Stories
              </>
            ) : (
              <>
                <Play className="mr-2 h-4 w-4" />
                Start First Run
              </>
            )}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

// Timeline Item Component
function RunTimelineItem({
  run,
  storyTitle,
  projectId,
  githubRepoUrl,
  onCancel,
  isCancelling,
}: {
  run: Run
  storyTitle: string | null
  projectId: string
  githubRepoUrl?: string | null
  onCancel?: (runId: string) => void
  isCancelling?: boolean
}) {
  const commitUrl =
    githubRepoUrl && run.commitSha
      ? `${githubRepoUrl}/commit/${run.commitSha}`
      : null

  return (
    <Link
      to={`/projects/${projectId}/runs/${run.id}`}
      className="block"
    >
      <Card className="hover:shadow-md hover:border-primary/50 transition-all cursor-pointer">
        <CardContent className="p-4">
          <div className="flex items-start gap-4">
            {/* Timeline indicator */}
            <div className="relative flex flex-col items-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                {getRunStatusIcon(run.status)}
              </div>
              {/* Timeline line - hidden for now, could be used for continuous timeline */}
            </div>

            {/* Run info */}
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={getRunStatusBadgeVariant(run.status)}>
                  {run.status}
                </Badge>
                <span className="font-mono text-xs text-muted-foreground">
                  {run.id.slice(0, 8)}
                </span>
                <Badge variant="outline" className="text-xs">
                  {run.agent}
                </Badge>
              </div>

              <p className="mt-1 text-sm font-medium truncate">
                {storyTitle || 'No story assigned'}
              </p>

              {run.errorMessage && (
                <p className="mt-1 text-xs text-destructive truncate max-w-full overflow-hidden" title={run.errorMessage}>
                  {run.errorMessage.length > 80 ? `${run.errorMessage.slice(0, 80)}...` : run.errorMessage}
                </p>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                {run.durationMs && (
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatDuration(run.durationMs)}
                  </span>
                )}
                <span>
                  {run.completedAt
                    ? formatRelativeTime(run.completedAt)
                    : run.startedAt
                      ? `Started ${formatRelativeTime(run.startedAt)}`
                      : formatRelativeTime(run.createdAt)}
                </span>
                {run.tokensUsed && (
                  <span>{run.tokensUsed.toLocaleString()} tokens</span>
                )}
              </div>
            </div>

            {/* Right side - cancel button, commit link and external link indicator */}
            <div className="flex flex-col items-end gap-2 text-right">
              {/* Cancel button for pending/running runs */}
              {(run.status === 'pending' || run.status === 'running') && onCancel && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    onCancel(run.id)
                  }}
                  disabled={isCancelling}
                >
                  {isCancelling ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : (
                    <>
                      <StopCircle className="h-4 w-4 mr-1" />
                      Cancel
                    </>
                  )}
                </Button>
              )}
              {commitUrl && (
                <span
                  role="link"
                  tabIndex={0}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    window.open(commitUrl, '_blank', 'noopener,noreferrer')
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      window.open(commitUrl, '_blank', 'noopener,noreferrer')
                    }
                  }}
                  className="flex items-center gap-1 text-xs text-green-600 hover:text-green-700 font-mono hover:underline cursor-pointer"
                >
                  <Github className="h-3 w-3" />
                  {run.commitSha?.slice(0, 7)}
                  <ExternalLink className="h-3 w-3" />
                </span>
              )}
              <ExternalLink className="h-4 w-4 text-muted-foreground" />
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  )
}

// Main RunsList Component
export function RunsList({
  runs,
  stories,
  projectId,
  githubRepoUrl,
  isLoading = false,
  onStartRun,
  isStartingRun = false,
  showStartButton = true,
  hasPrd,
  isCheckingPrd = false,
  onRunCancelled,
}: RunsListProps) {
  const openStories = stories.filter((s) => s.status === 'open')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [cancellingRunId, setCancellingRunId] = useState<string | null>(null)

  // Handle cancel run
  const handleCancelRun = async (runId: string) => {
    setCancellingRunId(runId)
    try {
      await api.post(`/api/projects/${projectId}/runs/${runId}/cancel`)
      onRunCancelled?.(runId)
    } catch (err) {
      console.error('Failed to cancel run:', err)
    } finally {
      setCancellingRunId(null)
    }
  }

  // Filter runs by status
  const filteredRuns =
    statusFilter === 'all' ? runs : runs.filter((r) => r.status === statusFilter)

  // Helper to get story title
  const getStoryTitle = (storyId: string | null): string | null => {
    if (!storyId) return null
    const story = stories.find((s) => s.storyId === storyId || s.id === storyId)
    return story ? `${story.storyId}: ${story.title}` : storyId
  }

  // Count runs by status
  const statusCounts = {
    all: runs.length,
    running: runs.filter((r) => r.status === 'running').length,
    pending: runs.filter((r) => r.status === 'pending').length,
    success: runs.filter((r) => r.status === 'success').length,
    failed: runs.filter((r) => r.status === 'failed').length,
    cancelled: runs.filter((r) => r.status === 'cancelled').length,
  }

  if (isLoading) {
    return <RunsListSkeleton />
  }

  return (
    <div className="space-y-4">
      {/* Header with filters and start button */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {(
            ['all', 'running', 'pending', 'success', 'failed', 'cancelled'] as const
          ).map((status) => (
            <Button
              key={status}
              variant={statusFilter === status ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStatusFilter(status)}
            >
              {status === 'all'
                ? `All (${statusCounts.all})`
                : `${status.charAt(0).toUpperCase() + status.slice(1)} (${statusCounts[status]})`}
            </Button>
          ))}
        </div>

        {showStartButton && onStartRun && (
          <Button onClick={onStartRun} disabled={isStartingRun || isCheckingPrd}>
            {isStartingRun ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Starting...
              </>
            ) : isCheckingPrd ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Loading...
              </>
            ) : hasPrd === false ? (
              <>
                <FileText className="mr-2 h-4 w-4" />
                Create PRD
              </>
            ) : stories.length === 0 ? (
              <>
                <BookOpen className="mr-2 h-4 w-4" />
                Create Stories
              </>
            ) : openStories.length === 0 ? (
              <>
                <AlertCircle className="mr-2 h-4 w-4" />
                No Open Stories
              </>
            ) : (
              <>
                <Play className="mr-2 h-4 w-4" />
                Start Run
              </>
            )}
          </Button>
        )}
      </div>

      {/* Empty state */}
      {runs.length === 0 ? (
        <EmptyRunsState
          onStartRun={onStartRun}
          isStartingRun={isStartingRun}
          hasPrd={hasPrd}
          isCheckingPrd={isCheckingPrd}
          stories={stories}
        />
      ) : filteredRuns.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="py-8 text-center">
            <p className="text-muted-foreground">
              No runs match the selected filter
            </p>
            <Button
              variant="link"
              onClick={() => setStatusFilter('all')}
              className="mt-2"
            >
              Clear filter
            </Button>
          </CardContent>
        </Card>
      ) : (
        /* Runs timeline */
        <div className="space-y-3">
          {filteredRuns.map((run) => (
            <RunTimelineItem
              key={run.id}
              run={run}
              storyTitle={getStoryTitle(run.storyId)}
              onCancel={handleCancelRun}
              isCancelling={cancellingRunId === run.id}
              projectId={projectId}
              githubRepoUrl={githubRepoUrl}
            />
          ))}
        </div>
      )}
    </div>
  )
}
