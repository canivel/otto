/**
 * PRD Generation Log Service
 * Stores and retrieves logs for PRD generation in progress
 */

interface LogEntry {
  timestamp: Date;
  message: string;
  type: 'info' | 'progress' | 'error' | 'success';
}

interface GenerationStatus {
  projectId: string;
  status: 'generating' | 'completed' | 'failed';
  startedAt: Date;
  completedAt?: Date;
  logs: LogEntry[];
  error?: string;
}

// In-memory store for generation status (keyed by projectId)
const generationStore = new Map<string, GenerationStatus>();

// Cleanup old entries after 10 minutes
const CLEANUP_INTERVAL = 10 * 60 * 1000;

/**
 * Start tracking a PRD generation
 */
export function startGeneration(projectId: string): void {
  generationStore.set(projectId, {
    projectId,
    status: 'generating',
    startedAt: new Date(),
    logs: [
      {
        timestamp: new Date(),
        message: 'Starting PRD generation...',
        type: 'info',
      },
    ],
  });
}

/**
 * Add a log entry for a generation
 */
export function addLog(
  projectId: string,
  message: string,
  type: LogEntry['type'] = 'info'
): void {
  const status = generationStore.get(projectId);
  if (status) {
    status.logs.push({
      timestamp: new Date(),
      message,
      type,
    });
  }
}

/**
 * Mark generation as completed
 */
export function completeGeneration(projectId: string, storiesCount: number): void {
  const status = generationStore.get(projectId);
  if (status) {
    status.status = 'completed';
    status.completedAt = new Date();
    status.logs.push({
      timestamp: new Date(),
      message: `PRD generated successfully with ${storiesCount} stories`,
      type: 'success',
    });
  }
}

/**
 * Mark generation as failed
 */
export function failGeneration(projectId: string, error: string): void {
  const status = generationStore.get(projectId);
  if (status) {
    status.status = 'failed';
    status.completedAt = new Date();
    status.error = error;
    status.logs.push({
      timestamp: new Date(),
      message: `Generation failed: ${error}`,
      type: 'error',
    });
  }
}

/**
 * Get generation status and logs
 */
export function getGenerationStatus(projectId: string): GenerationStatus | null {
  return generationStore.get(projectId) || null;
}

/**
 * Get only new logs since a given timestamp
 */
export function getLogsSince(
  projectId: string,
  since?: Date
): { status: GenerationStatus['status']; logs: LogEntry[] } | null {
  const status = generationStore.get(projectId);
  if (!status) {
    return null;
  }

  const logs = since
    ? status.logs.filter((log) => log.timestamp > since)
    : status.logs;

  return {
    status: status.status,
    logs,
  };
}

/**
 * Clean up old generation entries
 */
export function cleanup(): void {
  const now = Date.now();
  for (const [projectId, status] of generationStore.entries()) {
    const age = now - status.startedAt.getTime();
    if (age > CLEANUP_INTERVAL) {
      generationStore.delete(projectId);
    }
  }
}

// Run cleanup periodically
setInterval(cleanup, CLEANUP_INTERVAL);
