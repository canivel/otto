/**
 * Projects Page
 * Displays list of projects with search, filter, sort, and pagination
 */

import { useState, useEffect, useCallback, useMemo } from 'react'
import { useNavigate, Link } from 'react-router-dom'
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
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  FolderKanban,
  Plus,
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Rocket,
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  Play,
} from 'lucide-react'

// Types
interface Project {
  id: string
  name: string
  slug: string
  description: string | null
  githubRepoUrl: string | null
  defaultBranch: string | null
  defaultAgent: string | null
  status: 'active' | 'archived' | 'paused'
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

interface Story {
  id: string
  storyId: string
  title: string
  status: 'open' | 'in_progress' | 'done' | 'blocked'
}

interface StoriesResponse {
  stories: Story[]
  total: number
}

interface StoryStats {
  open: number
  inProgress: number
  done: number
  blocked: number
  total: number
}

type SortOption = 'name-asc' | 'name-desc' | 'updated-desc' | 'updated-asc'

const ITEMS_PER_PAGE = 12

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

function getStatusBadgeVariant(status: Project['status']): 'default' | 'secondary' | 'success' | 'warning' {
  switch (status) {
    case 'active':
      return 'success'
    case 'paused':
      return 'warning'
    case 'archived':
      return 'secondary'
    default:
      return 'default'
  }
}

// Skeleton components
function ProjectCardSkeleton() {
  return (
    <Card className="h-full">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between">
          <div className="space-y-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-12" />
            </div>
            <Skeleton className="h-2 w-full rounded-full" />
            <div className="flex gap-4 text-xs">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
          <div className="flex items-center justify-between pt-2 border-t">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// Story progress component
function StoryProgress({ stats }: { stats: StoryStats }) {
  if (stats.total === 0) {
    return (
      <div className="text-xs text-muted-foreground">
        No stories yet
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div className="flex justify-between text-sm">
        <span className="text-muted-foreground">Stories</span>
        <span className="font-medium">{stats.done}/{stats.total}</span>
      </div>
      <div className="flex h-2 overflow-hidden rounded-full bg-muted">
        {stats.done > 0 && (
          <div
            className="bg-green-500 transition-all"
            style={{ width: `${(stats.done / stats.total) * 100}%` }}
          />
        )}
        {stats.inProgress > 0 && (
          <div
            className="bg-blue-500 transition-all"
            style={{ width: `${(stats.inProgress / stats.total) * 100}%` }}
          />
        )}
        {stats.open > 0 && (
          <div
            className="bg-yellow-500 transition-all"
            style={{ width: `${(stats.open / stats.total) * 100}%` }}
          />
        )}
        {stats.blocked > 0 && (
          <div
            className="bg-red-500 transition-all"
            style={{ width: `${(stats.blocked / stats.total) * 100}%` }}
          />
        )}
      </div>
      <div className="flex gap-4 text-xs text-muted-foreground">
        {stats.done > 0 && (
          <span className="flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3 text-green-500" />
            {stats.done} done
          </span>
        )}
        {stats.inProgress > 0 && (
          <span className="flex items-center gap-1">
            <Play className="h-3 w-3 text-blue-500" />
            {stats.inProgress} in progress
          </span>
        )}
        {stats.open > 0 && (
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3 text-yellow-500" />
            {stats.open} open
          </span>
        )}
        {stats.blocked > 0 && (
          <span className="flex items-center gap-1">
            <AlertCircle className="h-3 w-3 text-red-500" />
            {stats.blocked} blocked
          </span>
        )}
      </div>
    </div>
  )
}

// Empty state component
function EmptyProjectsState() {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-[400px] items-center justify-center">
      <Card className="max-w-md border-dashed">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-primary/10 p-4">
            <Rocket className="h-12 w-12 text-primary" />
          </div>
          <h2 className="mt-6 text-2xl font-bold">No Projects Yet</h2>
          <p className="mt-2 text-muted-foreground">
            Create your first project to start automating your development workflow with Otto Cloud.
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => navigate('/projects/new')}>
              <Plus className="mr-2 h-4 w-4" />
              Create Project
            </Button>
            <Button variant="outline" asChild>
              <a href="https://docs.otto.cloud" target="_blank" rel="noopener noreferrer">
                View Documentation
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// No search results component
function NoSearchResults({ searchQuery, onClear }: { searchQuery: string; onClear: () => void }) {
  return (
    <div className="flex min-h-[300px] items-center justify-center">
      <div className="text-center">
        <Search className="mx-auto h-12 w-12 text-muted-foreground" />
        <h3 className="mt-4 text-lg font-semibold">No projects found</h3>
        <p className="mt-2 text-muted-foreground">
          No projects match "{searchQuery}"
        </p>
        <Button variant="outline" className="mt-4" onClick={onClear}>
          Clear search
        </Button>
      </div>
    </div>
  )
}

// Pagination component
function Pagination({
  currentPage,
  totalPages,
  onPageChange,
}: {
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
}) {
  const pageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = []
    const showEllipsisStart = currentPage > 3
    const showEllipsisEnd = currentPage < totalPages - 2

    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i)
      }
    } else {
      pages.push(1)
      if (showEllipsisStart) {
        pages.push('ellipsis')
      }

      const start = Math.max(2, currentPage - 1)
      const end = Math.min(totalPages - 1, currentPage + 1)

      for (let i = start; i <= end; i++) {
        pages.push(i)
      }

      if (showEllipsisEnd) {
        pages.push('ellipsis')
      }
      pages.push(totalPages)
    }

    return pages
  }, [currentPage, totalPages])

  if (totalPages <= 1) return null

  return (
    <div className="flex items-center justify-center gap-1">
      <Button
        variant="outline"
        size="sm"
        onClick={() => onPageChange(currentPage - 1)}
        disabled={currentPage === 1}
      >
        <ChevronLeft className="h-4 w-4" />
        Previous
      </Button>

      <div className="flex items-center gap-1 mx-2">
        {pageNumbers.map((page, index) =>
          page === 'ellipsis' ? (
            <span key={`ellipsis-${index}`} className="px-2 text-muted-foreground">
              ...
            </span>
          ) : (
            <Button
              key={page}
              variant={currentPage === page ? 'default' : 'outline'}
              size="sm"
              className="min-w-[36px]"
              onClick={() => onPageChange(page)}
            >
              {page}
            </Button>
          )
        )}
      </div>

      <Button
        variant="outline"
        size="sm"
        onClick={() => onPageChange(currentPage + 1)}
        disabled={currentPage === totalPages}
      >
        Next
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  )
}

// Project card component
function ProjectCard({
  project,
  storyStats,
}: {
  project: Project
  storyStats: StoryStats | null
}) {
  return (
    <Card className="h-full flex flex-col hover:shadow-md transition-shadow">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-lg truncate">
              <Link
                to={`/projects/${project.id}`}
                className="hover:text-primary transition-colors"
              >
                {project.name}
              </Link>
            </CardTitle>
            {project.description && (
              <CardDescription className="line-clamp-2 mt-1">
                {project.description}
              </CardDescription>
            )}
          </div>
          <Badge variant={getStatusBadgeVariant(project.status)}>
            {project.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="flex-1 flex flex-col justify-between">
        <div className="space-y-4">
          {storyStats ? (
            <StoryProgress stats={storyStats} />
          ) : (
            <div className="space-y-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-4 mt-4 border-t">
          <span className="text-xs text-muted-foreground">
            Updated {formatRelativeTime(project.updatedAt)}
          </span>
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/projects/${project.id}`}>
              View
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export function ProjectsPage() {
  const { orgId, hasOrg } = useOrgContext()
  const navigate = useNavigate()

  // State
  const [projects, setProjects] = useState<Project[]>([])
  const [totalProjects, setTotalProjects] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('updated-desc')
  const [currentPage, setCurrentPage] = useState(1)

  const [storyStatsMap, setStoryStatsMap] = useState<Record<string, StoryStats>>({})

  // Fetch projects
  const fetchProjects = useCallback(async () => {
    if (!orgId) return

    setIsLoading(true)
    setError(null)

    try {
      // Fetch all projects to apply client-side filtering/sorting
      const response = await api.get<ProjectsResponse>('/api/projects?limit=100')
      setProjects(response.projects)
      setTotalProjects(response.pagination.total)
    } catch (err) {
      console.error('Failed to fetch projects:', err)
      setError('Failed to load projects. Please try again.')
    } finally {
      setIsLoading(false)
    }
  }, [orgId])

  // Fetch story stats for all projects
  const fetchStoryStats = useCallback(async (projectsList: Project[]) => {
    const statsMap: Record<string, StoryStats> = {}

    await Promise.all(
      projectsList.map(async (project) => {
        try {
          const response = await api.get<StoriesResponse>(
            `/api/projects/${project.id}/stories`
          )

          const stats: StoryStats = {
            open: 0,
            inProgress: 0,
            done: 0,
            blocked: 0,
            total: response.total,
          }

          for (const story of response.stories) {
            if (story.status === 'open') stats.open++
            else if (story.status === 'in_progress') stats.inProgress++
            else if (story.status === 'done') stats.done++
            else if (story.status === 'blocked') stats.blocked++
          }

          statsMap[project.id] = stats
        } catch {
          // If we can't fetch stories, set empty stats
          statsMap[project.id] = { open: 0, inProgress: 0, done: 0, blocked: 0, total: 0 }
        }
      })
    )

    setStoryStatsMap(statsMap)
  }, [])

  // Filter and sort projects
  const filteredAndSortedProjects = useMemo(() => {
    let filtered = [...projects]

    // Apply search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase()
      filtered = filtered.filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          p.description?.toLowerCase().includes(query)
      )
    }

    // Apply sorting
    filtered.sort((a, b) => {
      switch (sortBy) {
        case 'name-asc':
          return a.name.localeCompare(b.name)
        case 'name-desc':
          return b.name.localeCompare(a.name)
        case 'updated-desc':
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        case 'updated-asc':
          return new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
        default:
          return 0
      }
    })

    return filtered
  }, [projects, searchQuery, sortBy])

  // Paginate projects
  const totalPages = Math.ceil(filteredAndSortedProjects.length / ITEMS_PER_PAGE)
  const paginatedProjects = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE
    return filteredAndSortedProjects.slice(start, start + ITEMS_PER_PAGE)
  }, [filteredAndSortedProjects, currentPage])

  // Reset to page 1 when search or sort changes
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, sortBy])

  // Fetch projects on mount
  useEffect(() => {
    fetchProjects()
  }, [fetchProjects])

  // Fetch story stats when projects change
  useEffect(() => {
    if (projects.length > 0) {
      fetchStoryStats(projects)
    }
  }, [projects, fetchStoryStats])

  // Show org selection prompt if no org
  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Users className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization from the menu to view your projects.
          </p>
        </div>
      </div>
    )
  }

  // Show loading state
  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">Projects</h1>
            <p className="mt-2 text-muted-foreground">
              Manage your projects and track progress
            </p>
          </div>
          <Skeleton className="h-10 w-32" />
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-10 w-48" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <ProjectCardSkeleton key={i} />
          ))}
        </div>
      </div>
    )
  }

  // Show empty state if no projects at all
  if (totalProjects === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Projects</h1>
          <p className="mt-2 text-muted-foreground">
            Manage your projects and track progress
          </p>
        </div>
        <EmptyProjectsState />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Projects</h1>
          <p className="mt-2 text-muted-foreground">
            Manage your projects and track progress
          </p>
        </div>
        <Button onClick={() => navigate('/projects/new')}>
          <Plus className="mr-2 h-4 w-4" />
          New Project
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* Search and Sort Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search projects..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex items-center gap-2">
          <ArrowUpDown className="h-4 w-4 text-muted-foreground" />
          <Select value={sortBy} onValueChange={(value) => setSortBy(value as SortOption)}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated-desc">Last Updated (Newest)</SelectItem>
              <SelectItem value="updated-asc">Last Updated (Oldest)</SelectItem>
              <SelectItem value="name-asc">Name (A-Z)</SelectItem>
              <SelectItem value="name-desc">Name (Z-A)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Results count */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <FolderKanban className="h-4 w-4" />
        <span>
          {filteredAndSortedProjects.length === totalProjects
            ? `${totalProjects} projects`
            : `${filteredAndSortedProjects.length} of ${totalProjects} projects`}
        </span>
      </div>

      {/* No search results */}
      {filteredAndSortedProjects.length === 0 && searchQuery && (
        <NoSearchResults
          searchQuery={searchQuery}
          onClear={() => setSearchQuery('')}
        />
      )}

      {/* Project Cards Grid */}
      {paginatedProjects.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {paginatedProjects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              storyStats={storyStatsMap[project.id] ?? null}
            />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={setCurrentPage}
        />
      )}
    </div>
  )
}
