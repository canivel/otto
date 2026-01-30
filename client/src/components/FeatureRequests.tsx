/**
 * Feature Requests Components
 * Displays and manages feature requests for a project
 */

import { useState, useEffect, useCallback } from 'react'
import { api, ApiError } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Plus,
  Clock,
  Play,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  Github,
  ExternalLink,
  FileText,
  RefreshCw,
  ChevronRight,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'

// Types
interface FeatureRequest {
  id: string
  projectId: string
  source: 'manual' | 'github_issue'
  githubIssueId: number | null
  githubIssueNumber: number | null
  githubIssueUrl: string | null
  title: string
  description: string | null
  labels: string[] | null
  milestone: string | null
  status: 'pending' | 'processing' | 'prd_generated' | 'stories_created' | 'in_progress' | 'completed' | 'rejected'
  miniPrdId: string | null
  priority: number
  submittedBy: string | null
  githubAuthor: string | null
  createdAt: string
  updatedAt: string
  processedAt: string | null
  completedAt: string | null
  storyCounts?: {
    total: number
    completed: number
    inProgress: number
    open: number
  }
}

interface FeatureRequestsResponse {
  featureRequests: FeatureRequest[]
  total: number
}

interface FeatureRequestsProps {
  projectId: string
  hasGitHubRepo: boolean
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

function getStatusIcon(status: FeatureRequest['status']) {
  switch (status) {
    case 'pending':
      return <Clock className="h-4 w-4 text-yellow-500" />
    case 'processing':
      return <Loader2 className="h-4 w-4 text-blue-500 animate-spin" />
    case 'prd_generated':
    case 'stories_created':
      return <FileText className="h-4 w-4 text-blue-500" />
    case 'in_progress':
      return <Play className="h-4 w-4 text-blue-500 animate-pulse" />
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-green-500" />
    case 'rejected':
      return <XCircle className="h-4 w-4 text-red-500" />
    default:
      return <Clock className="h-4 w-4 text-muted-foreground" />
  }
}

function getStatusBadgeVariant(status: FeatureRequest['status']): 'default' | 'secondary' | 'destructive' | 'outline' | 'success' | 'warning' {
  switch (status) {
    case 'completed':
      return 'success'
    case 'rejected':
      return 'destructive'
    case 'processing':
    case 'in_progress':
      return 'default'
    case 'pending':
      return 'warning'
    default:
      return 'secondary'
  }
}

function getStatusLabel(status: FeatureRequest['status']): string {
  switch (status) {
    case 'pending':
      return 'Pending'
    case 'processing':
      return 'Processing'
    case 'prd_generated':
      return 'PRD Generated'
    case 'stories_created':
      return 'Stories Created'
    case 'in_progress':
      return 'In Progress'
    case 'completed':
      return 'Completed'
    case 'rejected':
      return 'Rejected'
    default:
      return status
  }
}

/**
 * Feature Request Form Component
 */
function FeatureRequestForm({
  projectId,
  onSuccess,
  onCancel,
}: {
  projectId: string
  onSuccess: () => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [labels, setLabels] = useState('')
  const [priority, setPriority] = useState(50)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim()) {
      setError('Title is required')
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      await api.post(`/api/projects/${projectId}/feature-requests`, {
        title: title.trim(),
        description: description.trim() || undefined,
        labels: labels.trim() ? labels.split(',').map(l => l.trim()) : undefined,
        priority,
      })
      onSuccess()
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Failed to create feature request'
      setError(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="title">Title *</Label>
        <Input
          id="title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Brief description of the feature or change"
          disabled={isSubmitting}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Description</Label>
        <Textarea
          id="description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Detailed description, requirements, and acceptance criteria..."
          rows={5}
          disabled={isSubmitting}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="labels">Labels (comma-separated)</Label>
        <Input
          id="labels"
          value={labels}
          onChange={(e) => setLabels(e.target.value)}
          placeholder="feature, enhancement, bug"
          disabled={isSubmitting}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="priority">Priority ({priority})</Label>
        <input
          type="range"
          id="priority"
          min="0"
          max="100"
          value={priority}
          onChange={(e) => setPriority(parseInt(e.target.value))}
          className="w-full"
          disabled={isSubmitting}
        />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Low</span>
          <span>Medium</span>
          <span>High</span>
        </div>
      </div>

      {error && (
        <div className="text-sm text-destructive">{error}</div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Creating...
            </>
          ) : (
            <>
              <Plus className="mr-2 h-4 w-4" />
              Create Feature Request
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Feature Request Card Component
 */
function FeatureRequestCard({
  featureRequest,
  onProcess,
  isProcessing,
}: {
  featureRequest: FeatureRequest
  onProcess: (id: string) => void
  isProcessing: boolean
}) {
  const canProcess = featureRequest.status === 'pending'

  return (
    <Card className="hover:shadow-md transition-shadow">
      <CardContent className="pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              {getStatusIcon(featureRequest.status)}
              <h3 className="font-medium truncate">{featureRequest.title}</h3>
            </div>

            {featureRequest.description && (
              <p className="text-sm text-muted-foreground line-clamp-2 mb-2">
                {featureRequest.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getStatusBadgeVariant(featureRequest.status)}>
                {getStatusLabel(featureRequest.status)}
              </Badge>

              {featureRequest.source === 'github_issue' && (
                <a
                  href={featureRequest.githubIssueUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Github className="h-3 w-3" />
                  #{featureRequest.githubIssueNumber}
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {featureRequest.labels && featureRequest.labels.length > 0 && (
                <div className="flex gap-1">
                  {featureRequest.labels.slice(0, 3).map((label, i) => (
                    <Badge key={i} variant="outline" className="text-xs">
                      {label}
                    </Badge>
                  ))}
                  {featureRequest.labels.length > 3 && (
                    <Badge variant="outline" className="text-xs">
                      +{featureRequest.labels.length - 3}
                    </Badge>
                  )}
                </div>
              )}

              {featureRequest.storyCounts && featureRequest.storyCounts.total > 0 && (
                <span className="text-xs text-muted-foreground">
                  {featureRequest.storyCounts.completed}/{featureRequest.storyCounts.total} stories done
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <span className="text-xs text-muted-foreground">
              {formatRelativeTime(featureRequest.createdAt)}
            </span>

            {canProcess && (
              <Button
                size="sm"
                onClick={() => onProcess(featureRequest.id)}
                disabled={isProcessing}
              >
                {isProcessing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Zap className="mr-1 h-4 w-4" />
                    Process
                  </>
                )}
              </Button>
            )}

            {featureRequest.status !== 'pending' && featureRequest.status !== 'rejected' && (
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

/**
 * Main Feature Requests Component
 */
export function FeatureRequests({ projectId, hasGitHubRepo }: FeatureRequestsProps) {
  const [featureRequests, setFeatureRequests] = useState<FeatureRequest[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [processingId, setProcessingId] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  // Fetch feature requests
  const fetchFeatureRequests = useCallback(async () => {
    setIsLoading(true)
    try {
      const data = await api.get<FeatureRequestsResponse>(
        `/api/projects/${projectId}/feature-requests?includeStoryCounts=true`
      )
      setFeatureRequests(data.featureRequests)
    } catch (err) {
      console.error('Failed to fetch feature requests:', err)
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchFeatureRequests()
  }, [fetchFeatureRequests])

  // Process a feature request
  const handleProcess = async (id: string) => {
    setProcessingId(id)
    try {
      await api.post(`/api/projects/${projectId}/feature-requests/${id}/process`)
      // Refresh list
      await fetchFeatureRequests()
      toast.success('Feature request processed', {
        description: 'Stories have been generated and added to the backlog.',
      })
    } catch (err) {
      console.error('Failed to process feature request:', err)
      toast.error('Failed to process feature request', {
        description: err instanceof ApiError ? err.message : 'Please try again.',
      })
    } finally {
      setProcessingId(null)
    }
  }

  // Sync GitHub issues
  const handleSyncGitHub = async () => {
    setIsSyncing(true)
    try {
      const result = await api.post<{ result: { imported: number; updated: number; errors: string[] } }>(
        `/api/projects/${projectId}/github-issues/sync`
      )
      toast.success('GitHub issues synced', {
        description: `Imported ${result.result.imported} new issues, updated ${result.result.updated} existing.`,
      })
      await fetchFeatureRequests()
    } catch (err) {
      console.error('Failed to sync GitHub issues:', err)
      toast.error('Failed to sync GitHub issues', {
        description: err instanceof ApiError ? err.message : 'Please try again.',
      })
    } finally {
      setIsSyncing(false)
    }
  }

  // Stats
  const stats = {
    total: featureRequests.length,
    pending: featureRequests.filter(fr => fr.status === 'pending').length,
    inProgress: featureRequests.filter(fr => ['processing', 'prd_generated', 'stories_created', 'in_progress'].includes(fr.status)).length,
    completed: featureRequests.filter(fr => fr.status === 'completed').length,
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold">Feature Requests</h2>
          <p className="text-muted-foreground">
            Submit feature requests or sync from GitHub issues to extend your project
          </p>
        </div>

        <div className="flex gap-2">
          {hasGitHubRepo && (
            <Button variant="outline" onClick={handleSyncGitHub} disabled={isSyncing}>
              {isSyncing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Syncing...
                </>
              ) : (
                <>
                  <RefreshCw className="mr-2 h-4 w-4" />
                  Sync GitHub Issues
                </>
              )}
            </Button>
          )}

          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                New Feature Request
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[500px]">
              <DialogHeader>
                <DialogTitle>New Feature Request</DialogTitle>
                <DialogDescription>
                  Describe the feature or change you want to add to this project.
                  Otto will generate stories and start working on it automatically.
                </DialogDescription>
              </DialogHeader>
              <FeatureRequestForm
                projectId={projectId}
                onSuccess={() => {
                  setIsDialogOpen(false)
                  fetchFeatureRequests()
                }}
                onCancel={() => setIsDialogOpen(false)}
              />
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Stats */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Clock className="h-4 w-4 text-yellow-500" />
              Pending
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.pending}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Play className="h-4 w-4 text-blue-500" />
              In Progress
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.inProgress}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <CheckCircle2 className="h-4 w-4 text-green-500" />
              Completed
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold">{stats.completed}</p>
          </CardContent>
        </Card>
      </div>

      {/* List */}
      {isLoading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="pt-4">
                <div className="flex items-start gap-4">
                  <Skeleton className="h-4 w-4 rounded" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <div className="flex gap-2">
                      <Skeleton className="h-5 w-20" />
                      <Skeleton className="h-5 w-16" />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : featureRequests.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center">
            <AlertCircle className="h-12 w-12 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-medium">No Feature Requests</h3>
            <p className="mt-2 text-muted-foreground">
              Create a feature request to extend your project with new functionality.
            </p>
            <Button className="mt-4" onClick={() => setIsDialogOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Create First Feature Request
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {featureRequests.map((fr) => (
            <FeatureRequestCard
              key={fr.id}
              featureRequest={fr}
              onProcess={handleProcess}
              isProcessing={processingId === fr.id}
            />
          ))}
        </div>
      )}
    </div>
  )
}
