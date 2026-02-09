/**
 * Project Settings Component
 * Manages project settings including General, Webhooks, and Danger Zone tabs
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, getProjectSecrets, setProjectSecretApi, deleteProjectSecretApi, type ProjectSecret } from '../lib/api'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './ui/card'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Textarea } from './ui/textarea'
import { Label } from './ui/label'
import { Switch } from './ui/switch'
import { Badge } from './ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'
import { Skeleton } from './ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog'
import {
  Settings,
  Webhook,
  AlertTriangle,
  Plus,
  Trash2,
  Edit,
  Play,
  Check,
  Copy,
  ExternalLink,
  History,
  ChevronDown,
  ChevronUp,
  Key,
  Lock,
  Loader2,
  AlertCircle,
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

interface WebhookData {
  id: string
  projectId: string
  url: string
  secret?: string
  events: string[]
  active: boolean
  createdAt: string
}

interface WebhookDelivery {
  id: string
  webhookId: string
  event: string
  payload: Record<string, unknown>
  responseStatus: number | null
  responseBody: string | null
  deliveredAt: string
}

interface ProjectSettingsProps {
  projectId: string
}

const WEBHOOK_EVENTS = [
  { value: 'run.started', label: 'Run Started' },
  { value: 'run.completed', label: 'Run Completed' },
  { value: 'run.failed', label: 'Run Failed' },
  { value: 'story.completed', label: 'Story Completed' },
]

// Helper functions
function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatRelativeDate(dateString: string): string {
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
  return formatDate(dateString)
}

function getStatusBadgeVariant(status: number | null): 'success' | 'destructive' | 'secondary' {
  if (status === null) return 'secondary'
  if (status >= 200 && status < 300) return 'success'
  return 'destructive'
}

// Loading skeletons
function SettingsSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-10 w-full" />
    </div>
  )
}

function WebhooksTableSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}

// General Tab Component
function GeneralTab({
  project,
  onUpdate,
}: {
  project: Project
  onUpdate: (data: Partial<Project>) => Promise<void>
}) {
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description ?? '')
  const [defaultAgent, setDefaultAgent] = useState<'claude' | 'openai' | ''>(
    project.defaultAgent ?? ''
  )
  const [isSaving, setIsSaving] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)

  useEffect(() => {
    const changed =
      name !== project.name ||
      description !== (project.description ?? '') ||
      defaultAgent !== (project.defaultAgent ?? '')
    setHasChanges(changed)
  }, [name, description, defaultAgent, project])

  const handleSave = async () => {
    setIsSaving(true)
    try {
      await onUpdate({
        name: name.trim(),
        description: description.trim() || null,
        defaultAgent: defaultAgent || null,
      } as Partial<Project>)
      setHasChanges(false)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings className="h-5 w-5" />
          General Settings
        </CardTitle>
        <CardDescription>
          Configure basic project information and defaults
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="grid gap-2">
          <Label htmlFor="project-name">Project Name</Label>
          <Input
            id="project-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="My Project"
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="project-description">Description</Label>
          <Textarea
            id="project-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A brief description of your project"
            rows={3}
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="default-agent">Default Agent</Label>
          <Select
            value={defaultAgent}
            onValueChange={(value) => setDefaultAgent(value as 'claude' | 'openai' | '')}
          >
            <SelectTrigger id="default-agent">
              <SelectValue placeholder="Select an agent" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="claude">Claude</SelectItem>
              <SelectItem value="openai">OpenAI</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">
            The default AI agent to use for runs in this project
          </p>
        </div>

        <div className="flex justify-end">
          <Button
            onClick={handleSave}
            disabled={!hasChanges || isSaving || !name.trim()}
          >
            {isSaving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

// Webhook Form Dialog Inner - extracted to reset state via key
function WebhookFormInner({
  webhook,
  onSubmit,
  onCancel,
  isSubmitting,
}: {
  webhook?: WebhookData | null
  onSubmit: (data: { url: string; events: string[]; active: boolean }) => Promise<void>
  onCancel: () => void
  isSubmitting: boolean
}) {
  const [url, setUrl] = useState(webhook?.url ?? '')
  const [events, setEvents] = useState<string[]>(webhook?.events ?? [])
  const [active, setActive] = useState(webhook?.active ?? true)

  const toggleEvent = (event: string) => {
    setEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    )
  }

  const handleSubmit = async () => {
    await onSubmit({ url: url.trim(), events, active })
  }

  const isValid = url.trim() && events.length > 0

  return (
    <>
      <DialogHeader>
        <DialogTitle>{webhook ? 'Edit Webhook' : 'Add Webhook'}</DialogTitle>
        <DialogDescription>
          Configure a webhook endpoint to receive event notifications
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 py-4">
        <div className="grid gap-2">
          <Label htmlFor="webhook-url">Endpoint URL</Label>
          <Input
            id="webhook-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/webhook"
          />
          <p className="text-xs text-muted-foreground">
            Must be a valid HTTPS URL (HTTP allowed for localhost)
          </p>
        </div>

        <div className="grid gap-2">
          <Label>Events</Label>
          <div className="grid grid-cols-2 gap-2">
            {WEBHOOK_EVENTS.map((event) => (
              <div
                key={event.value}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 transition-colors ${
                  events.includes(event.value)
                    ? 'border-primary bg-primary/5'
                    : 'hover:bg-muted'
                }`}
                onClick={() => toggleEvent(event.value)}
              >
                <div
                  className={`flex h-5 w-5 items-center justify-center rounded border ${
                    events.includes(event.value)
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-muted-foreground'
                  }`}
                >
                  {events.includes(event.value) && <Check className="h-3 w-3" />}
                </div>
                <span className="text-sm">{event.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <Label htmlFor="webhook-active">Active</Label>
            <p className="text-sm text-muted-foreground">
              Enable or disable this webhook
            </p>
          </div>
          <Switch
            id="webhook-active"
            checked={active}
            onCheckedChange={setActive}
          />
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={handleSubmit} disabled={!isValid || isSubmitting}>
          {isSubmitting ? 'Saving...' : webhook ? 'Update' : 'Create'}
        </Button>
      </DialogFooter>
    </>
  )
}

// Webhook Form Dialog - wrapper that conditionally renders inner form
function WebhookFormDialog({
  open,
  onOpenChange,
  webhook,
  onSubmit,
  isSubmitting,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  webhook?: WebhookData | null
  onSubmit: (data: { url: string; events: string[]; active: boolean }) => Promise<void>
  isSubmitting: boolean
}) {
  // Use webhook ID as key so form resets when switching between edit/create
  // Conditional rendering ensures form state resets when dialog closes
  const formKey = webhook?.id ?? 'new'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        {open && (
          <WebhookFormInner
            key={formKey}
            webhook={webhook}
            onSubmit={onSubmit}
            onCancel={() => onOpenChange(false)}
            isSubmitting={isSubmitting}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

// Webhook Secret Display Dialog
function WebhookSecretDialog({
  open,
  onOpenChange,
  secret,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  secret: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Check className="h-5 w-5 text-green-500" />
            Webhook Created
          </DialogTitle>
          <DialogDescription>
            Copy the signing secret now. You won't be able to see it again!
          </DialogDescription>
        </DialogHeader>

        <div className="my-4">
          <Label className="text-xs text-muted-foreground">Signing Secret</Label>
          <div className="mt-1 rounded-lg border bg-muted p-4">
            <code className="block break-all text-sm">{secret}</code>
          </div>
          <Button variant="outline" className="mt-4 w-full" onClick={handleCopy}>
            {copied ? (
              <>
                <Check className="h-4 w-4" />
                Copied!
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                Copy to Clipboard
              </>
            )}
          </Button>
        </div>

        <div className="rounded-lg border border-yellow-500 bg-yellow-50 p-4 dark:bg-yellow-950">
          <div className="flex gap-2">
            <AlertTriangle className="h-5 w-5 shrink-0 text-yellow-500" />
            <div className="text-sm text-yellow-800 dark:text-yellow-200">
              <p className="font-medium">Important</p>
              <p>
                Use this secret to verify webhook signatures. It will not be
                shown again.
              </p>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Webhook Delivery History Component
function WebhookDeliveryHistory({
  webhookId,
  projectId,
}: {
  webhookId: string
  projectId: string
}) {
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)

  useEffect(() => {
    async function fetchDeliveries() {
      setIsLoading(true)
      try {
        const data = await api.get<{ deliveries: WebhookDelivery[] }>(
          `/api/projects/${projectId}/webhooks/${webhookId}/deliveries?limit=10`
        )
        setDeliveries(data.deliveries)
      } catch (err) {
        console.error('Failed to fetch deliveries:', err)
      } finally {
        setIsLoading(false)
      }
    }
    fetchDeliveries()
  }, [webhookId, projectId])

  if (isLoading) {
    return <Skeleton className="h-32 w-full" />
  }

  if (deliveries.length === 0) {
    return (
      <div className="py-8 text-center text-muted-foreground">
        No delivery history yet
      </div>
    )
  }

  return (
    <div className="space-y-2">
      {deliveries.map((delivery) => (
        <div key={delivery.id} className="rounded-lg border">
          <div
            className="flex cursor-pointer items-center justify-between p-3"
            onClick={() =>
              setExpanded(expanded === delivery.id ? null : delivery.id)
            }
          >
            <div className="flex items-center gap-3">
              <Badge variant={getStatusBadgeVariant(delivery.responseStatus)}>
                {delivery.responseStatus ?? 'Pending'}
              </Badge>
              <span className="font-medium">{delivery.event}</span>
              <span className="text-sm text-muted-foreground">
                {formatRelativeDate(delivery.deliveredAt)}
              </span>
            </div>
            {expanded === delivery.id ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
          {expanded === delivery.id && (
            <div className="border-t bg-muted/50 p-3">
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">Payload</Label>
                  <pre className="mt-1 overflow-auto rounded bg-muted p-2 text-xs">
                    {JSON.stringify(delivery.payload, null, 2)}
                  </pre>
                </div>
                {delivery.responseBody && (
                  <div>
                    <Label className="text-xs">Response</Label>
                    <pre className="mt-1 overflow-auto rounded bg-muted p-2 text-xs">
                      {delivery.responseBody.substring(0, 500)}
                      {delivery.responseBody.length > 500 && '...'}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

// Webhooks Tab Component
function WebhooksTab({
  projectId,
}: {
  projectId: string
}) {
  const [webhooks, setWebhooks] = useState<WebhookData[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Form dialog state
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingWebhook, setEditingWebhook] = useState<WebhookData | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Secret dialog state
  const [newSecret, setNewSecret] = useState<string | null>(null)
  const [isSecretDialogOpen, setIsSecretDialogOpen] = useState(false)

  // Delete dialog state
  const [webhookToDelete, setWebhookToDelete] = useState<WebhookData | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Delivery history state
  const [viewingDeliveries, setViewingDeliveries] = useState<string | null>(null)

  // Test webhook state
  const [isTesting, setIsTesting] = useState<string | null>(null)

  const fetchWebhooks = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await api.get<{ webhooks: WebhookData[] }>(
        `/api/projects/${projectId}/webhooks`
      )
      setWebhooks(data.webhooks)
    } catch (err) {
      console.error('Failed to fetch webhooks:', err)
      setError('Failed to load webhooks')
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchWebhooks()
  }, [fetchWebhooks])

  const handleCreate = () => {
    setEditingWebhook(null)
    setIsFormOpen(true)
  }

  const handleEdit = (webhook: WebhookData) => {
    setEditingWebhook(webhook)
    setIsFormOpen(true)
  }

  const handleSubmit = async (data: {
    url: string
    events: string[]
    active: boolean
  }) => {
    setIsSubmitting(true)
    setError(null)
    try {
      if (editingWebhook) {
        await api.patch(`/api/projects/${projectId}/webhooks/${editingWebhook.id}`, data)
      } else {
        const result = await api.post<{ webhook: WebhookData }>(
          `/api/projects/${projectId}/webhooks`,
          data
        )
        if (result.webhook.secret) {
          setNewSecret(result.webhook.secret)
          setIsSecretDialogOpen(true)
        }
      }
      setIsFormOpen(false)
      await fetchWebhooks()
    } catch (err) {
      console.error('Failed to save webhook:', err)
      setError('Failed to save webhook')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!webhookToDelete) return
    setIsDeleting(true)
    try {
      await api.delete(`/api/projects/${projectId}/webhooks/${webhookToDelete.id}`)
      setWebhookToDelete(null)
      await fetchWebhooks()
    } catch (err) {
      console.error('Failed to delete webhook:', err)
      setError('Failed to delete webhook')
    } finally {
      setIsDeleting(false)
    }
  }

  const handleTest = async (webhook: WebhookData) => {
    setIsTesting(webhook.id)
    setError(null)
    try {
      // Send a test event by triggering a synthetic test.ping event
      await api.post(`/api/projects/${projectId}/webhooks/${webhook.id}/test`)
      await fetchWebhooks()
    } catch (err) {
      console.error('Failed to test webhook:', err)
      // Don't show error - test endpoint might not exist yet
    } finally {
      setIsTesting(null)
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Webhook className="h-5 w-5" />
                Webhooks
              </CardTitle>
              <CardDescription>
                Configure endpoints to receive event notifications
              </CardDescription>
            </div>
            <Button onClick={handleCreate}>
              <Plus className="h-4 w-4" />
              Add Webhook
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="mb-4 rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
              {error}
            </div>
          )}

          {isLoading ? (
            <WebhooksTableSkeleton />
          ) : webhooks.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8">
              <Webhook className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No Webhooks</h3>
              <p className="mt-2 text-center text-sm text-muted-foreground">
                Add a webhook to receive notifications when events occur.
              </p>
              <Button onClick={handleCreate} className="mt-4">
                <Plus className="h-4 w-4" />
                Add Your First Webhook
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {webhooks.map((webhook) => (
                <div key={webhook.id} className="rounded-lg border">
                  <div className="flex items-center justify-between p-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge variant={webhook.active ? 'success' : 'secondary'}>
                          {webhook.active ? 'Active' : 'Inactive'}
                        </Badge>
                        <a
                          href={webhook.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 font-mono text-sm hover:underline"
                        >
                          {webhook.url}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {webhook.events.map((event) => (
                          <Badge key={event} variant="outline" className="text-xs">
                            {event}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setViewingDeliveries(
                            viewingDeliveries === webhook.id ? null : webhook.id
                          )
                        }
                        title="View delivery history"
                      >
                        <History className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleTest(webhook)}
                        disabled={isTesting === webhook.id}
                        title="Test webhook"
                      >
                        {isTesting === webhook.id ? (
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : (
                          <Play className="h-4 w-4" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleEdit(webhook)}
                        title="Edit webhook"
                      >
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setWebhookToDelete(webhook)}
                        className="text-destructive hover:text-destructive"
                        title="Delete webhook"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  {viewingDeliveries === webhook.id && (
                    <div className="border-t bg-muted/30 p-4">
                      <h4 className="mb-3 flex items-center gap-2 font-medium">
                        <History className="h-4 w-4" />
                        Recent Deliveries
                      </h4>
                      <WebhookDeliveryHistory
                        webhookId={webhook.id}
                        projectId={projectId}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Form Dialog */}
      <WebhookFormDialog
        open={isFormOpen}
        onOpenChange={setIsFormOpen}
        webhook={editingWebhook}
        onSubmit={handleSubmit}
        isSubmitting={isSubmitting}
      />

      {/* Secret Dialog */}
      <WebhookSecretDialog
        open={isSecretDialogOpen}
        onOpenChange={setIsSecretDialogOpen}
        secret={newSecret ?? ''}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={webhookToDelete !== null}
        onOpenChange={(open) => !open && setWebhookToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Webhook?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this webhook? This action cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

// Danger Zone Tab Component
function DangerZoneTab({
  project,
  onDelete,
  onStatusChange,
}: {
  project: Project
  onDelete: () => Promise<void>
  onStatusChange: (status: 'active' | 'paused' | 'archived') => Promise<void>
}) {
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [confirmName, setConfirmName] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [isChangingStatus, setIsChangingStatus] = useState(false)

  const canDelete = confirmName === project.name

  const handleDelete = async () => {
    if (!canDelete) return
    setIsDeleting(true)
    try {
      await onDelete()
    } finally {
      setIsDeleting(false)
    }
  }

  const handleStatusChange = async (newStatus: 'active' | 'paused' | 'archived') => {
    setIsChangingStatus(true)
    try {
      await onStatusChange(newStatus)
    } finally {
      setIsChangingStatus(false)
    }
  }

  return (
    <>
      <Card className="border-destructive">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            Danger Zone
          </CardTitle>
          <CardDescription>
            Actions that can affect your project availability
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Pause/Resume Project */}
          <div className="flex items-center justify-between rounded-lg border p-4">
            <div>
              <h4 className="font-medium">
                {project.status === 'paused' ? 'Resume Project' : 'Pause Project'}
              </h4>
              <p className="text-sm text-muted-foreground">
                {project.status === 'paused'
                  ? 'Resume this project to allow new runs'
                  : 'Pause this project to prevent new runs from starting'}
              </p>
            </div>
            <Button
              variant={project.status === 'paused' ? 'default' : 'outline'}
              onClick={() => handleStatusChange(project.status === 'paused' ? 'active' : 'paused')}
              disabled={isChangingStatus || project.status === 'archived'}
            >
              {isChangingStatus ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : project.status === 'paused' ? (
                <>
                  <Play className="h-4 w-4 mr-2" />
                  Resume
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 mr-2" />
                  Pause
                </>
              )}
            </Button>
          </div>

          {/* Archive/Unarchive Project */}
          <div className="flex items-center justify-between rounded-lg border border-yellow-500/50 p-4">
            <div>
              <h4 className="font-medium">
                {project.status === 'archived' ? 'Unarchive Project' : 'Archive Project'}
              </h4>
              <p className="text-sm text-muted-foreground">
                {project.status === 'archived'
                  ? 'Restore this project to active status'
                  : 'Archive this project. It will be hidden from the main list but not deleted'}
              </p>
            </div>
            <Button
              variant={project.status === 'archived' ? 'default' : 'secondary'}
              onClick={() => handleStatusChange(project.status === 'archived' ? 'active' : 'archived')}
              disabled={isChangingStatus}
            >
              {isChangingStatus ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : project.status === 'archived' ? (
                'Unarchive'
              ) : (
                'Archive'
              )}
            </Button>
          </div>

          {/* Delete Project */}
          <div className="flex items-center justify-between rounded-lg border border-destructive/50 p-4">
            <div>
              <h4 className="font-medium">Delete Project</h4>
              <p className="text-sm text-muted-foreground">
                Permanently delete this project and all its data
              </p>
            </div>
            <Button
              variant="destructive"
              onClick={() => setIsDeleteDialogOpen(true)}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Project
            </Button>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Delete Project
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-4">
              <p>
                This action cannot be undone. This will permanently delete the{' '}
                <strong>{project.name}</strong> project and all associated data
                including:
              </p>
              <ul className="list-inside list-disc space-y-1 text-sm">
                <li>All PRDs and stories</li>
                <li>All run history and logs</li>
                <li>All webhooks and delivery history</li>
                <li>All artifacts and files</li>
              </ul>
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="py-4">
            <Label htmlFor="confirm-name" className="text-sm">
              Type <strong>{project.name}</strong> to confirm:
            </Label>
            <Input
              id="confirm-name"
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              className="mt-2"
              placeholder={project.name}
            />
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isDeleting}
              onClick={() => setConfirmName('')}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={!canDelete || isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting...' : 'Delete Project'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

// Environment Variables Tab Component
function EnvironmentVariablesTab({ projectId }: { projectId: string }) {
  const [secrets, setSecrets] = useState<ProjectSecret[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [showAdd, setShowAdd] = useState(false)
  const [newKey, setNewKey] = useState('')
  const [newValue, setNewValue] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const fetchSecrets = useCallback(async () => {
    try {
      setIsLoading(true)
      const data = await getProjectSecrets(projectId)
      setSecrets(data)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load secrets')
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchSecrets()
  }, [fetchSecrets])

  const handleAddSecret = async () => {
    if (!newKey || !newValue) return
    setIsSaving(true)
    setError(null)
    try {
      await setProjectSecretApi(
        projectId,
        newKey.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
        newValue,
        newDescription || undefined
      )
      setNewKey('')
      setNewValue('')
      setNewDescription('')
      setShowAdd(false)
      await fetchSecrets()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save secret')
    } finally {
      setIsSaving(false)
    }
  }

  const handleDeleteSecret = async (key: string) => {
    setError(null)
    try {
      await deleteProjectSecretApi(projectId, key)
      await fetchSecrets()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete secret')
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Key className="h-5 w-5" />
              Environment Variables
            </CardTitle>
            <CardDescription>
              API keys and secrets injected into agent pods as environment variables
            </CardDescription>
          </div>
          <Button onClick={() => setShowAdd(!showAdd)}>
            <Plus className="h-4 w-4 mr-1" />
            Add Secret
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {showAdd && (
          <div className="mb-4 p-4 rounded-md border bg-muted/30 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="secret-key" className="text-xs font-medium text-muted-foreground">Key</Label>
                <Input
                  id="secret-key"
                  placeholder="OPENWEATHER_API_KEY"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))}
                />
              </div>
              <div>
                <Label htmlFor="secret-value" className="text-xs font-medium text-muted-foreground">Value</Label>
                <Input
                  id="secret-value"
                  type="password"
                  placeholder="Enter secret value"
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label htmlFor="secret-desc" className="text-xs font-medium text-muted-foreground">Description (optional)</Label>
              <Input
                id="secret-desc"
                placeholder="What is this secret used for?"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={handleAddSecret} disabled={isSaving || !newKey || !newValue}>
                {isSaving && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Save
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : secrets.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Lock className="h-8 w-8 mx-auto mb-2 opacity-40" />
            <p className="text-sm">No environment variables configured.</p>
            <p className="text-xs mt-1">
              Add API keys and secrets needed by your project agents.
              The PM agent will also auto-detect and request missing keys.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {secrets.map((secret) => (
              <div
                key={secret.id}
                className="flex items-center justify-between p-3 rounded-md border bg-card"
              >
                <div className="flex items-center gap-3">
                  <Key className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div>
                    <span className="font-mono text-sm font-medium">{secret.key}</span>
                    {secret.description && (
                      <p className="text-xs text-muted-foreground">{secret.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {secret.isRequired && (
                      <Badge variant="outline" className="text-xs text-orange-600 border-orange-500/30 dark:text-orange-400">
                        required
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-xs">
                      {secret.source}
                    </Badge>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm text-muted-foreground">{'••••••••'}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:bg-destructive/10"
                    onClick={() => handleDeleteSecret(secret.key)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="text-xs text-muted-foreground mt-4">
          Secrets are encrypted (AES-256-GCM) and injected into agent pods as environment variables.
          They are never pushed to git.
        </p>
      </CardContent>
    </Card>
  )
}

// Main ProjectSettings Component
export function ProjectSettings({ projectId }: ProjectSettingsProps) {
  const navigate = useNavigate()
  const [project, setProject] = useState<Project | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchProject = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await api.get<{ project: Project }>(
        `/api/projects/${projectId}`
      )
      setProject(data.project)
    } catch (err) {
      console.error('Failed to fetch project:', err)
      setError('Failed to load project')
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchProject()
  }, [fetchProject])

  const handleUpdateProject = async (data: Partial<Project>) => {
    try {
      const result = await api.patch<{ project: Project }>(
        `/api/projects/${projectId}`,
        data
      )
      setProject(result.project)
    } catch (err) {
      console.error('Failed to update project:', err)
      throw err
    }
  }

  const handleDeleteProject = async () => {
    try {
      await api.delete(`/api/projects/${projectId}`)
      navigate('/projects')
    } catch (err) {
      console.error('Failed to delete project:', err)
      throw err
    }
  }

  const handleStatusChange = async (status: 'active' | 'paused' | 'archived') => {
    try {
      const result = await api.patch<{ project: Project }>(
        `/api/projects/${projectId}`,
        { status }
      )
      setProject(result.project)
    } catch (err) {
      console.error('Failed to change project status:', err)
      throw err
    }
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <SettingsSkeleton />
      </div>
    )
  }

  if (error || !project) {
    return (
      <div className="flex flex-col items-center justify-center py-12">
        <AlertTriangle className="h-12 w-12 text-destructive" />
        <h2 className="mt-4 text-lg font-medium">Failed to Load Project</h2>
        <p className="mt-2 text-muted-foreground">
          {error ?? 'Project not found'}
        </p>
        <Button variant="outline" onClick={fetchProject} className="mt-4">
          Try Again
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Project Settings</h1>
        <p className="mt-2 text-muted-foreground">
          Configure settings for {project.name}
        </p>
      </div>

      <Tabs defaultValue="general" className="w-full">
        <TabsList>
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="secrets">Environment Variables</TabsTrigger>
          <TabsTrigger value="webhooks">Webhooks</TabsTrigger>
          <TabsTrigger value="danger" className="text-destructive">
            Danger Zone
          </TabsTrigger>
        </TabsList>

        <TabsContent value="general">
          <GeneralTab project={project} onUpdate={handleUpdateProject} />
        </TabsContent>

        <TabsContent value="secrets">
          <EnvironmentVariablesTab projectId={projectId} />
        </TabsContent>

        <TabsContent value="webhooks">
          <WebhooksTab projectId={projectId} />
        </TabsContent>

        <TabsContent value="danger">
          <DangerZoneTab
            project={project}
            onDelete={handleDeleteProject}
            onStatusChange={handleStatusChange}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
