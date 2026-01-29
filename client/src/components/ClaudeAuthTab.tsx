/**
 * Claude Authentication Tab
 * Allows users to authenticate Claude Code CLI through credential upload
 *
 * Flow:
 * 1. User runs `claude login` on their local machine
 * 2. Completes OAuth in browser
 * 3. Copies credentials from ~/.claude/.credentials.json
 * 4. Pastes credentials here to upload to Otto
 */

import { useState, useEffect, useCallback } from 'react'
import { useOrgContext } from '../hooks/useOrgContext'
import { api } from '../lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './ui/card'
import { Button } from './ui/button'
import { Badge } from './ui/badge'
import { Skeleton } from './ui/skeleton'
import { Textarea } from './ui/textarea'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Input } from './ui/input'
import { Label } from './ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs'
import {
  Terminal,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Trash2,
  Upload,
  Copy,
  Play,
  Loader2,
  Clock,
  Key,
} from 'lucide-react'

// Types
interface ClaudeCredentialStatus {
  connected: boolean
  expired?: boolean
  expiresInDays?: number
  connectedBy?: string
  connectedAt?: string
  expiresAt?: string
  lastUsedAt?: string
}

// Loading skeleton
function StatusSkeleton() {
  return (
    <div className="flex items-center justify-between">
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-5 w-48" />
      </div>
      <Skeleton className="h-9 w-40" />
    </div>
  )
}

// Format date for display
function formatDate(dateString: string | undefined): string {
  if (!dateString) return 'Unknown'
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// Code block with copy button
function CodeBlock({ children, onCopy }: { children: string; onCopy?: () => void }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    await navigator.clipboard.writeText(children)
    setCopied(true)
    onCopy?.()
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="relative group">
      <pre className="bg-muted rounded-md p-3 text-sm font-mono overflow-x-auto">
        {children}
      </pre>
      <Button
        size="sm"
        variant="ghost"
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
        onClick={handleCopy}
      >
        {copied ? <CheckCircle className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
      </Button>
    </div>
  )
}

export function ClaudeAuthTab() {
  const { orgId, hasOrg } = useOrgContext()

  const [status, setStatus] = useState<ClaudeCredentialStatus | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Upload dialog state
  const [showUploadDialog, setShowUploadDialog] = useState(false)
  const [credentialsJson, setCredentialsJson] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  // OAuth token state (simpler alternative)
  const [showTokenDialog, setShowTokenDialog] = useState(false)
  const [oauthToken, setOauthToken] = useState('')
  const [isUploadingToken, setIsUploadingToken] = useState(false)
  const [tokenError, setTokenError] = useState<string | null>(null)

  // Revoke dialog state
  const [showRevokeDialog, setShowRevokeDialog] = useState(false)
  const [isRevoking, setIsRevoking] = useState(false)

  // Test state
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)

  // Fetch status
  const fetchStatus = useCallback(async () => {
    if (!orgId) return

    setIsLoading(true)
    setError(null)

    try {
      const data = await api.get<ClaudeCredentialStatus>('/api/claude-auth/status')
      setStatus(data)
    } catch (err) {
      console.error('Failed to fetch Claude auth status:', err)
      setError('Failed to load authentication status')
    } finally {
      setIsLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    fetchStatus()
  }, [fetchStatus])

  // Handle OAuth token upload (simpler method)
  const handleTokenUpload = async () => {
    setIsUploadingToken(true)
    setTokenError(null)

    try {
      if (!oauthToken.trim() || oauthToken.trim().length < 20) {
        throw new Error('Invalid token. Please paste the complete OAuth token from `claude setup-token`')
      }

      const result = await api.post<{ success: boolean; resumedProjects?: number }>('/api/claude-auth/oauth-token', { token: oauthToken.trim() })

      setShowTokenDialog(false)
      setOauthToken('')
      await fetchStatus()

      if (result.resumedProjects && result.resumedProjects > 0) {
        setTestResult({
          success: true,
          message: `OAuth token saved! ${result.resumedProjects} paused project(s) have been automatically resumed.`
        })
      } else {
        setTestResult({
          success: true,
          message: 'OAuth token saved successfully!'
        })
      }
    } catch (err) {
      console.error('Failed to upload OAuth token:', err)
      setTokenError(err instanceof Error ? err.message : 'Failed to upload token')
    } finally {
      setIsUploadingToken(false)
    }
  }

  // Handle credential upload
  const handleUpload = async () => {
    setIsUploading(true)
    setUploadError(null)

    try {
      // Validate JSON
      let parsed
      try {
        parsed = JSON.parse(credentialsJson)
      } catch {
        throw new Error('Invalid JSON format. Please paste the exact contents of .credentials.json')
      }

      // Check for required structure
      if (!parsed.claudeAiOauth?.accessToken) {
        throw new Error('Invalid credentials format. Missing OAuth access token.')
      }

      const result = await api.post<{ success: boolean; resumedProjects?: number }>('/api/claude-auth/upload', { credentials: parsed })

      setShowUploadDialog(false)
      setCredentialsJson('')
      await fetchStatus()

      // Show success message with resumed projects info
      if (result.resumedProjects && result.resumedProjects > 0) {
        setTestResult({
          success: true,
          message: `Credentials uploaded successfully! ${result.resumedProjects} paused project(s) have been automatically resumed.`
        })
      }
    } catch (err) {
      console.error('Failed to upload credentials:', err)
      setUploadError(err instanceof Error ? err.message : 'Failed to upload credentials')
    } finally {
      setIsUploading(false)
    }
  }

  // Handle revoke
  const handleRevoke = async () => {
    setIsRevoking(true)
    setError(null)

    try {
      await api.delete('/api/claude-auth')
      setShowRevokeDialog(false)
      await fetchStatus()
    } catch (err) {
      console.error('Failed to revoke credentials:', err)
      setError('Failed to revoke credentials')
    } finally {
      setIsRevoking(false)
    }
  }

  // Handle test - runs in isolated container
  const handleTest = async () => {
    setIsTesting(true)
    setTestResult(null)

    try {
      const result = await api.post<{ success: boolean; message?: string; error?: string }>('/api/claude-auth/test', {})
      if (result.success) {
        setTestResult({ success: true, message: result.message || 'Connection successful!' })
      } else {
        setTestResult({ success: false, message: result.error || 'Test failed' })
      }
    } catch (err) {
      console.error('Failed to test credentials:', err)
      setTestResult({ success: false, message: 'Failed to test credentials' })
    } finally {
      setIsTesting(false)
    }
  }

  if (!hasOrg) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-8">
          <p className="text-muted-foreground">
            Please select an organization to manage Claude authentication.
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-5 w-5" />
            Claude Authentication
          </CardTitle>
          <CardDescription>
            Connect your Claude account to enable AI agent runs
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {error && (
            <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
              {error}
            </div>
          )}

          {/* Test result */}
          {testResult && (
            <div className={`rounded-lg border p-4 ${
              testResult.success
                ? 'border-green-500 bg-green-500/10 text-green-700 dark:text-green-400'
                : 'border-destructive bg-destructive/10 text-destructive'
            }`}>
              <div className="flex items-start gap-2">
                {testResult.success ? (
                  <CheckCircle className="h-5 w-5 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="h-5 w-5 shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="font-medium">{testResult.success ? 'Test Successful!' : 'Test Failed'}</p>
                  <p className="text-sm mt-1 opacity-90">{testResult.message}</p>
                </div>
              </div>
            </div>
          )}

          {/* Expiration Warning Banner */}
          {status?.expired && (
            <div className="rounded-lg border border-red-500 bg-red-500/10 p-4">
              <div className="flex items-start gap-3">
                <XCircle className="h-5 w-5 text-red-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-red-700 dark:text-red-400">
                    Credentials Expired
                  </p>
                  <p className="text-sm text-red-600 dark:text-red-300 mt-1">
                    Your Claude credentials have expired. Agent runs will fail until you upload fresh credentials.
                    Please run <code className="bg-red-500/20 px-1 rounded">claude login</code> and upload new credentials.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Expiring Soon Warning */}
          {!status?.expired && status?.expiresInDays !== undefined && status.expiresInDays <= 1 && status.expiresInDays >= 0 && (
            <div className="rounded-lg border border-yellow-500 bg-yellow-500/10 p-4">
              <div className="flex items-start gap-3">
                <Clock className="h-5 w-5 text-yellow-500 shrink-0 mt-0.5" />
                <div>
                  <p className="font-medium text-yellow-700 dark:text-yellow-400">
                    Credentials Expiring Soon
                  </p>
                  <p className="text-sm text-yellow-600 dark:text-yellow-300 mt-1">
                    Your Claude credentials will expire {status.expiresInDays === 0 ? 'today' : 'tomorrow'}.
                    Consider refreshing them by running <code className="bg-yellow-500/20 px-1 rounded">claude login</code> and uploading new credentials.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Status display */}
          {isLoading ? (
            <StatusSkeleton />
          ) : (
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Connection Status</p>
                <div className="flex items-center gap-2 mt-1">
                  {status?.expired ? (
                    <>
                      <XCircle className="h-5 w-5 text-red-500" />
                      <span className="font-medium text-red-600">Expired</span>
                      {status.expiresAt && (
                        <Badge variant="destructive" className="text-xs">
                          Expired {formatDate(status.expiresAt)}
                        </Badge>
                      )}
                    </>
                  ) : status?.connected ? (
                    <>
                      <CheckCircle className="h-5 w-5 text-green-500" />
                      <span className="font-medium">Connected</span>
                      {status.connectedAt && (
                        <Badge variant="secondary" className="text-xs">
                          {formatDate(status.connectedAt)}
                        </Badge>
                      )}
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 text-red-500" />
                      <span className="font-medium">Not Connected</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex gap-2">
                {status?.connected && !status.expired && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleTest}
                      disabled={isTesting}
                    >
                      {isTesting ? (
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                      ) : (
                        <Play className="h-4 w-4 mr-1" />
                      )}
                      {isTesting ? 'Testing...' : 'Test Connection'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowRevokeDialog(true)}
                      className="text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      Revoke
                    </Button>
                  </>
                )}
                <Button
                  onClick={() => setShowTokenDialog(true)}
                  variant={status?.expired ? 'default' : status?.connected ? 'outline' : 'default'}
                >
                  <Key className="h-4 w-4 mr-1" />
                  {status?.expired ? 'Enter OAuth Token' : status?.connected ? 'Update Token' : 'Enter OAuth Token'}
                </Button>
                <Button
                  onClick={() => setShowUploadDialog(true)}
                  variant="outline"
                >
                  <Upload className="h-4 w-4 mr-1" />
                  Upload JSON
                </Button>
              </div>
            </div>
          )}

          {/* Connection details */}
          {(status?.connected || status?.expired) && (
            <div className="rounded-lg border bg-muted/30 p-4 space-y-2">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">Last Used</p>
                  <p className="font-medium">
                    {status.lastUsedAt ? formatDate(status.lastUsedAt) : 'Never'}
                  </p>
                </div>
                {status.expiresAt && (
                  <div>
                    <p className="text-muted-foreground">
                      {status.expired ? 'Expired At' : 'Expires'}
                    </p>
                    <p className={`font-medium ${status.expired ? 'text-red-600' : status.expiresInDays !== undefined && status.expiresInDays <= 1 ? 'text-yellow-600' : ''}`}>
                      {formatDate(status.expiresAt)}
                      {!status.expired && status.expiresInDays !== undefined && (
                        <span className="text-muted-foreground font-normal ml-1">
                          ({status.expiresInDays === 0 ? 'today' : status.expiresInDays === 1 ? 'tomorrow' : `in ${status.expiresInDays} days`})
                        </span>
                      )}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Instructions */}
          <div className="rounded-lg border bg-muted/50 p-4">
            <div className="flex gap-2">
              <AlertTriangle className="h-5 w-5 text-yellow-500 shrink-0 mt-0.5" />
              <div className="text-sm space-y-3">
                <p className="font-medium">How to Connect Claude</p>

                <Tabs defaultValue="token" className="w-full">
                  <TabsList className="grid w-full grid-cols-2">
                    <TabsTrigger value="token">OAuth Token (Recommended)</TabsTrigger>
                    <TabsTrigger value="json">Full Credentials JSON</TabsTrigger>
                  </TabsList>

                  <TabsContent value="token" className="mt-3 space-y-2">
                    <p className="text-muted-foreground">
                      Use <code className="bg-muted px-1 rounded">claude setup-token</code> for longer-lasting tokens:
                    </p>
                    <ol className="list-decimal list-inside space-y-2 text-muted-foreground">
                      <li>
                        Install Claude CLI:
                        <CodeBlock>npm install -g @anthropic-ai/claude-code</CodeBlock>
                      </li>
                      <li>
                        Generate an OAuth token:
                        <CodeBlock>claude setup-token</CodeBlock>
                      </li>
                      <li>
                        Complete the OAuth flow in your browser
                      </li>
                      <li>
                        Copy the displayed token and click "Enter OAuth Token" above
                      </li>
                    </ol>
                  </TabsContent>

                  <TabsContent value="json" className="mt-3 space-y-2">
                    <p className="text-muted-foreground">
                      Alternative: Upload the full credentials JSON file:
                    </p>
                    <ol className="list-decimal list-inside space-y-2 text-muted-foreground">
                      <li>
                        Run <code className="bg-muted px-1 rounded">claude login</code>
                      </li>
                      <li>
                        Complete the OAuth flow in your browser
                      </li>
                      <li>
                        Copy the credentials file:
                        <CodeBlock>cat ~/.claude/.credentials.json</CodeBlock>
                        <p className="text-xs mt-1">
                          On Windows: <code className="bg-muted px-1 rounded">type %USERPROFILE%\.claude\.credentials.json</code>
                        </p>
                      </li>
                      <li>
                        Click "Upload JSON" above and paste the contents
                      </li>
                    </ol>
                  </TabsContent>
                </Tabs>

                <p className="text-muted-foreground mt-2">
                  Your credentials are encrypted and stored securely. Otto agents will use them
                  to authenticate with Claude AI.
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Upload Dialog */}
      <Dialog open={showUploadDialog} onOpenChange={setShowUploadDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Upload Claude Credentials</DialogTitle>
            <DialogDescription>
              Paste the contents of your <code>~/.claude/.credentials.json</code> file below.
              These credentials will be encrypted and used by Otto agents.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {uploadError && (
              <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-destructive text-sm">
                {uploadError}
              </div>
            )}

            <Textarea
              placeholder='{"claudeAiOauth":{"accessToken":"...","refreshToken":"...","expiresAt":...}}'
              value={credentialsJson}
              onChange={(e) => setCredentialsJson(e.target.value)}
              className="font-mono text-sm h-48"
            />

            <div className="flex items-start gap-2 text-xs text-muted-foreground">
              <AlertTriangle className="h-4 w-4 text-yellow-500 shrink-0 mt-0.5" />
              <p>
                Your credentials contain OAuth tokens that grant access to Claude AI.
                They will be encrypted before storage and never exposed in logs or UI.
                Tokens typically expire in 8-12 hours; you may need to re-authenticate periodically.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowUploadDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleUpload}
              disabled={!credentialsJson.trim() || isUploading}
            >
              {isUploading ? 'Uploading...' : 'Upload & Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Revoke confirmation dialog */}
      <AlertDialog open={showRevokeDialog} onOpenChange={setShowRevokeDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke Claude Credentials?</AlertDialogTitle>
            <AlertDialogDescription>
              This will disconnect Claude from this organization. All agent runs
              using Claude will fail until you upload new credentials. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRevoking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRevoke}
              disabled={isRevoking}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isRevoking ? 'Revoking...' : 'Revoke Credentials'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* OAuth Token Dialog (simpler method) */}
      <Dialog open={showTokenDialog} onOpenChange={setShowTokenDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="h-5 w-5" />
              Enter OAuth Token
            </DialogTitle>
            <DialogDescription>
              Paste the OAuth token from <code>claude setup-token</code>. This is the simpler method
              with longer-lasting tokens.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {tokenError && (
              <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-destructive text-sm">
                {tokenError}
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="oauth-token">OAuth Token</Label>
              <Input
                id="oauth-token"
                type="password"
                placeholder="Paste your OAuth token here..."
                value={oauthToken}
                onChange={(e) => setOauthToken(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="rounded-lg border bg-muted/50 p-3 space-y-2">
              <p className="text-sm font-medium">How to get the token:</p>
              <ol className="list-decimal list-inside space-y-1 text-sm text-muted-foreground">
                <li>Run <code className="bg-muted px-1 rounded">claude setup-token</code></li>
                <li>Complete the OAuth flow in your browser</li>
                <li>Copy the token that's displayed</li>
                <li>Paste it above</li>
              </ol>
            </div>

            <div className="flex items-start gap-2 text-xs text-muted-foreground">
              <AlertTriangle className="h-4 w-4 text-yellow-500 shrink-0 mt-0.5" />
              <p>
                This token will be encrypted before storage. It provides longer-lasting
                authentication compared to the full credentials JSON.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowTokenDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleTokenUpload}
              disabled={!oauthToken.trim() || isUploadingToken}
            >
              {isUploadingToken ? 'Saving...' : 'Save Token'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
