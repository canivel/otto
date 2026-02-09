import { useState, useCallback, useEffect } from 'react';
import { Bug, Plus, Loader2, AlertCircle, ArrowRight } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Project } from '@/stores/projectStore';

interface BugReport {
  id: string;
  title: string;
  description: string;
  errorLogs: string | null;
  reproSteps: string | null;
  severity: 'critical' | 'high' | 'medium' | 'low';
  status: 'new' | 'triaging' | 'triaged' | 'story_created' | 'resolved' | 'wont_fix';
  pmAnalysis: string | null;
  storyId: string | null;
  priority: number | null;
  createdAt: string;
}

interface BugReportsTabProps {
  project: Project;
}

const SEVERITY_COLORS: Record<string, string> = {
  critical: 'bg-red-500/10 text-red-600 dark:text-red-400',
  high: 'bg-orange-500/10 text-orange-600 dark:text-orange-400',
  medium: 'bg-yellow-500/10 text-yellow-600 dark:text-yellow-400',
  low: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
};

const STATUS_COLORS: Record<string, string> = {
  new: 'bg-gray-500/10 text-gray-600 dark:text-gray-400',
  triaging: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
  triaged: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
  story_created: 'bg-green-500/10 text-green-600 dark:text-green-400',
  resolved: 'bg-green-500/10 text-green-600 dark:text-green-400',
  wont_fix: 'bg-gray-500/10 text-gray-600 dark:text-gray-400',
};

export function BugReportsTab({ project }: BugReportsTabProps) {
  const [bugs, setBugs] = useState<BugReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // New bug form
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [errorLogs, setErrorLogs] = useState('');
  const [reproSteps, setReproSteps] = useState('');
  const [severity, setSeverity] = useState<'critical' | 'high' | 'medium' | 'low'>('medium');
  const [isSaving, setIsSaving] = useState(false);
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [creatingStoryId, setCreatingStoryId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fetchBugs = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await fetch(`/api/projects/${project.id}/bugs`);
      if (!response.ok) throw new Error('Failed to fetch bugs');
      const data = await response.json();
      setBugs(data.bugs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load bug reports');
    } finally {
      setIsLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    fetchBugs();
  }, [fetchBugs]);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setErrorLogs('');
    setReproSteps('');
    setSeverity('medium');
    setShowForm(false);
  };

  const handleSubmitBug = async () => {
    if (!title || !description) return;
    setIsSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${project.id}/bugs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          errorLogs: errorLogs || undefined,
          reproSteps: reproSteps || undefined,
          severity,
        }),
      });
      if (!response.ok) throw new Error('Failed to submit bug');
      resetForm();
      await fetchBugs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit bug');
    } finally {
      setIsSaving(false);
    }
  };

  // Quick submit: Triage + Auto-create story in one click
  const handleQuickSubmit = async () => {
    if (!title || !description) return;
    setQuickSubmitting(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const response = await fetch(`/api/projects/${project.id}/bugs/quick`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description,
          errorLogs: errorLogs || undefined,
          reproSteps: reproSteps || undefined,
          severity,
        }),
      });
      if (!response.ok) throw new Error('Failed to process bug');
      const data = await response.json();
      resetForm();
      setSuccessMessage(data.message);
      await fetchBugs();
      // Clear success message after 5 seconds
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process bug');
    } finally {
      setQuickSubmitting(false);
    }
  };

  const handleTriage = async (bugId: string) => {
    setTriagingId(bugId);
    try {
      const response = await fetch(`/api/projects/${project.id}/bugs/${bugId}/triage`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error('Failed to triage bug');
      await fetchBugs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to triage bug');
    } finally {
      setTriagingId(null);
    }
  };

  const handleCreateStory = async (bugId: string) => {
    setCreatingStoryId(bugId);
    try {
      const response = await fetch(`/api/projects/${project.id}/bugs/${bugId}/create-story`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error('Failed to create story');
      await fetchBugs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create story');
    } finally {
      setCreatingStoryId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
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
            <div className="mb-4 p-4 rounded-md border bg-muted/30 space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground">Title</label>
                <Input
                  placeholder="Brief description of the bug"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Description</label>
                <textarea
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  rows={3}
                  placeholder="What happened? What did you expect?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Error Logs (optional)</label>
                <textarea
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  rows={3}
                  placeholder="Paste any error output here..."
                  value={errorLogs}
                  onChange={(e) => setErrorLogs(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Reproduction Steps (optional)</label>
                <Input
                  placeholder="Steps to reproduce the issue"
                  value={reproSteps}
                  onChange={(e) => setReproSteps(e.target.value)}
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Severity</label>
                <div className="flex gap-2 mt-1">
                  {(['critical', 'high', 'medium', 'low'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverity(sev)}
                      className={`px-3 py-1 text-xs rounded-md border transition-colors ${
                        severity === sev
                          ? SEVERITY_COLORS[sev] + ' border-current font-medium'
                          : 'bg-muted/30 text-muted-foreground border-transparent hover:bg-muted/50'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Critical/High severity bugs will auto-create a story for immediate agent pickup.
                </p>
              </div>
              <div className="flex gap-2 pt-2 border-t">
                <Button
                  size="sm"
                  variant="default"
                  onClick={handleQuickSubmit}
                  disabled={quickSubmitting || isSaving || !title || !description}
                  className="bg-red-600 hover:bg-red-700"
                >
                  {quickSubmitting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Bug className="h-4 w-4 mr-1" />}
                  Quick Submit (Triage + Story)
                </Button>
                <Button size="sm" variant="outline" onClick={handleSubmitBug} disabled={isSaving || quickSubmitting || !title || !description}>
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
            <div className="text-center py-8 text-muted-foreground">
              <Bug className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">No bug reports yet.</p>
              <p className="text-xs mt-1">Report bugs and errors for PM agent triage.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {bugs.map((bug) => (
                <div key={bug.id} className="p-3 rounded-md border bg-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium">{bug.title}</span>
                        <span className={`text-xs px-1.5 py-0.5 rounded ${SEVERITY_COLORS[bug.severity] || ''}`}>
                          {bug.severity}
                        </span>
                        <span className={`text-xs px-1.5 py-0.5 rounded ${STATUS_COLORS[bug.status] || ''}`}>
                          {bug.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{bug.description}</p>
                      {bug.pmAnalysis && (
                        <p className="text-xs text-muted-foreground mt-1 italic">PM: {bug.pmAnalysis}</p>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {(bug.status === 'new') && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleTriage(bug.id)}
                          disabled={triagingId === bug.id}
                        >
                          {triagingId === bug.id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Triage'}
                        </Button>
                      )}
                      {bug.status === 'triaged' && (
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
                        <span className="text-xs text-green-600 dark:text-green-400 self-center">Story created</span>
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
  );
}
