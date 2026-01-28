/**
 * Environment Manager Component
 * Manages deployment environments (Development, Staging, Production)
 */

import { useState } from 'react'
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
import { Switch } from '../ui/switch'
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
  Layers,
  Plus,
  Edit,
  Trash2,
  ExternalLink,
  GitBranch,
  Globe,
  AlertTriangle,
  Rocket,
} from 'lucide-react'
import {
  type DeploymentEnvironment,
  type ProjectDeployment,
  type EnvironmentType,
} from './DeploymentSettings'

// Environment type info
const ENVIRONMENT_INFO: Record<EnvironmentType, { label: string; description: string; color: string; icon: typeof Layers }> = {
  development: {
    label: 'Development',
    description: 'For development and testing',
    color: 'bg-blue-500',
    icon: Layers,
  },
  staging: {
    label: 'Staging',
    description: 'Pre-production testing environment',
    color: 'bg-amber-500',
    icon: Rocket,
  },
  production: {
    label: 'Production',
    description: 'Live production environment',
    color: 'bg-green-500',
    icon: Globe,
  },
}

interface EnvironmentManagerProps {
  projectId: string
  deployment: ProjectDeployment | null
  environments: DeploymentEnvironment[]
  onEnvironmentsChange: () => void
}

interface EnvironmentFormData {
  type: EnvironmentType
  name: string
  branch: string
  url: string
  isActive: boolean
}

export function EnvironmentManager({
  projectId,
  deployment,
  environments = [],
  onEnvironmentsChange,
}: EnvironmentManagerProps) {
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingEnvironment, setEditingEnvironment] = useState<DeploymentEnvironment | null>(null)
  const [formData, setFormData] = useState<EnvironmentFormData>({
    type: 'development',
    name: '',
    branch: '',
    url: '',
    isActive: true,
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [environmentToDelete, setEnvironmentToDelete] = useState<DeploymentEnvironment | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deployingEnv, setDeployingEnv] = useState<string | null>(null)

  // Get available environment types (not already configured)
  const configuredTypes = environments.map((e) => e.type)
  const availableTypes = (['development', 'staging', 'production'] as EnvironmentType[]).filter(
    (type) => !configuredTypes.includes(type) || editingEnvironment?.type === type
  )

  // Open form for new environment
  const handleAddEnvironment = () => {
    setEditingEnvironment(null)
    const defaultType = availableTypes[0] || 'development'
    setFormData({
      type: defaultType,
      name: ENVIRONMENT_INFO[defaultType].label,
      branch: defaultType === 'production' ? 'main' : defaultType,
      url: '',
      isActive: true,
    })
    setError(null)
    setIsFormOpen(true)
  }

  // Open form for editing
  const handleEditEnvironment = (env: DeploymentEnvironment) => {
    setEditingEnvironment(env)
    setFormData({
      type: env.type,
      name: env.name,
      branch: env.branch || '',
      url: env.url || '',
      isActive: env.isActive,
    })
    setError(null)
    setIsFormOpen(true)
  }

  // Update form data when type changes
  const handleTypeChange = (type: EnvironmentType) => {
    setFormData((prev) => ({
      ...prev,
      type,
      name: prev.name || ENVIRONMENT_INFO[type].label,
      branch: prev.branch || (type === 'production' ? 'main' : type),
    }))
  }

  // Submit form
  const handleSubmit = async () => {
    if (!deployment) {
      setError('Please configure a deployment provider first')
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      if (editingEnvironment) {
        await api.patch(
          `/api/projects/${projectId}/deployment/environments/${editingEnvironment.id}`,
          {
            name: formData.name.trim(),
            branch: formData.branch.trim() || null,
            url: formData.url.trim() || null,
            isActive: formData.isActive,
          }
        )
      } else {
        await api.post(`/api/projects/${projectId}/deployment/environments`, {
          type: formData.type,
          name: formData.name.trim(),
          branch: formData.branch.trim() || null,
          url: formData.url.trim() || null,
          isActive: formData.isActive,
        })
      }

      setIsFormOpen(false)
      onEnvironmentsChange()
    } catch (err) {
      console.error('Failed to save environment:', err)
      setError('Failed to save environment')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Delete environment
  const handleDelete = async () => {
    if (!environmentToDelete) return

    setIsDeleting(true)
    try {
      await api.delete(
        `/api/projects/${projectId}/deployment/environments/${environmentToDelete.id}`
      )
      setEnvironmentToDelete(null)
      onEnvironmentsChange()
    } catch (err) {
      console.error('Failed to delete environment:', err)
    } finally {
      setIsDeleting(false)
    }
  }

  // Trigger manual deployment
  const handleDeploy = async (environmentId: string) => {
    setDeployingEnv(environmentId)
    try {
      await api.post(`/api/projects/${projectId}/deployment/environments/${environmentId}/deploy`, {
        trigger: 'manual',
      })
      // Optionally show success message or redirect to deployment run
      onEnvironmentsChange()
    } catch (err) {
      console.error('Failed to trigger deployment:', err)
    } finally {
      setDeployingEnv(null)
    }
  }

  // Check if form is valid
  const isFormValid = formData.name.trim() && formData.type

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Layers className="h-5 w-5" />
                Environments
              </CardTitle>
              <CardDescription>
                Configure deployment environments for your project
              </CardDescription>
            </div>
            <Button
              onClick={handleAddEnvironment}
              disabled={!deployment || availableTypes.length === 0}
            >
              <Plus className="h-4 w-4" />
              Add Environment
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!deployment ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <AlertTriangle className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No Deployment Configured</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Select a deployment provider first to configure environments
              </p>
            </div>
          ) : environments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Layers className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No Environments</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                Add environments to deploy your project
              </p>
              <Button onClick={handleAddEnvironment} className="mt-4">
                <Plus className="h-4 w-4" />
                Add Your First Environment
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {environments
                .sort((a, b) => a.displayOrder - b.displayOrder)
                .map((env) => {
                  const info = ENVIRONMENT_INFO[env.type]
                  const Icon = info?.icon || Layers

                  return (
                    <div
                      key={env.id}
                      className="flex items-center justify-between rounded-lg border p-4"
                    >
                      <div className="flex items-center gap-4">
                        <div className={`rounded-lg p-2 ${info?.color || 'bg-gray-500'}`}>
                          <Icon className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-medium">{env.name}</h4>
                            <Badge variant={env.isActive ? 'success' : 'secondary'}>
                              {env.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-4 text-sm text-muted-foreground">
                            {env.branch && (
                              <span className="flex items-center gap-1">
                                <GitBranch className="h-3 w-3" />
                                {env.branch}
                              </span>
                            )}
                            {env.url && (
                              <a
                                href={env.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-1 hover:text-primary"
                              >
                                <Globe className="h-3 w-3" />
                                {new URL(env.url).hostname}
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleDeploy(env.id)}
                          disabled={deployingEnv === env.id || !env.isActive}
                        >
                          {deployingEnv === env.id ? (
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          ) : (
                            <Rocket className="h-4 w-4" />
                          )}
                          Deploy
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleEditEnvironment(env)}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEnvironmentToDelete(env)}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Environment Form Dialog */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingEnvironment ? 'Edit Environment' : 'Add Environment'}
            </DialogTitle>
            <DialogDescription>
              Configure the environment settings
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {error && (
              <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </div>
            )}

            {/* Environment Type */}
            {!editingEnvironment && (
              <div className="space-y-2">
                <Label>Environment Type</Label>
                <Select
                  value={formData.type}
                  onValueChange={(value) => handleTypeChange(value as EnvironmentType)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {availableTypes.map((type) => (
                      <SelectItem key={type} value={type}>
                        <div className="flex items-center gap-2">
                          <div className={`h-2 w-2 rounded-full ${ENVIRONMENT_INFO[type].color}`} />
                          {ENVIRONMENT_INFO[type].label}
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Display Name */}
            <div className="space-y-2">
              <Label htmlFor="env-name">Display Name</Label>
              <Input
                id="env-name"
                placeholder="Production"
                value={formData.name}
                onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              />
            </div>

            {/* Git Branch */}
            <div className="space-y-2">
              <Label htmlFor="env-branch">Git Branch</Label>
              <Input
                id="env-branch"
                placeholder="main"
                value={formData.branch}
                onChange={(e) => setFormData((prev) => ({ ...prev, branch: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">
                Deployments will be triggered when code is pushed to this branch
              </p>
            </div>

            {/* Environment URL */}
            <div className="space-y-2">
              <Label htmlFor="env-url">Environment URL (optional)</Label>
              <Input
                id="env-url"
                type="url"
                placeholder="https://app.example.com"
                value={formData.url}
                onChange={(e) => setFormData((prev) => ({ ...prev, url: e.target.value }))}
              />
              <p className="text-xs text-muted-foreground">
                The deployed URL for this environment
              </p>
            </div>

            {/* Active Toggle */}
            <div className="flex items-center justify-between">
              <div>
                <Label>Active</Label>
                <p className="text-sm text-muted-foreground">
                  Enable deployments to this environment
                </p>
              </div>
              <Switch
                checked={formData.isActive}
                onCheckedChange={(checked) =>
                  setFormData((prev) => ({ ...prev, isActive: checked }))
                }
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={!isFormValid || isSubmitting}>
              {isSubmitting ? 'Saving...' : editingEnvironment ? 'Save Changes' : 'Add Environment'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={environmentToDelete !== null}
        onOpenChange={(open) => !open && setEnvironmentToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Environment?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the "{environmentToDelete?.name}" environment?
              This will also delete all associated secrets and deployment history.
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
