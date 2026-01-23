/**
 * Project Page
 * Displays project details with tabs: Overview, PRD, Stories, Runs, Files, Settings
 */

import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { useOrgContext } from '@/hooks/useOrgContext'
import { api, ApiError } from '@/lib/api'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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
import { ProjectSettings } from '@/components/ProjectSettings'
import {
  LayoutDashboard,
  FileText,
  BookOpen,
  Play,
  FolderOpen,
  Settings,
  ArrowLeft,
  ExternalLink,
  Github,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  Users,
  Activity,
  Rocket,
} from 'lucide-react'

// Types
interface Project {
  id: string
  name: string
  slug: string
  description: string | null
  githubRepoUrl: string | null
  githubInstallationId: string | null
  defaultBranch: string | null
  defaultAgent: 'claude' | 'openai' | null
  status: 'active' | 'archived' | 'paused'
  createdAt: string
  updatedAt: string
}

interface Story {
  id: string
  storyId: string
  title: string
  description: string | null
  status: 'open' | 'in_progress' | 'done' | 'blocked'
  dependsOn: string[] | null
  acceptanceCriteria: string[] | null
  completedAt: string | null
  createdAt: string
}

interface StoriesResponse {
  stories: Story[]
  total: number
}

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
  createdAt: string
}

interface RunsResponse {
  runs: Run[]
  pagination: {
    total: number
    limit: number
    offset: number
    hasMore: boolean
  }
}

interface PRD {
  id: string
  version: number
  content: string
  createdAt: string
  updatedAt: string
}

interface PRDResponse {
  prd: PRD
  versions: { version: number; createdAt: string }[]
}

// Tab type for routing
type TabValue = 'overview' | 'prd' | 'stories' | 'runs' | 'files' | 'settings'

const VALID_TABS: TabValue[] = ['overview', 'prd', 'stories', 'runs', 'files', 'settings']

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
  return `${mins}m ${remainingSecs}s`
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

function getRunStatusBadgeVariant(status: Run['status']): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' {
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

function getStoryStatusBadgeVariant(status: Story['status']): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' {
  switch (status) {
    case 'done':
      return 'success'
    case 'in_progress':
      return 'default'
    case 'open':
      return 'warning'
    case 'blocked':
      return 'destructive'
    default:
      return 'outline'
  }
}

// Skeleton components
function OverviewSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <CardHeader className="pb-2">
              <Skeleton className="h-4 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-8 w-16" />
              <Skeleton className="mt-2 h-3 w-32" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-32" />
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-8 w-8 rounded-full" />
                <div className="flex-1 space-y-1">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-5 w-16" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function StoriesSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3, 4, 5].map((i) => (
        <Card key={i}>
          <CardContent className="p-4">
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-4 w-64" />
              </div>
              <Skeleton className="h-5 w-20" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function RunsSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border p-4">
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

// 404 component
function NotFoundState({ projectId }: { projectId: string }) {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-[400px] items-center justify-center">
      <Card className="max-w-md">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-destructive/10 p-4">
            <AlertCircle className="h-12 w-12 text-destructive" />
          </div>
          <h2 className="mt-6 text-2xl font-bold">Project Not Found</h2>
          <p className="mt-2 text-muted-foreground">
            The project with ID "{projectId}" could not be found or you don't have access to it.
          </p>
          <div className="mt-6 flex gap-3">
            <Button onClick={() => navigate('/projects')}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Projects
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Overview Tab Component
function OverviewTab({
  project,
  stories,
  runs,
  activeRun,
  isLoadingStories,
  isLoadingRuns,
}: {
  project: Project
  stories: Story[]
  runs: Run[]
  activeRun: Run | null
  isLoadingStories: boolean
  isLoadingRuns: boolean
}) {
  // Calculate story stats
  const storyStats = {
    open: stories.filter((s) => s.status === 'open').length,
    inProgress: stories.filter((s) => s.status === 'in_progress').length,
    done: stories.filter((s) => s.status === 'done').length,
    blocked: stories.filter((s) => s.status === 'blocked').length,
    total: stories.length,
  }

  // Calculate run stats
  const runStats = {
    total: runs.length,
    success: runs.filter((r) => r.status === 'success').length,
    failed: runs.filter((r) => r.status === 'failed').length,
    active: runs.filter((r) => r.status === 'running' || r.status === 'pending').length,
  }

  // Get current story being worked on
  const currentStory = activeRun?.storyId
    ? stories.find((s) => s.storyId === activeRun.storyId || s.id === activeRun.storyId)
    : null

  // Build activity feed from runs
  const recentActivity = runs.slice(0, 5).map((run) => ({
    id: run.id,
    type: run.status === 'success' ? 'run_completed' : run.status === 'failed' ? 'run_failed' : 'run_started',
    description:
      run.status === 'success'
        ? `Run completed successfully`
        : run.status === 'failed'
          ? `Run failed: ${run.errorMessage || 'Unknown error'}`
          : run.status === 'running'
            ? 'Run in progress'
            : 'Run pending',
    storyId: run.storyId,
    timestamp: run.completedAt || run.startedAt || run.createdAt,
    status: run.status,
  }))

  return (
    <div className="space-y-6">
      {/* Active Run Banner */}
      {activeRun && (
        <Card className="border-primary bg-primary/5">
          <CardContent className="flex items-center justify-between p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <Play className="h-5 w-5 text-primary animate-pulse" />
              </div>
              <div>
                <p className="font-medium">Run in Progress</p>
                <p className="text-sm text-muted-foreground">
                  {currentStory
                    ? `Working on ${currentStory.storyId}: ${currentStory.title}`
                    : `Run ID: ${activeRun.id.slice(0, 8)}...`}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" asChild>
              <Link to={`/projects/${project.id}?tab=runs`}>View Logs</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {isLoadingStories ? (
          <>
            {[1, 2].map((i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-24" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-8 w-16" />
                </CardContent>
              </Card>
            ))}
          </>
        ) : (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <BookOpen className="h-4 w-4" />
                  Stories Complete
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">
                  {storyStats.done}/{storyStats.total}
                </p>
                <p className="text-xs text-muted-foreground">
                  {storyStats.inProgress} in progress, {storyStats.blocked} blocked
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Clock className="h-4 w-4" />
                  Open Stories
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{storyStats.open}</p>
                <p className="text-xs text-muted-foreground">Ready to work on</p>
              </CardContent>
            </Card>
          </>
        )}
        {isLoadingRuns ? (
          <>
            {[1, 2].map((i) => (
              <Card key={i}>
                <CardHeader className="pb-2">
                  <Skeleton className="h-4 w-24" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-8 w-16" />
                </CardContent>
              </Card>
            ))}
          </>
        ) : (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Play className="h-4 w-4" />
                  Total Runs
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{runStats.total}</p>
                <p className="text-xs text-muted-foreground">
                  {runStats.success} successful, {runStats.failed} failed
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Activity className="h-4 w-4" />
                  Active Runs
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{runStats.active}</p>
                <p className="text-xs text-muted-foreground">Currently running</p>
              </CardContent>
            </Card>
          </>
        )}
      </div>

      {/* Story Progress Bar */}
      {!isLoadingStories && storyStats.total > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Story Progress</CardTitle>
            <CardDescription>Overall completion status for this project</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex h-3 overflow-hidden rounded-full bg-muted">
                {storyStats.done > 0 && (
                  <div
                    className="bg-green-500 transition-all"
                    style={{ width: `${(storyStats.done / storyStats.total) * 100}%` }}
                  />
                )}
                {storyStats.inProgress > 0 && (
                  <div
                    className="bg-blue-500 transition-all"
                    style={{ width: `${(storyStats.inProgress / storyStats.total) * 100}%` }}
                  />
                )}
                {storyStats.open > 0 && (
                  <div
                    className="bg-yellow-500 transition-all"
                    style={{ width: `${(storyStats.open / storyStats.total) * 100}%` }}
                  />
                )}
                {storyStats.blocked > 0 && (
                  <div
                    className="bg-red-500 transition-all"
                    style={{ width: `${(storyStats.blocked / storyStats.total) * 100}%` }}
                  />
                )}
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-green-500" />
                  <span className="text-muted-foreground">Done ({storyStats.done})</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-blue-500" />
                  <span className="text-muted-foreground">In Progress ({storyStats.inProgress})</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-yellow-500" />
                  <span className="text-muted-foreground">Open ({storyStats.open})</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-red-500" />
                  <span className="text-muted-foreground">Blocked ({storyStats.blocked})</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Recent Activity */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base">Recent Activity</CardTitle>
              <CardDescription>Latest runs and updates</CardDescription>
            </div>
            {runs.length > 5 && (
              <Button variant="ghost" size="sm" asChild>
                <Link to={`/projects/${project.id}?tab=runs`}>View all</Link>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLoadingRuns ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-8 w-8 rounded-full" />
                  <div className="flex-1 space-y-1">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentActivity.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center">
              <Activity className="h-8 w-8 text-muted-foreground" />
              <p className="mt-2 text-sm text-muted-foreground">No activity yet</p>
              <p className="text-xs text-muted-foreground">Start a run to see activity here</p>
            </div>
          ) : (
            <div className="space-y-3">
              {recentActivity.map((activity) => (
                <div key={activity.id} className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
                    {getRunStatusIcon(activity.status as Run['status'])}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm truncate">{activity.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {activity.storyId && `${activity.storyId} · `}
                      {formatRelativeTime(activity.timestamp)}
                    </p>
                  </div>
                  <Badge variant={getRunStatusBadgeVariant(activity.status as Run['status'])}>
                    {activity.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// PRD Tab Component
function PRDTab({
  projectId,
}: {
  projectId: string
}) {
  const [prd, setPrd] = useState<PRD | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function fetchPRD() {
      setIsLoading(true)
      setError(null)
      try {
        const data = await api.get<PRDResponse>(`/api/projects/${projectId}/prd`)
        setPrd(data.prd)
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          // No PRD yet - that's OK
          setPrd(null)
        } else {
          console.error('Failed to fetch PRD:', err)
          setError('Failed to load PRD')
        }
      } finally {
        setIsLoading(false)
      }
    }
    fetchPRD()
  }, [projectId])

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-48" />
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <h3 className="mt-4 text-lg font-medium">Failed to Load PRD</h3>
          <p className="mt-2 text-muted-foreground">{error}</p>
        </CardContent>
      </Card>
    )
  }

  if (!prd) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-muted p-4">
            <FileText className="h-12 w-12 text-muted-foreground" />
          </div>
          <h3 className="mt-4 text-lg font-medium">No PRD Yet</h3>
          <p className="mt-2 text-muted-foreground">
            Upload a PRD to define the stories for this project.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Product Requirements Document</CardTitle>
            <CardDescription>
              Version {prd.version} · Updated {formatRelativeTime(prd.updatedAt)}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-4 text-sm">
          {prd.content}
        </pre>
      </CardContent>
    </Card>
  )
}

// Stories Tab Component
function StoriesTab({
  stories,
  isLoading,
}: {
  stories: Story[]
  isLoading: boolean
}) {
  const [statusFilter, setStatusFilter] = useState<Story['status'] | 'all'>('all')

  const filteredStories =
    statusFilter === 'all' ? stories : stories.filter((s) => s.status === statusFilter)

  if (isLoading) {
    return <StoriesSkeleton />
  }

  if (stories.length === 0) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-muted p-4">
            <BookOpen className="h-12 w-12 text-muted-foreground" />
          </div>
          <h3 className="mt-4 text-lg font-medium">No Stories Yet</h3>
          <p className="mt-2 text-muted-foreground">
            Upload a PRD to automatically generate stories for this project.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Filter buttons */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'open', 'in_progress', 'done', 'blocked'] as const).map((status) => (
          <Button
            key={status}
            variant={statusFilter === status ? 'default' : 'outline'}
            size="sm"
            onClick={() => setStatusFilter(status)}
          >
            {status === 'all'
              ? `All (${stories.length})`
              : status === 'in_progress'
                ? `In Progress (${stories.filter((s) => s.status === 'in_progress').length})`
                : `${status.charAt(0).toUpperCase() + status.slice(1)} (${stories.filter((s) => s.status === status).length})`}
          </Button>
        ))}
      </div>

      {/* Stories list */}
      <div className="space-y-3">
        {filteredStories.map((story) => (
          <Card key={story.id}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-muted-foreground">{story.storyId}</span>
                    <Badge variant={getStoryStatusBadgeVariant(story.status)}>{story.status}</Badge>
                  </div>
                  <h3 className="mt-1 font-medium">{story.title}</h3>
                  {story.description && (
                    <p className="mt-1 text-sm text-muted-foreground line-clamp-2">
                      {story.description}
                    </p>
                  )}
                  {story.dependsOn && story.dependsOn.length > 0 && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Depends on: {story.dependsOn.join(', ')}
                    </p>
                  )}
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  {story.completedAt
                    ? `Completed ${formatRelativeTime(story.completedAt)}`
                    : `Created ${formatRelativeTime(story.createdAt)}`}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}

// Runs Tab Component
function RunsTab({
  runs,
  stories,
  isLoading,
  onStartRun,
  isStartingRun,
}: {
  runs: Run[]
  stories: Story[]
  isLoading: boolean
  onStartRun: () => void
  isStartingRun: boolean
}) {
  const [statusFilter, setStatusFilter] = useState<Run['status'] | 'all'>('all')

  const filteredRuns =
    statusFilter === 'all' ? runs : runs.filter((r) => r.status === statusFilter)

  const getStoryTitle = (storyId: string | null) => {
    if (!storyId) return null
    const story = stories.find((s) => s.storyId === storyId || s.id === storyId)
    return story ? `${story.storyId}: ${story.title}` : storyId
  }

  if (isLoading) {
    return <RunsSkeleton />
  }

  return (
    <div className="space-y-4">
      {/* Header with start run button */}
      <div className="flex items-center justify-between">
        <div className="flex flex-wrap gap-2">
          {(['all', 'running', 'pending', 'success', 'failed', 'cancelled'] as const).map((status) => (
            <Button
              key={status}
              variant={statusFilter === status ? 'default' : 'outline'}
              size="sm"
              onClick={() => setStatusFilter(status)}
            >
              {status === 'all'
                ? `All (${runs.length})`
                : `${status.charAt(0).toUpperCase() + status.slice(1)} (${runs.filter((r) => r.status === status).length})`}
            </Button>
          ))}
        </div>
        <Button onClick={onStartRun} disabled={isStartingRun}>
          {isStartingRun ? (
            <>
              <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Starting...
            </>
          ) : (
            <>
              <Play className="mr-2 h-4 w-4" />
              Start Run
            </>
          )}
        </Button>
      </div>

      {/* Runs list */}
      {runs.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center py-12 text-center">
            <div className="rounded-full bg-muted p-4">
              <Rocket className="h-12 w-12 text-muted-foreground" />
            </div>
            <h3 className="mt-4 text-lg font-medium">No Runs Yet</h3>
            <p className="mt-2 text-muted-foreground">
              Start a run to have an AI agent work on your stories.
            </p>
            <Button className="mt-4" onClick={onStartRun} disabled={isStartingRun}>
              <Play className="mr-2 h-4 w-4" />
              Start First Run
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredRuns.map((run) => (
            <Card key={run.id} className="hover:shadow-sm transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                    {getRunStatusIcon(run.status)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant={getRunStatusBadgeVariant(run.status)}>{run.status}</Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {run.id.slice(0, 8)}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        {run.agent}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm truncate">
                      {getStoryTitle(run.storyId) || 'No story assigned'}
                    </p>
                    {run.errorMessage && (
                      <p className="mt-1 text-xs text-destructive truncate">{run.errorMessage}</p>
                    )}
                  </div>
                  <div className="text-right text-xs text-muted-foreground">
                    {run.durationMs && <p>{formatDuration(run.durationMs)}</p>}
                    <p>
                      {run.completedAt
                        ? formatRelativeTime(run.completedAt)
                        : run.startedAt
                          ? `Started ${formatRelativeTime(run.startedAt)}`
                          : formatRelativeTime(run.createdAt)}
                    </p>
                    {run.commitSha && (
                      <p className="font-mono text-xs text-green-600">{run.commitSha.slice(0, 7)}</p>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

// Files Tab Component (placeholder)
function FilesTab() {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center py-12 text-center">
        <div className="rounded-full bg-muted p-4">
          <FolderOpen className="h-12 w-12 text-muted-foreground" />
        </div>
        <h3 className="mt-4 text-lg font-medium">Project Files</h3>
        <p className="mt-2 text-muted-foreground">
          File browser coming soon. View and manage artifacts generated by runs.
        </p>
      </CardContent>
    </Card>
  )
}

// Main ProjectPage Component
export function ProjectPage() {
  const { id: projectId } = useParams<{ id: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { orgId, hasOrg } = useOrgContext()

  // Get active tab from URL params, default to 'overview'
  const tabParam = searchParams.get('tab')
  const activeTab: TabValue = VALID_TABS.includes(tabParam as TabValue)
    ? (tabParam as TabValue)
    : 'overview'

  // State
  const [project, setProject] = useState<Project | null>(null)
  const [isLoadingProject, setIsLoadingProject] = useState(true)
  const [projectError, setProjectError] = useState<'not_found' | 'error' | null>(null)

  const [stories, setStories] = useState<Story[]>([])
  const [isLoadingStories, setIsLoadingStories] = useState(true)

  const [runs, setRuns] = useState<Run[]>([])
  const [isLoadingRuns, setIsLoadingRuns] = useState(true)

  const [isStartingRun, setIsStartingRun] = useState(false)

  // Find active run
  const activeRun = runs.find((r) => r.status === 'running' || r.status === 'pending')

  // Handle tab change
  const handleTabChange = (value: string) => {
    setSearchParams({ tab: value })
  }

  // Fetch project data
  const fetchProject = useCallback(async () => {
    if (!projectId || !orgId) return

    setIsLoadingProject(true)
    setProjectError(null)

    try {
      const data = await api.get<{ project: Project }>(`/api/projects/${projectId}`)
      setProject(data.project)
    } catch (err) {
      console.error('Failed to fetch project:', err)
      if (err instanceof ApiError && err.status === 404) {
        setProjectError('not_found')
      } else {
        setProjectError('error')
      }
    } finally {
      setIsLoadingProject(false)
    }
  }, [projectId, orgId])

  // Fetch stories
  const fetchStories = useCallback(async () => {
    if (!projectId) return

    setIsLoadingStories(true)
    try {
      const data = await api.get<StoriesResponse>(`/api/projects/${projectId}/stories`)
      setStories(data.stories)
    } catch (err) {
      console.error('Failed to fetch stories:', err)
    } finally {
      setIsLoadingStories(false)
    }
  }, [projectId])

  // Fetch runs
  const fetchRuns = useCallback(async () => {
    if (!projectId) return

    setIsLoadingRuns(true)
    try {
      const data = await api.get<RunsResponse>(`/api/projects/${projectId}/runs?limit=50`)
      setRuns(data.runs)
    } catch (err) {
      console.error('Failed to fetch runs:', err)
    } finally {
      setIsLoadingRuns(false)
    }
  }, [projectId])

  // Start a new run
  const handleStartRun = async () => {
    if (!projectId) return

    setIsStartingRun(true)
    try {
      await api.post(`/api/projects/${projectId}/runs`)
      // Refresh runs after starting
      await fetchRuns()
      // Switch to runs tab
      setSearchParams({ tab: 'runs' })
    } catch (err) {
      console.error('Failed to start run:', err)
      // Could show a toast notification here
    } finally {
      setIsStartingRun(false)
    }
  }

  // Initial data fetch
  useEffect(() => {
    fetchProject()
  }, [fetchProject])

  useEffect(() => {
    if (project) {
      fetchStories()
      fetchRuns()
    }
  }, [project, fetchStories, fetchRuns])

  // Show org selection prompt if no org
  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Users className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization from the menu to view this project.
          </p>
        </div>
      </div>
    )
  }

  // Show loading state
  if (isLoadingProject) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 w-10" />
          <div className="space-y-1">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-64" />
          </div>
        </div>
        <OverviewSkeleton />
      </div>
    )
  }

  // Show 404 if project not found
  if (projectError === 'not_found' || !project) {
    return <NotFoundState projectId={projectId || 'unknown'} />
  }

  // Show error state
  if (projectError === 'error') {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <h2 className="mt-4 text-lg font-medium">Failed to Load Project</h2>
          <p className="mt-2 text-muted-foreground">
            Something went wrong while loading the project.
          </p>
          <Button variant="outline" onClick={fetchProject} className="mt-4">
            Try Again
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4">
          <Button variant="ghost" size="icon" onClick={() => navigate('/projects')}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-bold">{project.name}</h1>
              <Badge
                variant={
                  project.status === 'active'
                    ? 'success'
                    : project.status === 'paused'
                      ? 'warning'
                      : 'secondary'
                }
              >
                {project.status}
              </Badge>
            </div>
            {project.description && (
              <p className="mt-1 text-muted-foreground">{project.description}</p>
            )}
            {project.githubRepoUrl && (
              <a
                href={project.githubRepoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <Github className="h-4 w-4" />
                {project.githubRepoUrl.replace('https://github.com/', '')}
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        <div className="flex gap-2">
          <Button onClick={handleStartRun} disabled={isStartingRun}>
            {isStartingRun ? (
              <>
                <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Starting...
              </>
            ) : (
              <>
                <Play className="mr-2 h-4 w-4" />
                Start Run
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList>
          <TabsTrigger value="overview" className="gap-2">
            <LayoutDashboard className="h-4 w-4" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="prd" className="gap-2">
            <FileText className="h-4 w-4" />
            PRD
          </TabsTrigger>
          <TabsTrigger value="stories" className="gap-2">
            <BookOpen className="h-4 w-4" />
            Stories
          </TabsTrigger>
          <TabsTrigger value="runs" className="gap-2">
            <Play className="h-4 w-4" />
            Runs
            {activeRun && (
              <span className="ml-1 h-2 w-2 rounded-full bg-blue-500 animate-pulse" />
            )}
          </TabsTrigger>
          <TabsTrigger value="files" className="gap-2">
            <FolderOpen className="h-4 w-4" />
            Files
          </TabsTrigger>
          <TabsTrigger value="settings" className="gap-2">
            <Settings className="h-4 w-4" />
            Settings
          </TabsTrigger>
        </TabsList>

        <div className="mt-6">
          <TabsContent value="overview">
            <OverviewTab
              project={project}
              stories={stories}
              runs={runs}
              activeRun={activeRun ?? null}
              isLoadingStories={isLoadingStories}
              isLoadingRuns={isLoadingRuns}
            />
          </TabsContent>

          <TabsContent value="prd">
            <PRDTab projectId={project.id} />
          </TabsContent>

          <TabsContent value="stories">
            <StoriesTab stories={stories} isLoading={isLoadingStories} />
          </TabsContent>

          <TabsContent value="runs">
            <RunsTab
              runs={runs}
              stories={stories}
              isLoading={isLoadingRuns}
              onStartRun={handleStartRun}
              isStartingRun={isStartingRun}
            />
          </TabsContent>

          <TabsContent value="files">
            <FilesTab />
          </TabsContent>

          <TabsContent value="settings">
            <ProjectSettings projectId={project.id} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  )
}
