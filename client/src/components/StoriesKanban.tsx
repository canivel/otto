/**
 * Stories Kanban Board
 * Displays stories in a Kanban view with columns: Open, In Progress, Done
 * Shows blocked indicators and dependency information
 */

import { useState, useMemo } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Clock,
  Play,
  CheckCircle2,
  AlertTriangle,
  Link2,
  ChevronRight,
  BookOpen,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'

// Types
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

interface StoriesKanbanProps {
  stories: Story[]
  isLoading: boolean
  runningStoryId?: string | null
  projectId: string
  onStoryCreated?: () => void
}

// Column configuration
interface KanbanColumn {
  id: 'open' | 'in_progress' | 'done'
  title: string
  icon: React.ElementType
  iconColor: string
  bgColor: string
  borderColor: string
}

const COLUMNS: KanbanColumn[] = [
  {
    id: 'open',
    title: 'Open',
    icon: Clock,
    iconColor: 'text-yellow-500',
    bgColor: 'bg-yellow-50 dark:bg-yellow-950/30',
    borderColor: 'border-yellow-200 dark:border-yellow-800',
  },
  {
    id: 'in_progress',
    title: 'In Progress',
    icon: Play,
    iconColor: 'text-blue-500',
    bgColor: 'bg-blue-50 dark:bg-blue-950/30',
    borderColor: 'border-blue-200 dark:border-blue-800',
  },
  {
    id: 'done',
    title: 'Done',
    icon: CheckCircle2,
    iconColor: 'text-green-500',
    bgColor: 'bg-green-50 dark:bg-green-950/30',
    borderColor: 'border-green-200 dark:border-green-800',
  },
]

// Helper to format relative time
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

// Check if a story is blocked by unmet dependencies
function isStoryBlocked(story: Story, allStories: Story[]): boolean {
  if (!story.dependsOn || story.dependsOn.length === 0) return false

  return story.dependsOn.some((depId) => {
    const depStory = allStories.find((s) => s.storyId === depId)
    return depStory && depStory.status !== 'done'
  })
}

// Get unmet dependencies for a story
function getUnmetDependencies(story: Story, allStories: Story[]): string[] {
  if (!story.dependsOn || story.dependsOn.length === 0) return []

  return story.dependsOn.filter((depId) => {
    const depStory = allStories.find((s) => s.storyId === depId)
    return depStory && depStory.status !== 'done'
  })
}

// Skeleton for loading state
function KanbanSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {[1, 2, 3].map((col) => (
        <div key={col} className="space-y-3">
          <div className="flex items-center gap-2 p-3 rounded-t-lg bg-muted">
            <Skeleton className="h-5 w-5 rounded" />
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-5 w-8 rounded-full ml-auto" />
          </div>
          {[1, 2, 3].map((card) => (
            <Card key={card}>
              <CardContent className="p-4">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-5 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ))}
    </div>
  )
}

// Story Card Component
function StoryCard({
  story,
  allStories,
  isRunning,
  onClick,
}: {
  story: Story
  allStories: Story[]
  isRunning: boolean
  onClick: () => void
}) {
  const isBlocked = story.status !== 'done' && isStoryBlocked(story, allStories)
  const unmetDeps = getUnmetDependencies(story, allStories)

  return (
    <Card
      className={`cursor-pointer transition-all hover:shadow-md ${
        isRunning
          ? 'ring-2 ring-primary ring-offset-2 bg-primary/5'
          : isBlocked
            ? 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20'
            : ''
      }`}
      onClick={onClick}
    >
      <CardContent className="p-4">
        <div className="space-y-2">
          {/* Header with story ID and status indicators */}
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-muted-foreground">{story.storyId}</span>
            <div className="flex items-center gap-1">
              {isRunning && (
                <Badge variant="default" className="text-xs animate-pulse">
                  <Play className="h-3 w-3 mr-1" />
                  Running
                </Badge>
              )}
              {isBlocked && !isRunning && (
                <Badge variant="warning" className="text-xs">
                  <AlertTriangle className="h-3 w-3 mr-1" />
                  Blocked
                </Badge>
              )}
            </div>
          </div>

          {/* Title */}
          <h4 className="font-medium text-sm line-clamp-2">{story.title}</h4>

          {/* Dependencies */}
          {story.dependsOn && story.dependsOn.length > 0 && (
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              <Link2 className="h-3 w-3" />
              <span className="truncate">
                Depends: {story.dependsOn.join(', ')}
              </span>
            </div>
          )}

          {/* Blocked warning */}
          {isBlocked && unmetDeps.length > 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Waiting on: {unmetDeps.join(', ')}
            </p>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-muted-foreground">
              {story.completedAt
                ? `Done ${formatRelativeTime(story.completedAt)}`
                : formatRelativeTime(story.createdAt)}
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// Story Detail Modal
function StoryDetailModal({
  story,
  allStories,
  isRunning,
  open,
  onOpenChange,
}: {
  story: Story | null
  allStories: Story[]
  isRunning: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  if (!story) return null

  const isBlocked = story.status !== 'done' && isStoryBlocked(story, allStories)
  const unmetDeps = getUnmetDependencies(story, allStories)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-2">
            <span className="font-mono text-sm text-muted-foreground">{story.storyId}</span>
            <Badge
              variant={
                story.status === 'done'
                  ? 'success'
                  : story.status === 'in_progress'
                    ? 'default'
                    : story.status === 'blocked'
                      ? 'destructive'
                      : 'warning'
              }
            >
              {story.status.replace('_', ' ')}
            </Badge>
            {isRunning && (
              <Badge variant="default" className="animate-pulse">
                <Play className="h-3 w-3 mr-1" />
                Running
              </Badge>
            )}
            {isBlocked && !isRunning && (
              <Badge variant="warning">
                <AlertTriangle className="h-3 w-3 mr-1" />
                Blocked
              </Badge>
            )}
          </div>
          <DialogTitle className="text-xl">{story.title}</DialogTitle>
          {story.description && (
            <DialogDescription className="text-base mt-2">
              {story.description}
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="space-y-6 mt-4">
          {/* Dependencies */}
          {story.dependsOn && story.dependsOn.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                <Link2 className="h-4 w-4" />
                Dependencies
              </h4>
              <div className="flex flex-wrap gap-2">
                {story.dependsOn.map((depId) => {
                  const depStory = allStories.find((s) => s.storyId === depId)
                  const isDone = depStory?.status === 'done'
                  return (
                    <Badge
                      key={depId}
                      variant={isDone ? 'success' : 'warning'}
                      className="text-xs"
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-3 w-3 mr-1" />
                      ) : (
                        <Clock className="h-3 w-3 mr-1" />
                      )}
                      {depId}
                    </Badge>
                  )
                })}
              </div>
              {unmetDeps.length > 0 && (
                <p className="text-sm text-amber-600 dark:text-amber-400 mt-2">
                  This story cannot be started until {unmetDeps.join(', ')} {unmetDeps.length === 1 ? 'is' : 'are'} completed.
                </p>
              )}
            </div>
          )}

          {/* Acceptance Criteria */}
          {story.acceptanceCriteria && story.acceptanceCriteria.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold mb-2">Acceptance Criteria</h4>
              <ul className="space-y-2">
                {story.acceptanceCriteria.map((criterion, index) => (
                  <li key={index} className="flex items-start gap-2 text-sm">
                    <span className="text-muted-foreground">•</span>
                    <span>{criterion}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Timestamps */}
          <div className="flex items-center justify-between text-xs text-muted-foreground border-t pt-4">
            <span>Created: {new Date(story.createdAt).toLocaleString()}</span>
            {story.completedAt && (
              <span>Completed: {new Date(story.completedAt).toLocaleString()}</span>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// Kanban Column Component
function KanbanColumn({
  column,
  stories,
  allStories,
  runningStoryId,
  onStoryClick,
  onAddClick,
}: {
  column: KanbanColumn
  stories: Story[]
  allStories: Story[]
  runningStoryId: string | null | undefined
  onStoryClick: (story: Story) => void
  onAddClick?: () => void
}) {
  const Icon = column.icon

  return (
    <div className="flex flex-col min-h-[400px]">
      {/* Column header */}
      <div
        className={`flex items-center gap-2 p-3 rounded-t-lg border ${column.bgColor} ${column.borderColor}`}
      >
        <Icon className={`h-5 w-5 ${column.iconColor}`} />
        <h3 className="font-semibold">{column.title}</h3>
        <Badge variant="outline" className="ml-auto">
          {stories.length}
        </Badge>
        {onAddClick && (
          <Button
            size="sm"
            variant="ghost"
            className="h-6 w-6 p-0"
            onClick={onAddClick}
            title="Add manual story"
          >
            <Plus className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Column content */}
      <div
        className={`flex-1 p-2 space-y-2 rounded-b-lg border border-t-0 ${column.borderColor} bg-muted/30`}
      >
        {stories.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-24 text-center text-muted-foreground text-sm">
            <p>No stories</p>
          </div>
        ) : (
          stories.map((story) => (
            <StoryCard
              key={story.id}
              story={story}
              allStories={allStories}
              isRunning={runningStoryId === story.storyId || runningStoryId === story.id}
              onClick={() => onStoryClick(story)}
            />
          ))
        )}
      </div>
    </div>
  )
}

// Main StoriesKanban Component
export function StoriesKanban({ stories, isLoading, runningStoryId, projectId, onStoryCreated }: StoriesKanbanProps) {
  const [selectedStory, setSelectedStory] = useState<Story | null>(null)
  const [isAddStoryOpen, setIsAddStoryOpen] = useState(false)
  const [newStoryTitle, setNewStoryTitle] = useState('')
  const [newStoryDescription, setNewStoryDescription] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)

  // Group stories by column
  // Note: 'blocked' status stories go into 'open' column but show blocked indicator
  const groupedStories = useMemo(() => {
    return {
      open: stories.filter((s) => s.status === 'open' || s.status === 'blocked'),
      in_progress: stories.filter((s) => s.status === 'in_progress'),
      done: stories.filter((s) => s.status === 'done'),
    }
  }, [stories])

  const handleStoryClick = (story: Story) => {
    setSelectedStory(story)
    setModalOpen(true)
  }

  const handleCreateStory = async () => {
    if (!newStoryTitle.trim()) return

    setIsCreating(true)
    try {
      const response = await fetch(`/api/projects/${projectId}/stories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newStoryTitle.trim(),
          description: newStoryDescription.trim() || null,
          isManual: true,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}))
        throw new Error(errorData.message || 'Failed to create story')
      }

      // Reset form
      setNewStoryTitle('')
      setNewStoryDescription('')
      setIsAddStoryOpen(false)

      // Show success toast
      toast.success('Story created', {
        description: 'PM Agent will review and prioritize it automatically.',
      })

      // Notify parent to refresh stories
      if (onStoryCreated) onStoryCreated()
    } catch (error) {
      console.error('Error creating story:', error)
      toast.error('Failed to create story', {
        description: error instanceof Error ? error.message : 'Please try again.',
      })
    } finally {
      setIsCreating(false)
    }
  }

  if (isLoading) {
    return <KanbanSkeleton />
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
    <>
      {/* Kanban Board */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {COLUMNS.map((column) => (
          <KanbanColumn
            key={column.id}
            column={column}
            stories={groupedStories[column.id]}
            allStories={stories}
            runningStoryId={runningStoryId}
            onStoryClick={handleStoryClick}
            onAddClick={column.id === 'open' ? () => setIsAddStoryOpen(true) : undefined}
          />
        ))}
      </div>

      {/* Story Detail Modal */}
      <StoryDetailModal
        story={selectedStory}
        allStories={stories}
        isRunning={
          selectedStory
            ? runningStoryId === selectedStory.storyId || runningStoryId === selectedStory.id
            : false
        }
        open={modalOpen}
        onOpenChange={setModalOpen}
      />

      {/* Add Manual Story Dialog */}
      <Dialog open={isAddStoryOpen} onOpenChange={setIsAddStoryOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Manual Story</DialogTitle>
            <DialogDescription>
              Create a custom story. The PM Agent will review and prioritize it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={newStoryTitle}
                onChange={(e) => setNewStoryTitle(e.target.value)}
                placeholder="Enter story title"
              />
            </div>
            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={newStoryDescription}
                onChange={(e) => setNewStoryDescription(e.target.value)}
                placeholder="Enter story description (optional)"
                rows={4}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setIsAddStoryOpen(false)}
              >
                Cancel
              </Button>
              <Button
                onClick={handleCreateStory}
                disabled={isCreating || !newStoryTitle.trim()}
              >
                {isCreating ? 'Creating...' : 'Create Story'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
