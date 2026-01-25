/**
 * Dashboard Page
 * Displays organization overview with projects, runs, stories, and activity
 */

import { useState, useEffect, useCallback } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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
  FolderKanban,
  Play,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  Plus,
  ArrowRight,
  Rocket,
  Users,
  Activity,
} from 'lucide-react'
import { SystemHealthWidget, SystemHealthAlert } from '@/components/SystemHealthWidget'

// Types for API responses
interface Project {
  id: string
  name: string
  slug: string
  description: string | null
  status: string
  createdAt: string
  updatedAt: string
}

interface ProjectsResponse {
  projects: Project[]
  pagination: {
    total: number
    limit: number
    offset: number
    hasMore: boolean
  }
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
  createdAt: string
  errorMessage: string | null
}

interface Story {
  id: string
  storyId: string
  title: string
  status: 'open' | 'in_progress' | 'done' | 'blocked'
  createdAt: string
  completedAt: string | null
}

interface StoriesResponse {
  stories: Story[]
  total: number
}

interface ActivityItem {
  id: string
  type: 'run_started' | 'run_completed' | 'run_failed' | 'story_completed' | 'project_created'
  projectId: string
  projectName: string
  description: string
  timestamp: string
  status?: string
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

// Skeleton components
function StatCardSkeleton() {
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

function RecentRunsSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3, 4, 5].map((i) => (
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

function ActivityFeedSkeleton() {
  return (
    <div className="space-y-4">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="flex gap-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="flex-1 space-y-1">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
      ))}
    </div>
  )
}

// Empty state component for new organizations
function EmptyOrgPrompt() {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-[400px] items-center justify-center">
      <Card className="max-w-md border-dashed">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-primary/10 p-4">
            <Rocket className="h-12 w-12 text-primary" />
          </div>
          <h2 className="mt-6 text-2xl font-bold">Welcome to Otto Agent</h2>
          <p className="mt-2 text-muted-foreground">
            Get started by creating your first project to begin automating your development workflow.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => navigate('/projects/new')}>
              <Plus className="mr-2 h-4 w-4" />
              Create Project
            </Button>
            <Button variant="outline" onClick={() => navigate('/docs')}>
              View Documentation
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

export function DashboardPage() {
  const { orgId, orgName, hasOrg } = useOrgContext()
  const navigate = useNavigate()

  // State
  const [projects, setProjects] = useState<Project[]>([])
  const [projectsTotal, setProjectsTotal] = useState(0)
  const [recentRuns, setRecentRuns] = useState<Run[]>([])
  const [storyStats, setStoryStats] = useState({ open: 0, inProgress: 0, done: 0, blocked: 0 })
  const [activityFeed, setActivityFeed] = useState<ActivityItem[]>([])

  const [isLoadingProjects, setIsLoadingProjects] = useState(true)
  const [isLoadingRuns, setIsLoadingRuns] = useState(true)
  const [isLoadingStories, setIsLoadingStories] = useState(true)
  const [isLoadingActivity, setIsLoadingActivity] = useState(true)

  const [error, setError] = useState<string | null>(null)

  // Fetch dashboard data
  const fetchDashboardData = useCallback(async () => {
    if (!orgId) return

    setError(null)

    // Fetch projects
    setIsLoadingProjects(true)
    try {
      const projectsData = await api.get<ProjectsResponse>('/api/projects?limit=100')
      setProjects(projectsData.projects)
      setProjectsTotal(projectsData.pagination.total)
    } catch (err) {
      console.error('Failed to fetch projects:', err)
      setError('Failed to load projects')
    } finally {
      setIsLoadingProjects(false)
    }

    // Fetch runs from all projects (we'll aggregate from available projects)
    setIsLoadingRuns(true)
    try {
      const projectsData = await api.get<ProjectsResponse>('/api/projects?limit=10')
      const allRuns: Run[] = []

      // Fetch recent runs from first few projects
      for (const project of projectsData.projects.slice(0, 5)) {
        try {
          const runsData = await api.get<{ runs: Run[] }>(
            `/api/projects/${project.id}/runs?limit=5`
          )
          allRuns.push(...runsData.runs.map(run => ({
            ...run,
            projectId: project.id,
          })))
        } catch {
          // Skip projects where we can't fetch runs
        }
      }

      // Sort by creation date and take most recent
      allRuns.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      setRecentRuns(allRuns.slice(0, 5))
    } catch (err) {
      console.error('Failed to fetch runs:', err)
    } finally {
      setIsLoadingRuns(false)
    }

    // Fetch story stats by aggregating from all projects
    setIsLoadingStories(true)
    try {
      const projectsData = await api.get<ProjectsResponse>('/api/projects?limit=100')
      const stats = { open: 0, inProgress: 0, done: 0, blocked: 0 }

      for (const project of projectsData.projects) {
        try {
          const storiesData = await api.get<StoriesResponse>(
            `/api/projects/${project.id}/stories`
          )
          for (const story of storiesData.stories) {
            if (story.status === 'open') stats.open++
            else if (story.status === 'in_progress') stats.inProgress++
            else if (story.status === 'done') stats.done++
            else if (story.status === 'blocked') stats.blocked++
          }
        } catch {
          // Skip projects where we can't fetch stories
        }
      }

      setStoryStats(stats)
    } catch (err) {
      console.error('Failed to fetch story stats:', err)
    } finally {
      setIsLoadingStories(false)
    }

    // Build activity feed from runs and projects
    setIsLoadingActivity(true)
    try {
      const projectsData = await api.get<ProjectsResponse>('/api/projects?limit=10')
      const activities: ActivityItem[] = []

      // Add project creation activities
      for (const project of projectsData.projects.slice(0, 3)) {
        activities.push({
          id: `project-${project.id}`,
          type: 'project_created',
          projectId: project.id,
          projectName: project.name,
          description: `Project "${project.name}" was created`,
          timestamp: project.createdAt,
        })
      }

      // Add run activities
      for (const project of projectsData.projects.slice(0, 5)) {
        try {
          const runsData = await api.get<{ runs: Run[] }>(
            `/api/projects/${project.id}/runs?limit=3`
          )
          for (const run of runsData.runs) {
            let type: ActivityItem['type'] = 'run_started'
            let description = `Run started in "${project.name}"`

            if (run.status === 'success') {
              type = 'run_completed'
              description = `Run completed successfully in "${project.name}"`
            } else if (run.status === 'failed') {
              type = 'run_failed'
              description = `Run failed in "${project.name}"`
            } else if (run.status === 'running') {
              description = `Run in progress in "${project.name}"`
            }

            activities.push({
              id: `run-${run.id}`,
              type,
              projectId: project.id,
              projectName: project.name,
              description,
              timestamp: run.startedAt ?? run.createdAt,
              status: run.status,
            })
          }
        } catch {
          // Skip
        }
      }

      // Sort by timestamp and take most recent
      activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      setActivityFeed(activities.slice(0, 10))
    } catch (err) {
      console.error('Failed to build activity feed:', err)
    } finally {
      setIsLoadingActivity(false)
    }
  }, [orgId])

  useEffect(() => {
    fetchDashboardData()
  }, [fetchDashboardData])

  // Get project name for a run
  const getProjectName = (projectId: string) => {
    const project = projects.find(p => p.id === projectId)
    return project?.name ?? 'Unknown Project'
  }

  // Show org selection prompt if no org
  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Users className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization from the menu to view your dashboard.
          </p>
        </div>
      </div>
    )
  }

  // Show empty state for new orgs
  const isEmptyOrg = !isLoadingProjects && projectsTotal === 0
  if (isEmptyOrg) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Dashboard</h1>
          <p className="mt-2 text-muted-foreground">
            Welcome to {orgName || 'Otto Agent'}
          </p>
        </div>
        <EmptyOrgPrompt />
      </div>
    )
  }

  // Calculate totals for stats
  const totalStories = storyStats.open + storyStats.inProgress + storyStats.done + storyStats.blocked
  const activeRuns = recentRuns.filter(r => r.status === 'running' || r.status === 'pending').length

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Dashboard</h1>
          <p className="mt-2 text-muted-foreground">
            Welcome to {orgName || 'Otto Agent'}
          </p>
        </div>

        {/* Quick Actions */}
        <div className="flex gap-2">
          <Button onClick={() => navigate('/projects/new')}>
            <Plus className="mr-2 h-4 w-4" />
            New Project
          </Button>
          <Button variant="outline" onClick={() => navigate('/projects')}>
            View Runs
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* System Health Alert - shows when stuck runs detected */}
      <SystemHealthAlert />

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        {isLoadingProjects ? (
          <StatCardSkeleton />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <FolderKanban className="h-4 w-4" />
                Total Projects
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{projectsTotal}</p>
              <p className="text-xs text-muted-foreground">
                {projects.filter(p => p.status === 'active').length} active
              </p>
            </CardContent>
          </Card>
        )}

        {isLoadingRuns ? (
          <StatCardSkeleton />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <Play className="h-4 w-4" />
                Active Runs
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{activeRuns}</p>
              <p className="text-xs text-muted-foreground">
                {recentRuns.filter(r => r.status === 'success').length} completed today
              </p>
            </CardContent>
          </Card>
        )}

        {isLoadingStories ? (
          <StatCardSkeleton />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <CheckCircle2 className="h-4 w-4" />
                Stories Done
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{storyStats.done}</p>
              <p className="text-xs text-muted-foreground">
                of {totalStories} total stories
              </p>
            </CardContent>
          </Card>
        )}

        {isLoadingStories ? (
          <StatCardSkeleton />
        ) : (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1">
                <AlertCircle className="h-4 w-4" />
                Blocked
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-bold">{storyStats.blocked}</p>
              <p className="text-xs text-muted-foreground">
                {storyStats.open} open, {storyStats.inProgress} in progress
              </p>
            </CardContent>
          </Card>
        )}

        {/* System Health Widget */}
        <SystemHealthWidget />
      </div>

      {/* Story Completion Bar */}
      {!isLoadingStories && totalStories > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Story Progress</CardTitle>
            <CardDescription>
              Overall story completion across all projects
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex h-3 overflow-hidden rounded-full bg-muted">
                {storyStats.done > 0 && (
                  <div
                    className="bg-green-500 transition-all"
                    style={{ width: `${(storyStats.done / totalStories) * 100}%` }}
                  />
                )}
                {storyStats.inProgress > 0 && (
                  <div
                    className="bg-blue-500 transition-all"
                    style={{ width: `${(storyStats.inProgress / totalStories) * 100}%` }}
                  />
                )}
                {storyStats.open > 0 && (
                  <div
                    className="bg-yellow-500 transition-all"
                    style={{ width: `${(storyStats.open / totalStories) * 100}%` }}
                  />
                )}
                {storyStats.blocked > 0 && (
                  <div
                    className="bg-red-500 transition-all"
                    style={{ width: `${(storyStats.blocked / totalStories) * 100}%` }}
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

      {/* Two Column Layout: Recent Runs & Activity Feed */}
      <div className="grid gap-8 lg:grid-cols-2">
        {/* Recent Runs */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base">Recent Runs</CardTitle>
                <CardDescription>Latest agent runs across projects</CardDescription>
              </div>
              <Button variant="ghost" size="sm" asChild>
                <Link to="/projects">View all</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {isLoadingRuns ? (
              <RecentRunsSkeleton />
            ) : recentRuns.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-center">
                <Play className="h-8 w-8 text-muted-foreground" />
                <p className="mt-2 text-sm text-muted-foreground">No runs yet</p>
                <p className="text-xs text-muted-foreground">Start a run to see it here</p>
              </div>
            ) : (
              <div className="space-y-3">
                {recentRuns.map((run) => (
                  <div
                    key={run.id}
                    className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50"
                  >
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
                      {getRunStatusIcon(run.status)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">
                        {getProjectName(run.projectId)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {run.storyId ?? 'No story'} &middot; {formatRelativeTime(run.createdAt)}
                      </p>
                    </div>
                    <Badge variant={getRunStatusBadgeVariant(run.status)}>
                      {run.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Activity Feed */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base">Recent Activity</CardTitle>
                <CardDescription>Latest updates across your organization</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {isLoadingActivity ? (
              <ActivityFeedSkeleton />
            ) : activityFeed.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-center">
                <Activity className="h-8 w-8 text-muted-foreground" />
                <p className="mt-2 text-sm text-muted-foreground">No activity yet</p>
                <p className="text-xs text-muted-foreground">Activity will appear here</p>
              </div>
            ) : (
              <div className="space-y-4">
                {activityFeed.map((item) => (
                  <div key={item.id} className="flex gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
                      {item.type === 'project_created' && (
                        <FolderKanban className="h-4 w-4 text-primary" />
                      )}
                      {item.type === 'run_started' && (
                        <Play className="h-4 w-4 text-blue-500" />
                      )}
                      {item.type === 'run_completed' && (
                        <CheckCircle2 className="h-4 w-4 text-green-500" />
                      )}
                      {item.type === 'run_failed' && (
                        <XCircle className="h-4 w-4 text-red-500" />
                      )}
                      {item.type === 'story_completed' && (
                        <CheckCircle2 className="h-4 w-4 text-green-500" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">{item.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatRelativeTime(item.timestamp)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
