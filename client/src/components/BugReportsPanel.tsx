/**
 * Bug Reports Panel
 * Submit and manage bug reports with PM Agent triage
 */

import { useState, useCallback, useEffect } from 'react'
import { Bug, Plus, Loader2, AlertCircle, ArrowRight, Zap } from 'lucide-react'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'

interface BugReport {
  id: string
  title: string
  description: string
  errorLogs: string | null
  reproSteps: string | null
  severity: 'critical' | 'high' | 'medium' | 'low'
  status: 'new' | 'triaging' | 'triaged' | 'story_created' | 'resolved' | 'wont_fix'
  pmAnalysis: string | null
  storyId: string | null
  priority: number | null
  createdAt: string
}

interface BugReportsPanelProps {
  projectId: string
}

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30',
  high: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/30',
  medium: 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 border-yellow-500/30',
  low: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30',
}

const STATUS_COLORS: Record<string, string> = {
  new: 'bg-gray-500/10 text-gray-600 dark:text-gray-400',
  triaging: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  triaged: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
  story_created: 'bg-green-500/10 text-green-600 dark:text-green-400',
  resolved: 'bg-green-500/10 text-green-600 dark:text-green-400',
  wont_fix: 'bg-gray-500/10 text-gray-600 dark:text-gray-400',
}

export function BugReportsPanel({ projectId }: BugReportsPanelProps) {
  const [bugs, setBugs] = useState<BugReport[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Form state
  const [showForm, setShowForm] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [errorLogs, setErrorLogs] = useState('')
  const [reproSteps, setReproSteps] = useState('')
  const [severity, setSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('medium')
  const [isSaving, setIsSaving] = useState(false)
  const [quickSubmitting, setQuickSubmitting] = useState(false)
  const [triagingId, setTriagingId] = useState<string | null>(null)
  const [creatingStoryId, setCreatingStoryId] = useState<string | null>(null)

  const fetchBugs = useCallback(async () => {
    try {
      setIsLoading(true)
      const data = await api.get<{ bugs: BugReport[] }>(`/api/projects/${projectId}/bugs`)
      setBugs(data.bugs)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bug reports')
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchBugs()
  }, [fetchBugs])

  const resetForm = () => {
    setTitle('')
    setDescription('')
    setErrorLogs('')
    setReproSteps('')
    setSeverity('medium')
    setShowForm(false)
  }

  const handleSubmitBug = async () => {
    if (!title || !description) return
    setIsSaving(true)
    setError(null)
    try {
      await api.post(`/api/projects/${projectId}/bugs`, {
        title,
        description,
        errorLogs: errorLogs || undefined,
        reproSteps: reproSteps || undefined,
        severity,
      })
      resetForm()
      await fetchBugs()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit bug')
    } finally {
      setIsSaving(false)
    }
  }

  // Quick submit: Triage + Auto-create story in one click
  const handleQuickSubmit = async () => {
    if (!title || !description) return
    setQuickSubmitting(true)
    setError(null)
    setSuccessMessage(null)
    try {
      const data = await api.post<{
        bug: BugReport
        story: { storyId: string } | null
        triaged: boolean
        storyCreated: boolean
        message: string
      }>(`/api/projects/${projectId}/bugs/quick`, {
        title,
        description,
        errorLogs: errorLogs || undefined,
        reproSteps: reproSteps || undefined,
        severity,
      })
      resetForm()
      setSuccessMessage(data.message)
      await fetchBugs()
      // Clear success message after 5 seconds
      setTimeout(() => setSuccessMessage(null), 5000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process bug')
    } finally {
      setQuickSubmitting(false)
    }
  }

  const handleTriage = async (bugId: string) => {
    setTriagingId(bugId)
    try {
      await api.post(`/api/projects/${projectId}/bugs/${bugId}/triage`)
      await fetchBugs()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to triage bug')
    } finally {
      setTriagingId(null)
    }
  }

  const handleCreateStory = async (bugId: string) => {
    setCreatingStoryId(bugId)
    try {
      await api.post(`/api/projects/${projectId}/bugs/${bugId}/create-story`)
      await fetchBugs()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create story')
    } finally {
      setCreatingStoryId(null)
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <Bug className="h-5 w-5 text-muted-foreground" />
            <CardTitle>Bug Reports</CardTitle>
          </div>
          <Button size="sm" onClick={() => setShowForm(!showForm)}>
            <Plus className="h-4 w-4 mr-1" />
            Report Bug
          </Button>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              {error}
            </div>
          )}

          {successMessage && (
            <div className="mb-4 p-3 rounded-md bg-green-500/10 text-green-600 dark:text-green-400 text-sm flex items-center gap-2">
              <Bug className="h-4 w-4" />
              {successMessage}
            </div>
          )}

          {/* New bug form */}
          {showForm && (
            <div className="mb-6 p-4 rounded-lg border bg-muted/30 space-y-4">
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Title *</label>
                <Input
                  placeholder="Brief description of the bug"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Description *</label>
                <Textarea
                  rows={3}
                  placeholder="What happened? What did you expect?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Error Logs (optional)</label>
                <Textarea
                  rows={3}
                  className="font-mono text-xs"
                  placeholder="Paste any error output here..."
                  value={errorLogs}
                  onChange={(e) => setErrorLogs(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1">Reproduction Steps (optional)</label>
                <Input
                  placeholder="Steps to reproduce the issue"
                  value={reproSteps}
                  onChange={(e) => setReproSteps(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-2">Severity</label>
                <div className="flex gap-2">
                  {(['critical', 'high', 'medium', 'low'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverity(sev)}
                      className={`px-3 py-1.5 text-xs rounded-md border transition-colors capitalize ${
                        severity === sev
                          ? SEVERITY_COLORS[sev] + ' font-medium'
                          : 'bg-muted/30 text-muted-foreground border-transparent hover:bg-muted/50'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Critical/High severity bugs will auto-create a story for immediate agent pickup.
                </p>
              </div>
              <div className="flex gap-2 pt-3 border-t">
                <Button
                  size="sm"
                  onClick={handleQuickSubmit}
                  disabled={quickSubmitting || isSaving || !title || !description}
                  className="bg-red-600 hover:bg-red-700"
                >
                  {quickSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-1" />
                  ) : (
                    <Zap className="h-4 w-4 mr-1" />
                  )}
                  Quick Submit (Triage + Story)
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleSubmitBug}
                  disabled={isSaving || quickSubmitting || !title || !description}
                >
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                  Submit Only
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {/* Bug list */}
          {bugs.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Bug className="h-12 w-12 mx-auto mb-3 opacity-40" />
              <p className="text-sm font-medium">No bug reports yet</p>
              <p className="text-xs mt-1">Report bugs and errors for PM agent triage and automatic fixing.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {bugs.map((bug) => (
                <div key={bug.id} className="p-4 rounded-lg border bg-card hover:bg-accent/5 transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium">{bug.title}</span>
                        <span className={`text-xs px-2 py-0.5 rounded-full capitalize ${SEVERITY_COLORS[bug.severity] || ''}`}>
                          {bug.severity}
                        </span>
                        <span className={`text-xs px-2 py-0.5 rounded-full ${STATUS_COLORS[bug.status] || ''}`}>
                          {bug.status.replace('_', ' ')}
                        </span>
                        {bug.priority && (
                          <span className="text-xs text-muted-foreground">
                            P{bug.priority}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{bug.description}</p>
                      {bug.pmAnalysis && (
                        <p className="text-xs text-muted-foreground mt-2 italic border-l-2 border-purple-500/50 pl-2">
                          PM Analysis: {bug.pmAnalysis}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      {bug.status === 'new' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleTriage(bug.id)}
                          disabled={triagingId === bug.id}
                        >
                          {triagingId === bug.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            'Triage'
                          )}
                        </Button>
                      )}
                      {bug.status === 'triaged' && !bug.storyId && (
                        <Button
                          size="sm"
                          onClick={() => handleCreateStory(bug.id)}
                          disabled={creatingStoryId === bug.id}
                        >
                          {creatingStoryId === bug.id ? (
                            <Loader2 className="h-4 w-4 animate-spin mr-1" />
                          ) : (
                            <ArrowRight className="h-4 w-4 mr-1" />
                          )}
                          Create Story
                        </Button>
                      )}
                      {bug.storyId && (
                        <span className="text-xs text-green-600 dark:text-green-400 self-center font-medium">
                          Story created
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
