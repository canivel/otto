import { useState, useCallback, useEffect } from 'react';
import { Key, Plus, Trash2, Loader2, Lock, AlertCircle } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { Project } from '@/stores/projectStore';

interface ProjectSecret {
  id: string;
  key: string;
  description: string | null;
  isRequired: boolean;
  source: string;
  createdAt: string;
  updatedAt: string;
}

interface SettingsTabProps {
  project: Project;
}

export function SettingsTab({ project }: SettingsTabProps) {
  const [secrets, setSecrets] = useState<ProjectSecret[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Add secret form
  const [showAdd, setShowAdd] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const fetchSecrets = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await fetch(`/api/projects/${project.id}/secrets`);
      if (!response.ok) throw new Error('Failed to fetch secrets');
      const data = await response.json();
      setSecrets(data.secrets);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load secrets');
    } finally {
      setIsLoading(false);
    }
  }, [project.id]);

  useEffect(() => {
    fetchSecrets();
  }, [fetchSecrets]);

  const handleAddSecret = async () => {
    if (!newKey || !newValue) return;
    setIsSaving(true);
    try {
      const response = await fetch(`/api/projects/${project.id}/secrets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: newKey.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
          value: newValue,
          description: newDescription || undefined,
        }),
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || 'Failed to save secret');
      }
      setNewKey('');
      setNewValue('');
      setNewDescription('');
      setShowAdd(false);
      await fetchSecrets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save secret');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSecret = async (key: string) => {
    try {
      const response = await fetch(`/api/projects/${project.id}/secrets/${key}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete secret');
      await fetchSecrets();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete secret');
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
      {/* Environment Variables */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <Key className="h-5 w-5 text-muted-foreground" />
            <CardTitle>Environment Variables</CardTitle>
          </div>
          <Button size="sm" onClick={() => setShowAdd(!showAdd)}>
            <Plus className="h-4 w-4 mr-1" />
            Add Secret
          </Button>
        </CardHeader>
        <CardContent>
          {error && (
            <div className="mb-4 p-3 rounded-md bg-destructive/10 text-destructive text-sm flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              {error}
            </div>
          )}

          {showAdd && (
            <div className="mb-4 p-4 rounded-md border bg-muted/30 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Key</label>
                  <Input
                    placeholder="OPENWEATHER_API_KEY"
                    value={newKey}
                    onChange={(e) => setNewKey(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))}
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-muted-foreground">Value</label>
                  <Input
                    type="password"
                    placeholder="Enter secret value"
                    value={newValue}
                    onChange={(e) => setNewValue(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Description (optional)</label>
                <Input
                  placeholder="What is this secret used for?"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={handleAddSecret} disabled={isSaving || !newKey || !newValue}>
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {secrets.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Lock className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">No environment variables configured.</p>
              <p className="text-xs mt-1">Add API keys and secrets needed by your project agents.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {secrets.map((secret) => (
                <div
                  key={secret.id}
                  className="flex items-center justify-between p-3 rounded-md border bg-card"
                >
                  <div className="flex items-center gap-3">
                    <Key className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <span className="font-mono text-sm font-medium">{secret.key}</span>
                      {secret.description && (
                        <p className="text-xs text-muted-foreground">{secret.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {secret.isRequired && (
                        <span className="text-xs bg-orange-500/10 text-orange-600 dark:text-orange-400 px-1.5 py-0.5 rounded">
                          required
                        </span>
                      )}
                      <span className="text-xs bg-muted px-1.5 py-0.5 rounded text-muted-foreground">
                        {secret.source}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-muted-foreground">••••••••</span>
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
            Secrets are encrypted (AES-256-GCM) and injected into agent pods as environment variables. They are never pushed to git.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
