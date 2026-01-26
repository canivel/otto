/**
 * Settings Page
 * Manages user account settings including Profile, API Keys, and Preferences
 */

import { useState, useEffect, useCallback } from 'react'
import { UserProfile } from '@clerk/clerk-react'
import { useOrgContext } from '../hooks/useOrgContext'
import { api } from '../lib/api'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Switch } from '../components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import { Skeleton } from '../components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog'
import {
  Key,
  Plus,
  Trash2,
  Copy,
  Check,
  AlertTriangle,
  Moon,
  Bell,
  User,
  Terminal,
} from 'lucide-react'
import { ClaudeAuthTab } from '../components/ClaudeAuthTab'

// Types
interface ApiKey {
  id: string
  name: string
  maskedKey: string
  lastUsedAt: string | null
  expiresAt: string | null
  createdAt: string
}

interface ApiKeyResponse {
  apiKeys: ApiKey[]
  pagination: {
    total: number
    limit: number
    offset: number
    hasMore: boolean
  }
}

interface CreateApiKeyResponse {
  apiKey: {
    id: string
    name: string
    key: string
    expiresAt: string | null
    createdAt: string
  }
  warning: string
}

interface UserPreferences {
  darkMode: boolean
  emailNotifications: boolean
  pushNotifications: boolean
}

// Local storage key for preferences
const PREFERENCES_KEY = 'otto_user_preferences'

// Helper functions
function formatDate(dateString: string | null): string {
  if (!dateString) return 'Never'
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function formatRelativeDate(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays} days ago`
  if (diffDays < 30) return `${Math.floor(diffDays / 7)} weeks ago`
  return formatDate(dateString)
}

// Loading skeletons
function ApiKeysTableSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}

// Profile Tab Component
function ProfileTab() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <User className="h-5 w-5" />
          Profile Settings
        </CardTitle>
        <CardDescription>
          Manage your account profile and personal information
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="[&_.cl-profilePage]:p-0 [&_.cl-profileSection]:p-0 [&_.cl-profileSectionContent]:p-0">
          <UserProfile
            appearance={{
              elements: {
                rootBox: 'w-full',
                card: 'shadow-none border-0 p-0',
                navbar: 'hidden',
                pageScrollBox: 'p-0',
              },
            }}
          />
        </div>
      </CardContent>
    </Card>
  )
}

// API Keys Tab Component
function ApiKeysTab() {
  const { orgId, hasOrg } = useOrgContext()

  const [apiKeys, setApiKeys] = useState<ApiKey[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Create dialog state
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false)
  const [newKeyName, setNewKeyName] = useState('')
  const [isCreating, setIsCreating] = useState(false)

  // New key display state (shown once after creation)
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null)
  const [isKeyDialogOpen, setIsKeyDialogOpen] = useState(false)
  const [isCopied, setIsCopied] = useState(false)

  // Revoke dialog state
  const [keyToRevoke, setKeyToRevoke] = useState<ApiKey | null>(null)
  const [isRevoking, setIsRevoking] = useState(false)
  const [showLastKeyWarning, setShowLastKeyWarning] = useState(false)

  // Fetch API keys
  const fetchApiKeys = useCallback(async () => {
    if (!orgId) return

    setIsLoading(true)
    setError(null)

    try {
      const data = await api.get<ApiKeyResponse>('/api/api-keys')
      setApiKeys(data.apiKeys)
    } catch (err) {
      console.error('Failed to fetch API keys:', err)
      setError('Failed to load API keys')
    } finally {
      setIsLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    fetchApiKeys()
  }, [fetchApiKeys])

  // Create API key
  const handleCreateKey = async () => {
    if (!newKeyName.trim()) return

    setIsCreating(true)
    setError(null)

    try {
      const result = await api.post<CreateApiKeyResponse>('/api/api-keys', {
        name: newKeyName.trim(),
      })

      // Store the new key for display
      setNewlyCreatedKey(result.apiKey.key)
      setIsKeyDialogOpen(true)

      // Reset create dialog
      setIsCreateDialogOpen(false)
      setNewKeyName('')

      // Refresh the list
      await fetchApiKeys()
    } catch (err) {
      console.error('Failed to create API key:', err)
      setError('Failed to create API key')
    } finally {
      setIsCreating(false)
    }
  }

  // Copy key to clipboard
  const handleCopyKey = async () => {
    if (!newlyCreatedKey) return

    try {
      await navigator.clipboard.writeText(newlyCreatedKey)
      setIsCopied(true)
      setTimeout(() => setIsCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy to clipboard:', err)
    }
  }

  // Handle key dialog close
  const handleKeyDialogClose = () => {
    setIsKeyDialogOpen(false)
    setNewlyCreatedKey(null)
    setIsCopied(false)
  }

  // Initiate revoke
  const handleInitiateRevoke = (key: ApiKey) => {
    // Check if this is the last key
    if (apiKeys.length === 1) {
      setShowLastKeyWarning(true)
      setKeyToRevoke(key)
    } else {
      setKeyToRevoke(key)
    }
  }

  // Revoke API key
  const handleRevokeKey = async () => {
    if (!keyToRevoke) return

    setIsRevoking(true)
    setError(null)

    try {
      await api.delete(`/api/api-keys/${keyToRevoke.id}`)
      setKeyToRevoke(null)
      setShowLastKeyWarning(false)
      await fetchApiKeys()
    } catch (err) {
      console.error('Failed to revoke API key:', err)
      setError('Failed to revoke API key')
    } finally {
      setIsRevoking(false)
    }
  }

  if (!hasOrg) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <p className="text-muted-foreground">
            Please select an organization to manage API keys.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Key className="h-5 w-5" />
                API Keys
              </CardTitle>
              <CardDescription>
                Manage your API keys for programmatic access
              </CardDescription>
            </div>
            <Button onClick={() => setIsCreateDialogOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Key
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
            <ApiKeysTableSkeleton />
          ) : apiKeys.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8">
              <Key className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No API Keys</h3>
              <p className="mt-2 text-center text-sm text-muted-foreground">
                Create an API key to access the Otto API programmatically.
              </p>
              <Button
                onClick={() => setIsCreateDialogOpen(true)}
                className="mt-4"
              >
                <Plus className="h-4 w-4" />
                Create Your First Key
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Key</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Last Used</TableHead>
                  <TableHead>Expires</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apiKeys.map((key) => (
                  <TableRow key={key.id}>
                    <TableCell className="font-medium">{key.name}</TableCell>
                    <TableCell>
                      <code className="rounded bg-muted px-2 py-1 text-sm">
                        {key.maskedKey}
                      </code>
                    </TableCell>
                    <TableCell>{formatRelativeDate(key.createdAt)}</TableCell>
                    <TableCell>
                      {key.lastUsedAt ? formatRelativeDate(key.lastUsedAt) : 'Never'}
                    </TableCell>
                    <TableCell>
                      {key.expiresAt ? formatDate(key.expiresAt) : 'Never'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleInitiateRevoke(key)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Create Key Dialog */}
      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create API Key</DialogTitle>
            <DialogDescription>
              Give your API key a name to help you identify it later.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="key-name">Key Name</Label>
              <Input
                id="key-name"
                placeholder="e.g., Production Server"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newKeyName.trim()) {
                    handleCreateKey()
                  }
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsCreateDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleCreateKey}
              disabled={!newKeyName.trim() || isCreating}
            >
              {isCreating ? 'Creating...' : 'Create Key'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New Key Display Dialog - IMPORTANT: Key shown only once */}
      <Dialog open={isKeyDialogOpen} onOpenChange={handleKeyDialogClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Check className="h-5 w-5 text-green-500" />
              API Key Created
            </DialogTitle>
            <DialogDescription>
              Copy your API key now. You won't be able to see it again!
            </DialogDescription>
          </DialogHeader>
          <div className="my-4">
            <div className="rounded-lg border bg-muted p-4">
              <code className="block break-all text-sm">{newlyCreatedKey}</code>
            </div>
            <Button
              variant="outline"
              className="mt-4 w-full"
              onClick={handleCopyKey}
            >
              {isCopied ? (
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
              <AlertTriangle className="h-5 w-5 text-yellow-500 shrink-0" />
              <div className="text-sm text-yellow-800 dark:text-yellow-200">
                <p className="font-medium">Important</p>
                <p>
                  Store this API key securely. It will not be shown again and
                  cannot be retrieved.
                </p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleKeyDialogClose}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke Key Dialog */}
      <AlertDialog
        open={keyToRevoke !== null && !showLastKeyWarning}
        onOpenChange={(open) => !open && setKeyToRevoke(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke API Key?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to revoke the API key "{keyToRevoke?.name}"?
              This action cannot be undone and any applications using this key
              will lose access.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRevoking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRevokeKey}
              disabled={isRevoking}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRevoking ? 'Revoking...' : 'Revoke Key'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Last Key Warning Dialog */}
      <AlertDialog
        open={showLastKeyWarning}
        onOpenChange={(open) => {
          if (!open) {
            setShowLastKeyWarning(false)
            setKeyToRevoke(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-yellow-600">
              <AlertTriangle className="h-5 w-5" />
              Warning: Last API Key
            </AlertDialogTitle>
            <AlertDialogDescription>
              This is your only API key. Revoking it will remove all
              programmatic access to the Otto API until you create a new key.
              <br />
              <br />
              Are you sure you want to proceed?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRevoking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRevokeKey}
              disabled={isRevoking}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRevoking ? 'Revoking...' : 'Revoke Anyway'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

// Helper to load preferences from localStorage
function loadPreferencesFromStorage(): UserPreferences {
  const defaultPrefs: UserPreferences = {
    darkMode: false,
    emailNotifications: true,
    pushNotifications: false,
  }

  const stored = localStorage.getItem(PREFERENCES_KEY)
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as UserPreferences
      return { ...defaultPrefs, ...parsed }
    } catch {
      // Ignore invalid JSON
    }
  }
  return defaultPrefs
}

// Preferences Tab Component
function PreferencesTab() {
  // Use lazy initialization to avoid setState in useEffect
  const [preferences, setPreferences] = useState<UserPreferences>(loadPreferencesFromStorage)

  // Apply dark mode on mount based on stored preference
  useEffect(() => {
    if (preferences.darkMode) {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Save preferences to localStorage
  const updatePreference = <K extends keyof UserPreferences>(
    key: K,
    value: UserPreferences[K]
  ) => {
    const newPreferences = { ...preferences, [key]: value }
    setPreferences(newPreferences)
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(newPreferences))

    // Apply dark mode immediately
    if (key === 'darkMode') {
      if (value) {
        document.documentElement.classList.add('dark')
      } else {
        document.documentElement.classList.remove('dark')
      }
    }
  }

  return (
    <div className="space-y-6">
      {/* Appearance */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Moon className="h-5 w-5" />
            Appearance
          </CardTitle>
          <CardDescription>
            Customize how Otto looks on your device
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="dark-mode" className="text-base">
                Dark Mode
              </Label>
              <p className="text-sm text-muted-foreground">
                Use a darker color scheme
              </p>
            </div>
            <Switch
              id="dark-mode"
              checked={preferences.darkMode}
              onCheckedChange={(checked) => updatePreference('darkMode', checked)}
            />
          </div>
        </CardContent>
      </Card>

      {/* Notifications */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5" />
            Notifications
          </CardTitle>
          <CardDescription>
            Choose how you want to be notified
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="email-notifications" className="text-base">
                Email Notifications
              </Label>
              <p className="text-sm text-muted-foreground">
                Receive email updates about run completions and errors
              </p>
            </div>
            <Switch
              id="email-notifications"
              checked={preferences.emailNotifications}
              onCheckedChange={(checked) =>
                updatePreference('emailNotifications', checked)
              }
            />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <Label htmlFor="push-notifications" className="text-base">
                Push Notifications
              </Label>
              <p className="text-sm text-muted-foreground">
                Receive browser notifications for important events
              </p>
            </div>
            <Switch
              id="push-notifications"
              checked={preferences.pushNotifications}
              onCheckedChange={(checked) =>
                updatePreference('pushNotifications', checked)
              }
            />
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

// Main Settings Page
export function SettingsPage() {
  const { hasOrg, orgName } = useOrgContext()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Settings</h1>
        <p className="mt-2 text-muted-foreground">
          Manage your account settings and preferences
          {hasOrg && orgName && ` for ${orgName}`}
        </p>
      </div>

      <Tabs defaultValue="profile" className="w-full">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="api-keys">API Keys</TabsTrigger>
          <TabsTrigger value="claude-auth">
            <Terminal className="h-4 w-4 mr-1" />
            Claude Auth
          </TabsTrigger>
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <ProfileTab />
        </TabsContent>

        <TabsContent value="api-keys">
          <ApiKeysTab />
        </TabsContent>

        <TabsContent value="claude-auth">
          <ClaudeAuthTab />
        </TabsContent>

        <TabsContent value="preferences">
          <PreferencesTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
