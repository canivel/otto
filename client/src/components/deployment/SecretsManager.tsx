/**
 * Secrets Manager Component
 * Manages environment variables/secrets per deployment environment
 */

import { useState, useEffect, useCallback } from 'react'
import { toast } from 'sonner'
import { api } from '../../lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../ui/card'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Badge } from '../ui/badge'
import { Skeleton } from '../ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import {
  Key,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  Copy,
  Check,
  AlertTriangle,
  Lock,
  RefreshCw,
} from 'lucide-react'
import { type DeploymentEnvironment, type ProjectDeployment } from './DeploymentSettings'

interface Secret {
  id: string
  environmentId: string
  key: string
  createdAt: string
  updatedAt: string
}

interface SecretsManagerProps {
  projectId: string
  environments: DeploymentEnvironment[]
  deployment: ProjectDeployment | null
}

export function SecretsManager({ projectId, environments, deployment }: SecretsManagerProps) {
  const [selectedEnvId, setSelectedEnvId] = useState<string>('')
  const [secrets, setSecrets] = useState<Secret[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)

  // Form state
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [secretKey, setSecretKey] = useState('')
  const [secretValue, setSecretValue] = useState('')
  const [showValue, setShowValue] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Delete state
  const [secretToDelete, setSecretToDelete] = useState<Secret | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  // Revealed values (for viewing existing secrets)
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({})
  const [revealingSecret, setRevealingSecret] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  // Auto-select first environment
  useEffect(() => {
    if (environments.length > 0 && !selectedEnvId) {
      setSelectedEnvId(environments[0]?.id || '')
    }
  }, [environments, selectedEnvId])

  // Fetch secrets when environment changes
  const fetchSecrets = useCallback(async () => {
    if (!selectedEnvId) return

    setIsLoading(true)
    setError(null)
    setRevealedSecrets({})

    try {
      const data = await api.get<{ secrets: Secret[] }>(
        `/api/projects/${projectId}/deployment/environments/${selectedEnvId}/secrets`
      )
      setSecrets(data.secrets)
    } catch (err) {
      console.error('Failed to fetch secrets:', err)
      setError('Failed to load secrets')
      setSecrets([])
    } finally {
      setIsLoading(false)
    }
  }, [projectId, selectedEnvId])

  useEffect(() => {
    fetchSecrets()
  }, [fetchSecrets])

  // Reset form
  const resetForm = () => {
    setSecretKey('')
    setSecretValue('')
    setShowValue(false)
    setError(null)
  }

  // Add new secret
  const handleAddSecret = async () => {
    if (!selectedEnvId || !secretKey.trim() || !secretValue) return

    setIsSubmitting(true)
    setError(null)

    try {
      await api.post(
        `/api/projects/${projectId}/deployment/environments/${selectedEnvId}/secrets`,
        {
          key: secretKey.trim().toUpperCase(),
          value: secretValue,
        }
      )

      toast.success('Secret added successfully', {
        description: `${secretKey.trim().toUpperCase()} has been set`,
      })
      setIsFormOpen(false)
      resetForm()
      await fetchSecrets()
    } catch (err) {
      console.error('Failed to add secret:', err)
      setError('Failed to add secret')
      toast.error('Failed to add secret')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Delete secret
  const handleDeleteSecret = async () => {
    if (!secretToDelete || !selectedEnvId) return

    setIsDeleting(true)
    try {
      await api.delete(
        `/api/projects/${projectId}/deployment/environments/${selectedEnvId}/secrets/${secretToDelete.key}`
      )
      toast.success('Secret deleted')
      setSecretToDelete(null)
      await fetchSecrets()
    } catch (err) {
      console.error('Failed to delete secret:', err)
      toast.error('Failed to delete secret')
    } finally {
      setIsDeleting(false)
    }
  }

  // Reveal secret value
  const handleRevealSecret = async (secret: Secret) => {
    if (revealedSecrets[secret.id]) {
      // Hide if already revealed
      setRevealedSecrets((prev) => {
        const next = { ...prev }
        delete next[secret.id]
        return next
      })
      return
    }

    setRevealingSecret(secret.id)
    try {
      const data = await api.get<{ value: string }>(
        `/api/projects/${projectId}/deployment/environments/${selectedEnvId}/secrets/${secret.key}/reveal`
      )
      setRevealedSecrets((prev) => ({
        ...prev,
        [secret.id]: data.value,
      }))
    } catch (err) {
      console.error('Failed to reveal secret:', err)
    } finally {
      setRevealingSecret(null)
    }
  }

  // Copy to clipboard
  const handleCopy = async (key: string, value?: string) => {
    const textToCopy = value || key
    await navigator.clipboard.writeText(textToCopy)
    setCopiedKey(key)
    setTimeout(() => setCopiedKey(null), 2000)
  }

  // Sync secrets from provider credentials
  const handleSyncFromProvider = async () => {
    setIsSyncing(true)
    setError(null)
    setSyncMessage(null)

    try {
      const result = await api.post<{ message: string; created: number }>(
        `/api/projects/${projectId}/deployment/sync-secrets`
      )
      const msg = `Synced ${result.created} secrets from provider credentials`
      setSyncMessage(msg)
      toast.success('Secrets synced', {
        description: msg,
      })
      await fetchSecrets()
      // Clear message after 5 seconds
      setTimeout(() => setSyncMessage(null), 5000)
    } catch (err) {
      console.error('Failed to sync secrets:', err)
      const errorMessage = err instanceof Error ? err.message : 'Failed to sync secrets from provider'
      setError(errorMessage)
      toast.error('Failed to sync secrets', {
        description: errorMessage,
      })
    } finally {
      setIsSyncing(false)
    }
  }

  // Get selected environment
  const selectedEnv = environments.find((e) => e.id === selectedEnvId)

  // Check if provider is configured
  const hasProvider = deployment?.providerId

  // Validate secret key format
  const isKeyValid = /^[A-Z_][A-Z0-9_]*$/.test(secretKey.trim().toUpperCase())
  const isFormValid = secretKey.trim() && secretValue && isKeyValid

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                Environment Secrets
              </CardTitle>
              <CardDescription>
                Manage environment variables and secrets for each environment
              </CardDescription>
            </div>
            {selectedEnvId && (
              <div className="flex items-center gap-2">
                {hasProvider && (
                  <Button
                    variant="outline"
                    onClick={handleSyncFromProvider}
                    disabled={isSyncing}
                  >
                    {isSyncing ? (
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    Sync from Provider
                  </Button>
                )}
                <Button onClick={() => setIsFormOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Add Secret
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {environments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <AlertTriangle className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No Environments</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Create environments first to manage their secrets
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Environment Selector */}
              <div className="flex items-center gap-4">
                <Label className="whitespace-nowrap">Environment:</Label>
                <Select value={selectedEnvId} onValueChange={setSelectedEnvId}>
                  <SelectTrigger className="w-64">
                    <SelectValue placeholder="Select an environment" />
                  </SelectTrigger>
                  <SelectContent>
                    {environments.map((env) => (
                      <SelectItem key={env.id} value={env.id}>
                        <div className="flex items-center gap-2">
                          <Badge variant={env.isActive ? 'success' : 'secondary'} className="h-5">
                            {env.type}
                          </Badge>
                          <span>{env.name}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {error && (
                <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  {error}
                </div>
              )}

              {syncMessage && (
                <div className="rounded-lg border border-green-500 bg-green-50 dark:bg-green-950/20 p-3 text-sm text-green-700 dark:text-green-400 flex items-center gap-2">
                  <Check className="h-4 w-4" />
                  {syncMessage}
                </div>
              )}

              {/* Secrets Table */}
              {isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : secrets.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center border rounded-lg">
                  <Lock className="h-12 w-12 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-medium">No Secrets</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    No secrets configured for {selectedEnv?.name || 'this environment'}
                  </p>
                  <Button onClick={() => setIsFormOpen(true)} className="mt-4">
                    <Plus className="h-4 w-4" />
                    Add Your First Secret
                  </Button>
                </div>
              ) : (
                <div className="rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Key</TableHead>
                        <TableHead>Value</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {secrets.map((secret) => (
                        <TableRow key={secret.id}>
                          <TableCell className="font-mono font-medium">
                            <div className="flex items-center gap-2">
                              {secret.key}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0"
                                onClick={() => handleCopy(secret.key)}
                              >
                                {copiedKey === secret.key ? (
                                  <Check className="h-3 w-3 text-green-500" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                              </Button>
                            </div>
                          </TableCell>
                          <TableCell className="font-mono">
                            {revealedSecrets[secret.id] ? (
                              <div className="flex items-center gap-2">
                                <span className="break-all max-w-md">
                                  {revealedSecrets[secret.id]}
                                </span>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 w-6 p-0"
                                  onClick={() => handleCopy(secret.key + '_value', revealedSecrets[secret.id])}
                                >
                                  {copiedKey === secret.key + '_value' ? (
                                    <Check className="h-3 w-3 text-green-500" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </Button>
                              </div>
                            ) : (
                              <span className="text-muted-foreground">••••••••••••</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRevealSecret(secret)}
                                disabled={revealingSecret === secret.id}
                              >
                                {revealingSecret === secret.id ? (
                                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                                ) : revealedSecrets[secret.id] ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setSecretToDelete(secret)}
                                className="text-destructive hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {/* Hint */}
              {secrets.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Secrets are encrypted at rest and only revealed when requested.
                  They are injected as environment variables during deployment.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Secret Dialog */}
      <Dialog open={isFormOpen} onOpenChange={(open) => {
        setIsFormOpen(open)
        if (!open) resetForm()
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Secret</DialogTitle>
            <DialogDescription>
              Add a new environment variable to {selectedEnv?.name || 'this environment'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="secret-key">Key</Label>
              <Input
                id="secret-key"
                placeholder="DATABASE_URL"
                value={secretKey}
                onChange={(e) => setSecretKey(e.target.value.toUpperCase())}
                className="font-mono"
              />
              {secretKey && !isKeyValid && (
                <p className="text-xs text-destructive">
                  Key must start with a letter or underscore, and contain only uppercase letters, numbers, and underscores
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="secret-value">Value</Label>
              <div className="relative">
                <Input
                  id="secret-value"
                  type={showValue ? 'text' : 'password'}
                  placeholder="Enter the secret value"
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  className="pr-10"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0"
                  onClick={() => setShowValue(!showValue)}
                >
                  {showValue ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setIsFormOpen(false)
              resetForm()
            }}>
              Cancel
            </Button>
            <Button onClick={handleAddSecret} disabled={!isFormValid || isSubmitting}>
              {isSubmitting ? 'Adding...' : 'Add Secret'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={secretToDelete !== null}
        onOpenChange={(open) => !open && setSecretToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Secret?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the secret "{secretToDelete?.key}"?
              This will remove it from {selectedEnv?.name || 'this environment'}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteSecret}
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
