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
  Loader2,
  Sparkles,
  Play,
  BookOpen,
  PartyPopper,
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

interface GenerationLog {
  timestamp: string
  message: string
  type: 'info' | 'progress' | 'error' | 'success'
}

interface GenerationLogsResponse {
  status: 'generating' | 'completed' | 'failed' | 'none'
  logs: GenerationLog[]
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
  /** If true, PRD generation is in progress (triggered by project creation) */
  isGeneratingPrd?: boolean
  /** Callback when PRD generation completes */
  onPrdGenerated?: () => void
  /** Callback to navigate to stories tab */
  onNavigateToStories?: () => void
  /** Callback to start a run */
  onStartRun?: () => void
}

export function PRDEditor({ projectId, isGeneratingPrd = false, onPrdGenerated, onNavigateToStories, onStartRun }: PRDEditorProps) {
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

  // PRD generation state
  const [isGenerating, setIsGenerating] = useState(false)
  const [generationStartTime, setGenerationStartTime] = useState<number | null>(null)
  const [generationTimedOut, setGenerationTimedOut] = useState(false)
  const [generationLogs, setGenerationLogs] = useState<GenerationLog[]>([])
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [showSuccessDialog, setShowSuccessDialog] = useState(false)
  const [generatedStoriesCount, setGeneratedStoriesCount] = useState(0)

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const autoSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const logContainerRef = useRef<HTMLDivElement | null>(null)
  const generationStartedRef = useRef(false)

  // Auto-save interval (5 seconds)
  const AUTO_SAVE_INTERVAL = 5000
  // Poll interval for checking PRD generation (2 seconds for faster log updates)
  const POLL_INTERVAL = 2000
  // Max time to wait for PRD generation (3 minutes)
  const MAX_GENERATION_TIME = 3 * 60 * 1000

  // Fetch current PRD
  const fetchPRD = useCallback(async (showLoading = true) => {
    if (showLoading) {
      setIsLoading(true)
    }
    setLoadError(null)
    try {
      const data = await api.get<PRDResponse>(`/api/projects/${projectId}/prd`)
      setPrd(data.prd)
      const contentStr = parseContent(data.prd.content)
      setOriginalContent(contentStr)
      setEditorContent(contentStr)
      // Extract stories count for success dialog
      if (data.stories && Array.isArray(data.stories)) {
        setGeneratedStoriesCount(data.stories.length)
      } else {
        // Try to extract from content
        try {
          const content = typeof data.prd.content === 'string'
            ? JSON.parse(data.prd.content)
            : data.prd.content
          if (content.stories && Array.isArray(content.stories)) {
            setGeneratedStoriesCount(content.stories.length)
          }
        } catch {
          // Ignore parse errors
        }
      }
      return true
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setPrd(null)
        setOriginalContent('')
        setEditorContent('')
        return false
      } else {
        console.error('Failed to fetch PRD:', err)
        setLoadError('Failed to load PRD')
        return false
      }
    } finally {
      if (showLoading) {
        setIsLoading(false)
      }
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

  // Fetch generation logs from backend
  const fetchGenerationLogs = useCallback(async () => {
    try {
      const data = await api.get<GenerationLogsResponse>(
        `/api/projects/${projectId}/generation-logs`
      )

      if (data.logs.length > 0) {
        setGenerationLogs(data.logs)
        // Auto-scroll to bottom of logs
        if (logContainerRef.current) {
          logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
        }
      }

      return data.status
    } catch (err) {
      console.error('Failed to fetch generation logs:', err)
      return 'none'
    }
  }, [projectId])

  // Trigger backend PRD generation
  const triggerBackendGeneration = useCallback(async () => {
    try {
      await api.post(`/api/projects/${projectId}/generate-prd`)
    } catch (err) {
      console.error('Failed to trigger PRD generation:', err)
      // Don't throw - we'll let the polling detect the failure
    }
  }, [projectId])

  // Start PRD generation and begin polling
  const startPrdGeneration = useCallback(() => {
    // Prevent multiple starts
    if (generationStartedRef.current) {
      return
    }
    generationStartedRef.current = true

    setIsGenerating(true)
    setGenerationTimedOut(false)
    setGenerationLogs([])
    setGenerationError(null)
    const startTime = Date.now()
    setGenerationStartTime(startTime)

    // Trigger backend generation (fire and forget - polling will track progress)
    void triggerBackendGeneration()

    // Start polling for PRD and logs
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current)
    }

    pollIntervalRef.current = setInterval(async () => {
      // Check for timeout
      const elapsed = Date.now() - startTime
      if (elapsed >= MAX_GENERATION_TIME) {
        // Timeout reached - stop polling and show error
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current)
          pollIntervalRef.current = null
        }
        setIsGenerating(false)
        setGenerationTimedOut(true)
        generationStartedRef.current = false // Allow retry
        return
      }

      // Fetch logs first
      const status = await fetchGenerationLogs()

      // Check if generation completed or failed
      if (status === 'completed') {
        // PRD should be ready, fetch it
        const found = await fetchPRD(false)
        if (found) {
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current)
            pollIntervalRef.current = null
          }
          setIsGenerating(false)
          setGenerationStartTime(null)
          generationStartedRef.current = false
          await fetchVersionHistory()
          // Show success dialog
          setShowSuccessDialog(true)
        }
      } else if (status === 'failed') {
        // Generation failed
        if (pollIntervalRef.current) {
          clearInterval(pollIntervalRef.current)
          pollIntervalRef.current = null
        }
        setIsGenerating(false)
        setGenerationError('PRD generation failed. Check the logs above for details.')
        generationStartedRef.current = false // Allow retry
      } else {
        // Still generating - also check if PRD exists (in case we missed the completion)
        const found = await fetchPRD(false)
        if (found) {
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current)
            pollIntervalRef.current = null
          }
          setIsGenerating(false)
          setGenerationStartTime(null)
          generationStartedRef.current = false
          await fetchVersionHistory()
          // Show success dialog
          setShowSuccessDialog(true)
        }
      }
    }, POLL_INTERVAL)
  }, [fetchPRD, fetchVersionHistory, fetchGenerationLogs, triggerBackendGeneration])

  // Initial fetch
  useEffect(() => {
    const init = async () => {
      const hasPrd = await fetchPRD()
      await fetchVersionHistory()

      // If no PRD exists and we were told generation is in progress, start polling
      if (!hasPrd && isGeneratingPrd) {
        startPrdGeneration()
      }
    }
    init()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Only run on mount

  // Start polling if generation was triggered from outside
  useEffect(() => {
    if (isGeneratingPrd && !prd && !isGenerating) {
      startPrdGeneration()
    }
  }, [isGeneratingPrd, prd, isGenerating, startPrdGeneration])

  // Notify parent when PRD is generated
  useEffect(() => {
    if (prd && onPrdGenerated) {
      onPrdGenerated()
    }
  }, [prd, onPrdGenerated])

  // Check for draft after initial load
  useEffect(() => {
    if (!isLoading && originalContent !== undefined) {
      checkForDraft()
    }
  }, [isLoading, originalContent, checkForDraft])

  // Timer update for generation elapsed time display
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!isGenerating) return

    const timer = setInterval(() => {
      setTick((t) => t + 1)
    }, 1000)

    return () => clearInterval(timer)
  }, [isGenerating])

  // Cleanup auto-save timeout and poll interval on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimeoutRef.current) {
        clearTimeout(autoSaveTimeoutRef.current)
      }
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current)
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
          <Button variant="outline" onClick={() => fetchPRD()} className="mt-4">
            Try Again
          </Button>
        </CardContent>
      </Card>
    )
  }

  // Helper to get icon for log type
  const getLogIcon = (type: GenerationLog['type'], isLast: boolean) => {
    if (type === 'success') {
      return <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-green-600 dark:text-green-400" />
    }
    if (type === 'error') {
      return <AlertCircle className="h-4 w-4 flex-shrink-0 text-destructive" />
    }
    if (isLast && type === 'progress') {
      return <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-primary" />
    }
    return <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-green-600 dark:text-green-400" />
  }

  // Helper to get text color for log type
  const getLogColor = (type: GenerationLog['type'], isLast: boolean) => {
    if (type === 'success') return 'text-green-600 dark:text-green-400'
    if (type === 'error') return 'text-destructive'
    if (isLast && type === 'progress') return 'text-primary'
    return 'text-green-600 dark:text-green-400'
  }

  // Generating state - show loading animation while PRD is being created by AI
  if (!prd && isGenerating && !isEditing) {
    const elapsedSeconds = generationStartTime
      ? Math.floor((Date.now() - generationStartTime) / 1000)
      : 0

    // Calculate progress based on logs (rough estimate)
    const progressPercent = generationLogs.length === 0
      ? Math.min((elapsedSeconds / 10) * 10, 10) // Start with 10% while waiting for logs
      : Math.min(10 + (generationLogs.length * 10), 95) // Progress based on log count, cap at 95%

    return (
      <Card className="border-primary/20 bg-primary/5">
        <CardContent className="py-8">
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              <div className="rounded-full bg-primary/10 p-4">
                <Sparkles className="h-12 w-12 text-primary animate-pulse" />
              </div>
              <div className="absolute -bottom-1 -right-1 rounded-full bg-background p-1">
                <Loader2 className="h-6 w-6 text-primary animate-spin" />
              </div>
            </div>
            <h3 className="mt-4 text-lg font-medium">Generating PRD with AI</h3>
            <p className="mt-2 text-muted-foreground max-w-md">
              Claude is analyzing your project and creating a comprehensive Product Requirements Document.
            </p>
          </div>

          {/* Progress and Log Section */}
          <div className="mt-6 mx-auto max-w-lg">
            {/* Progress bar */}
            <div className="mb-4">
              <div className="flex items-center justify-between text-sm text-muted-foreground mb-1">
                <span>Progress</span>
                <span>{Math.round(progressPercent)}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-primary transition-all duration-500 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Real log output */}
            <div
              ref={logContainerRef}
              className="rounded-lg border bg-background/50 p-4 font-mono text-sm max-h-64 overflow-y-auto"
            >
              <div className="space-y-2">
                {generationLogs.length === 0 ? (
                  <div className="flex items-center gap-2 text-primary">
                    <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin" />
                    <span>Waiting for generation to start...</span>
                  </div>
                ) : (
                  generationLogs.map((log, index) => {
                    const isLast = index === generationLogs.length - 1
                    return (
                      <div
                        key={`${log.timestamp}-${index}`}
                        className={`flex items-center gap-2 ${getLogColor(log.type, isLast)}`}
                      >
                        {getLogIcon(log.type, isLast)}
                        <span>{log.message}</span>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            {/* Elapsed time */}
            <div className="mt-4 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Clock className="h-4 w-4" />
              <span>
                {elapsedSeconds < 60
                  ? `${elapsedSeconds} seconds elapsed`
                  : `${Math.floor(elapsedSeconds / 60)}m ${elapsedSeconds % 60}s elapsed`}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  // Generation failed state
  if (!prd && generationError && !isEditing) {
    return (
      <Card className="border-destructive/20 bg-destructive/5">
        <CardContent className="py-8">
          <div className="flex flex-col items-center text-center">
            <div className="rounded-full bg-destructive/10 p-4">
              <AlertCircle className="h-12 w-12 text-destructive" />
            </div>
            <h3 className="mt-4 text-lg font-medium">PRD Generation Failed</h3>
            <p className="mt-2 text-muted-foreground max-w-md">{generationError}</p>
          </div>

          {/* Show logs if available */}
          {generationLogs.length > 0 && (
            <div className="mt-6 mx-auto max-w-lg">
              <div className="rounded-lg border bg-background/50 p-4 font-mono text-sm max-h-64 overflow-y-auto">
                <div className="space-y-2">
                  {generationLogs.map((log, index) => (
                    <div
                      key={`${log.timestamp}-${index}`}
                      className={`flex items-center gap-2 ${
                        log.type === 'error'
                          ? 'text-destructive'
                          : log.type === 'success'
                            ? 'text-green-600 dark:text-green-400'
                            : 'text-muted-foreground'
                      }`}
                    >
                      {log.type === 'error' ? (
                        <AlertCircle className="h-4 w-4 flex-shrink-0" />
                      ) : log.type === 'success' ? (
                        <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
                      ) : (
                        <Clock className="h-4 w-4 flex-shrink-0" />
                      )}
                      <span>{log.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="mt-6 flex justify-center gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setGenerationError(null)
                setGenerationLogs([])
                generationStartedRef.current = false // Reset to allow retry
                startPrdGeneration()
              }}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Retry Generation
            </Button>
            <Button variant="secondary" onClick={() => setIsEditing(true)}>
              <Edit3 className="mr-2 h-4 w-4" />
              Create Manually
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  // Timeout state - PRD generation took too long
  if (!prd && generationTimedOut && !isEditing) {
    return (
      <Card className="border-destructive/20 bg-destructive/5">
        <CardContent className="flex flex-col items-center py-12 text-center">
          <div className="rounded-full bg-destructive/10 p-4">
            <AlertCircle className="h-12 w-12 text-destructive" />
          </div>
          <h3 className="mt-4 text-lg font-medium">PRD Generation Failed</h3>
          <p className="mt-2 text-muted-foreground max-w-md">
            The PRD generation timed out. This usually happens when:
          </p>
          <ul className="mt-2 text-sm text-muted-foreground text-left list-disc list-inside space-y-1">
            <li>The ANTHROPIC_API_KEY is not configured on the server</li>
            <li>The Claude API is experiencing issues</li>
            <li>The request took longer than expected</li>
          </ul>
          <div className="mt-6 flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setGenerationTimedOut(false)
                generationStartedRef.current = false // Reset to allow retry
                startPrdGeneration()
              }}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Retry Generation
            </Button>
            <Button variant="secondary" onClick={() => setIsEditing(true)}>
              <Edit3 className="mr-2 h-4 w-4" />
              Create Manually
            </Button>
          </div>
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
          <div className="mt-4 flex gap-2">
            <Button onClick={() => {
              generationStartedRef.current = false
              startPrdGeneration()
            }}>
              <Sparkles className="mr-2 h-4 w-4" />
              Generate with AI
            </Button>
            <Button variant="outline" onClick={enterEditMode}>
              <Edit3 className="mr-2 h-4 w-4" />
              Create Manually
            </Button>
          </div>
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

      {/* PRD Generation Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="rounded-full bg-green-100 p-2 dark:bg-green-900">
                <PartyPopper className="h-6 w-6 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <DialogTitle>PRD Generated Successfully!</DialogTitle>
                <DialogDescription>
                  {generatedStoriesCount > 0
                    ? `Your PRD has been created with ${generatedStoriesCount} user stories.`
                    : 'Your PRD has been created successfully.'}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="mt-4 space-y-3">
            <p className="text-sm text-muted-foreground">What would you like to do next?</p>
            <div className="flex flex-col gap-2">
              {onNavigateToStories && (
                <Button
                  variant="outline"
                  className="justify-start"
                  onClick={() => {
                    setShowSuccessDialog(false)
                    onNavigateToStories()
                  }}
                >
                  <BookOpen className="mr-2 h-4 w-4" />
                  Review Stories
                  <span className="ml-auto text-xs text-muted-foreground">
                    View and manage generated stories
                  </span>
                </Button>
              )}
              <Button
                variant="outline"
                className="justify-start"
                onClick={() => {
                  setShowSuccessDialog(false)
                  enterEditMode()
                }}
              >
                <Edit3 className="mr-2 h-4 w-4" />
                Edit PRD
                <span className="ml-auto text-xs text-muted-foreground">
                  Make changes to the generated PRD
                </span>
              </Button>
              {onStartRun && generatedStoriesCount > 0 && (
                <Button
                  className="justify-start"
                  onClick={() => {
                    setShowSuccessDialog(false)
                    onStartRun()
                  }}
                >
                  <Play className="mr-2 h-4 w-4" />
                  Start Building
                  <span className="ml-auto text-xs text-muted-foreground">
                    Begin implementing stories
                  </span>
                </Button>
              )}
            </div>
          </div>
          <DialogFooter className="mt-4">
            <Button variant="ghost" onClick={() => setShowSuccessDialog(false)}>
              Close
            </Button>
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
