/**
 * PRD Editor Component
 * Full-featured PRD editor with Monaco editor, validation, version history, and auto-save
 */

import { useState, useEffect, useCallback, useRef } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import type * as monaco from 'monaco-editor'
import { api, ApiError } from '@/lib/api'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  FileText,
  Edit3,
  Save,
  X,
  AlertCircle,
  CheckCircle2,
  History,
  Clock,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Eye,
} from 'lucide-react'

// Types
interface PRD {
  id: string
  version: number
  content: string | Record<string, unknown>
  createdAt: string
  updatedAt: string
}

interface PRDVersion {
  id: string
  version: number
  createdAt: string
}

interface ValidationError {
  field: string
  message: string
}

interface PRDResponse {
  prd: PRD
  stories: unknown[]
}

interface PRDHistoryResponse {
  versions: PRDVersion[]
  total: number
}

// Local storage key for auto-save
const getAutoSaveKey = (projectId: string) => `prd-draft-${projectId}`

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

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function parseContent(content: string | Record<string, unknown>): string {
  if (typeof content === 'string') {
    // Try to parse and re-stringify for consistent formatting
    try {
      const parsed = JSON.parse(content)
      return JSON.stringify(parsed, null, 2)
    } catch {
      return content
    }
  }
  return JSON.stringify(content, null, 2)
}

// Component props
interface PRDEditorProps {
  projectId: string
}

export function PRDEditor({ projectId }: PRDEditorProps) {
  // State
  const [prd, setPrd] = useState<PRD | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [isEditing, setIsEditing] = useState(false)
  const [editorContent, setEditorContent] = useState('')
  const [originalContent, setOriginalContent] = useState('')

  const [isSaving, setIsSaving] = useState(false)
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>([])
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState(false)

  const [versions, setVersions] = useState<PRDVersion[]>([])
  const [isLoadingVersions, setIsLoadingVersions] = useState(false)
  const [showVersionHistory, setShowVersionHistory] = useState(false)
  const [viewingVersion, setViewingVersion] = useState<number | null>(null)
  const [viewVersionContent, setViewVersionContent] = useState<string | null>(null)
  const [isLoadingVersionContent, setIsLoadingVersionContent] = useState(false)

  const [hasDraft, setHasDraft] = useState(false)
  const [showRestoreDraftDialog, setShowRestoreDraftDialog] = useState(false)
  const [draftTimestamp, setDraftTimestamp] = useState<string | null>(null)

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const autoSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Auto-save interval (5 seconds)
  const AUTO_SAVE_INTERVAL = 5000

  // Fetch current PRD
  const fetchPRD = useCallback(async () => {
    setIsLoading(true)
    setLoadError(null)
    try {
      const data = await api.get<PRDResponse>(`/api/projects/${projectId}/prd`)
      setPrd(data.prd)
      const contentStr = parseContent(data.prd.content)
      setOriginalContent(contentStr)
      setEditorContent(contentStr)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setPrd(null)
        setOriginalContent('')
        setEditorContent('')
      } else {
        console.error('Failed to fetch PRD:', err)
        setLoadError('Failed to load PRD')
      }
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  // Fetch version history
  const fetchVersionHistory = useCallback(async () => {
    setIsLoadingVersions(true)
    try {
      const data = await api.get<PRDHistoryResponse>(
        `/api/projects/${projectId}/prd/history`
      )
      setVersions(data.versions)
    } catch (err) {
      console.error('Failed to fetch version history:', err)
    } finally {
      setIsLoadingVersions(false)
    }
  }, [projectId])

  // Load a specific version for viewing
  const loadVersionContent = useCallback(
    async (version: number) => {
      setIsLoadingVersionContent(true)
      try {
        const data = await api.get<PRDResponse>(
          `/api/projects/${projectId}/prd/${version}`
        )
        setViewVersionContent(parseContent(data.prd.content))
        setViewingVersion(version)
      } catch (err) {
        console.error('Failed to load version:', err)
      } finally {
        setIsLoadingVersionContent(false)
      }
    },
    [projectId]
  )

  // Check for saved draft
  const checkForDraft = useCallback(() => {
    try {
      const draftKey = getAutoSaveKey(projectId)
      const savedDraft = localStorage.getItem(draftKey)
      if (savedDraft) {
        const draft = JSON.parse(savedDraft)
        // Only show restore dialog if draft differs from current content
        if (draft.content && draft.content !== originalContent) {
          setHasDraft(true)
          setDraftTimestamp(draft.timestamp)
          setShowRestoreDraftDialog(true)
        }
      }
    } catch (err) {
      console.error('Failed to check for draft:', err)
    }
  }, [projectId, originalContent])

  // Save draft to localStorage
  const saveDraft = useCallback(
    (content: string) => {
      if (!isEditing) return
      try {
        const draftKey = getAutoSaveKey(projectId)
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            content,
            timestamp: new Date().toISOString(),
          })
        )
        setHasDraft(true)
      } catch (err) {
        console.error('Failed to save draft:', err)
      }
    },
    [projectId, isEditing]
  )

  // Clear draft from localStorage
  const clearDraft = useCallback(() => {
    try {
      localStorage.removeItem(getAutoSaveKey(projectId))
      setHasDraft(false)
      setDraftTimestamp(null)
    } catch (err) {
      console.error('Failed to clear draft:', err)
    }
  }, [projectId])

  // Restore draft
  const restoreDraft = useCallback(() => {
    try {
      const draftKey = getAutoSaveKey(projectId)
      const savedDraft = localStorage.getItem(draftKey)
      if (savedDraft) {
        const draft = JSON.parse(savedDraft)
        setEditorContent(draft.content)
        setIsEditing(true)
      }
    } catch (err) {
      console.error('Failed to restore draft:', err)
    }
    setShowRestoreDraftDialog(false)
  }, [projectId])

  // Discard draft
  const discardDraft = useCallback(() => {
    clearDraft()
    setShowRestoreDraftDialog(false)
  }, [clearDraft])

  // Handle editor mount
  const handleEditorMount: OnMount = (editor) => {
    editorRef.current = editor
  }

  // Handle editor content change
  const handleEditorChange = (value: string | undefined) => {
    if (value === undefined) return
    setEditorContent(value)
    setValidationErrors([])
    setSaveError(null)
    setSaveSuccess(false)

    // Auto-save with debounce
    if (autoSaveTimeoutRef.current) {
      clearTimeout(autoSaveTimeoutRef.current)
    }
    autoSaveTimeoutRef.current = setTimeout(() => {
      saveDraft(value)
    }, AUTO_SAVE_INTERVAL)
  }

  // Enter edit mode
  const enterEditMode = () => {
    setIsEditing(true)
    setValidationErrors([])
    setSaveError(null)
    setSaveSuccess(false)
    setViewingVersion(null)
    setViewVersionContent(null)
  }

  // Exit edit mode
  const exitEditMode = () => {
    setIsEditing(false)
    setEditorContent(originalContent)
    setValidationErrors([])
    setSaveError(null)
    setSaveSuccess(false)
    // Don't clear draft on cancel - keep it for potential restore
  }

  // Validate and save PRD
  const savePRD = async () => {
    setIsSaving(true)
    setValidationErrors([])
    setSaveError(null)
    setSaveSuccess(false)

    // First, validate JSON syntax
    let parsedContent: Record<string, unknown>
    try {
      parsedContent = JSON.parse(editorContent)
    } catch (err) {
      const error = err as Error
      setValidationErrors([
        { field: 'json', message: `Invalid JSON syntax: ${error.message}` },
      ])
      setIsSaving(false)
      return
    }

    // Send to backend for validation and save
    try {
      const data = await api.post<PRDResponse>(
        `/api/projects/${projectId}/prd`,
        parsedContent
      )
      setPrd(data.prd)
      const contentStr = parseContent(data.prd.content)
      setOriginalContent(contentStr)
      setEditorContent(contentStr)
      setSaveSuccess(true)
      setIsEditing(false)
      clearDraft()

      // Refresh version history
      await fetchVersionHistory()

      // Clear success message after 3 seconds
      setTimeout(() => setSaveSuccess(false), 3000)
    } catch (err) {
      if (err instanceof ApiError) {
        const errorData = err.data as { details?: ValidationError[]; message?: string }
        if (errorData?.details && Array.isArray(errorData.details)) {
          setValidationErrors(errorData.details)
        } else {
          setSaveError(errorData?.message || err.message)
        }
      } else {
        setSaveError('Failed to save PRD')
      }
    } finally {
      setIsSaving(false)
    }
  }

  // Load version into editor for editing
  const editVersion = (content: string) => {
    setEditorContent(content)
    setViewingVersion(null)
    setViewVersionContent(null)
    setIsEditing(true)
  }

  // Initial fetch
  useEffect(() => {
    fetchPRD()
    fetchVersionHistory()
  }, [fetchPRD, fetchVersionHistory])

  // Check for draft after initial load
  useEffect(() => {
    if (!isLoading && originalContent !== undefined) {
      checkForDraft()
    }
  }, [isLoading, originalContent, checkForDraft])

  // Cleanup auto-save timeout on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current)
      }
    }
  }, [])

  // Loading state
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

  // Error state
  if (loadError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center py-12 text-center">
          <AlertCircle className="h-12 w-12 text-destructive" />
          <h3 className="mt-4 text-lg font-medium">Failed to Load PRD</h3>
          <p className="mt-2 text-muted-foreground">{loadError}</p>
          <Button variant="outline" onClick={fetchPRD} className="mt-4">
            Try Again
          </Button>
        </CardContent>
      </Card>
    )
  }

  // Empty state (no PRD yet)
  if (!prd && !isEditing) {
    return (
      <Card className="border-dashed">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-muted p-4">
            <FileText className="h-12 w-12 text-muted-foreground" />
          </div>
          <h3 className="mt-4 text-lg font-medium">No PRD Yet</h3>
          <p className="mt-2 text-muted-foreground">
            Create a PRD to define the stories for this project.
          </p>
          <Button className="mt-4" onClick={enterEditMode}>
            <Edit3 className="mr-2 h-4 w-4" />
            Create PRD
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Restore Draft Dialog */}
      <Dialog open={showRestoreDraftDialog} onOpenChange={setShowRestoreDraftDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore Draft?</DialogTitle>
            <DialogDescription>
              You have an unsaved draft from{' '}
              {draftTimestamp ? formatDate(draftTimestamp) : 'earlier'}. Would you
              like to restore it?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={discardDraft}>
              Discard Draft
            </Button>
            <Button onClick={restoreDraft}>Restore Draft</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Success message */}
      {saveSuccess && (
        <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-200">
          <CheckCircle2 className="h-5 w-5" />
          <span>PRD saved successfully! Version {prd?.version} created.</span>
        </div>
      )}

      {/* Main Editor Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                Product Requirements Document
                {prd && <Badge variant="outline">v{prd.version}</Badge>}
                {isEditing && <Badge variant="secondary">Editing</Badge>}
                {hasDraft && !isEditing && (
                  <Badge variant="warning">Draft saved</Badge>
                )}
                {viewingVersion !== null && (
                  <Badge variant="secondary">
                    Viewing v{viewingVersion}
                  </Badge>
                )}
              </CardTitle>
              <CardDescription>
                {prd
                  ? `Updated ${formatRelativeTime(prd.updatedAt)}`
                  : 'Create a new PRD'}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              {!isEditing && viewingVersion === null && (
                <>
                  <Button variant="outline" onClick={enterEditMode}>
                    <Edit3 className="mr-2 h-4 w-4" />
                    Edit
                  </Button>
                  {hasDraft && (
                    <Button variant="outline" onClick={restoreDraft}>
                      <RotateCcw className="mr-2 h-4 w-4" />
                      Restore Draft
                    </Button>
                  )}
                </>
              )}
              {viewingVersion !== null && (
                <>
                  <Button
                    variant="outline"
                    onClick={() => editVersion(viewVersionContent || '')}
                  >
                    <Edit3 className="mr-2 h-4 w-4" />
                    Edit This Version
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setViewingVersion(null)
                      setViewVersionContent(null)
                    }}
                  >
                    <X className="mr-2 h-4 w-4" />
                    Close
                  </Button>
                </>
              )}
              {isEditing && (
                <>
                  <Button variant="ghost" onClick={exitEditMode}>
                    <X className="mr-2 h-4 w-4" />
                    Cancel
                  </Button>
                  <Button onClick={savePRD} disabled={isSaving}>
                    {isSaving ? (
                      <>
                        <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="mr-2 h-4 w-4" />
                        Save
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {/* Validation Errors */}
          {validationErrors.length > 0 && (
            <div className="mb-4 rounded-lg border border-destructive/50 bg-destructive/10 p-4">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-5 w-5 text-destructive" />
                <div className="flex-1">
                  <p className="font-medium text-destructive">
                    Validation Errors
                  </p>
                  <ul className="mt-2 space-y-1 text-sm text-destructive">
                    {validationErrors.map((error, index) => (
                      <li key={index}>
                        <code className="rounded bg-destructive/20 px-1">
                          {error.field}
                        </code>
                        : {error.message}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Save Error */}
          {saveError && (
            <div className="mb-4 rounded-lg border border-destructive/50 bg-destructive/10 p-4">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-5 w-5 text-destructive" />
                <span className="text-destructive">{saveError}</span>
              </div>
            </div>
          )}

          {/* Editor */}
          {isEditing || viewingVersion !== null ? (
            <div className="overflow-hidden rounded-lg border">
              <Editor
                height="500px"
                defaultLanguage="json"
                value={viewingVersion !== null ? viewVersionContent || '' : editorContent}
                onChange={viewingVersion !== null ? undefined : handleEditorChange}
                onMount={handleEditorMount}
                theme="vs-dark"
                options={{
                  minimap: { enabled: false },
                  fontSize: 14,
                  lineNumbers: 'on',
                  folding: true,
                  automaticLayout: true,
                  formatOnPaste: true,
                  formatOnType: true,
                  readOnly: viewingVersion !== null,
                  scrollBeyondLastLine: false,
                  wordWrap: 'on',
                }}
              />
            </div>
          ) : (
            // View mode
            <pre className="max-h-[600px] overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-4 text-sm font-mono">
              {originalContent || 'No content'}
            </pre>
          )}

          {/* Auto-save indicator */}
          {isEditing && hasDraft && (
            <p className="mt-2 text-xs text-muted-foreground">
              <Clock className="mr-1 inline h-3 w-3" />
              Draft auto-saved
            </p>
          )}
        </CardContent>
      </Card>

      {/* Version History Card */}
      {versions.length > 0 && (
        <Card>
          <CardHeader
            className="cursor-pointer"
            onClick={() => setShowVersionHistory(!showVersionHistory)}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5" />
                <CardTitle className="text-base">Version History</CardTitle>
                <Badge variant="outline">{versions.length} versions</Badge>
              </div>
              {showVersionHistory ? (
                <ChevronUp className="h-5 w-5" />
              ) : (
                <ChevronDown className="h-5 w-5" />
              )}
            </div>
          </CardHeader>
          {showVersionHistory && (
            <CardContent>
              {isLoadingVersions ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-12 w-full" />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {versions.map((version) => (
                    <div
                      key={version.id}
                      className={`flex items-center justify-between rounded-lg border p-3 ${
                        viewingVersion === version.version
                          ? 'border-primary bg-primary/5'
                          : ''
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Badge
                          variant={
                            prd?.version === version.version
                              ? 'default'
                              : 'outline'
                          }
                        >
                          v{version.version}
                        </Badge>
                        <div className="text-sm">
                          <p className="font-medium">
                            {prd?.version === version.version
                              ? 'Current version'
                              : `Version ${version.version}`}
                          </p>
                          <p className="text-muted-foreground">
                            Created {formatDate(version.createdAt)}
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isLoadingVersionContent}
                        onClick={() => {
                          if (viewingVersion === version.version) {
                            setViewingVersion(null)
                            setViewVersionContent(null)
                          } else {
                            loadVersionContent(version.version)
                          }
                        }}
                      >
                        {isLoadingVersionContent &&
                        viewingVersion === version.version ? (
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        ) : viewingVersion === version.version ? (
                          <>
                            <X className="mr-2 h-4 w-4" />
                            Close
                          </>
                        ) : (
                          <>
                            <Eye className="mr-2 h-4 w-4" />
                            View
                          </>
                        )}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          )}
        </Card>
      )}
    </div>
  )
}
