/**
 * API client for making authenticated requests to the backend
 * Automatically includes Authorization and x-org-id headers
 */

type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface ApiClientConfig {
  getToken: () => Promise<string | null>
  getOrgId: () => string | null
}

let config: ApiClientConfig | null = null

/**
 * Configure the API client with auth token and org ID getters
 */
export function configureApiClient(clientConfig: ApiClientConfig) {
  config = clientConfig
}

/**
 * Make an authenticated API request
 * Automatically includes Authorization and x-org-id headers
 */
export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: RequestMethod
    body?: unknown
    headers?: Record<string, string>
  } = {}
): Promise<T> {
  if (!config) {
    throw new Error('API client not configured. Call configureApiClient first.')
  }

  const { method = 'GET', body, headers = {} } = options

  const token = await config.getToken()
  const orgId = config.getOrgId()

  const requestHeaders: Record<string, string> = {
    ...headers,
  }

  if (token) {
    requestHeaders['Authorization'] = `Bearer ${token}`
  }

  if (orgId) {
    requestHeaders['x-org-id'] = orgId
  }

  if (body) {
    requestHeaders['Content-Type'] = 'application/json'
  }

  const response = await fetch(path, {
    method,
    headers: requestHeaders,
    body: body ? JSON.stringify(body) : undefined,
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}))
    const message = errorData.message || errorData.error || `Request failed with status ${response.status}`
    throw new ApiError(message, response.status, errorData)
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return undefined as T
  }

  return response.json()
}

/**
 * Custom error class for API errors
 */
export class ApiError extends Error {
  status: number
  data?: unknown

  constructor(message: string, status: number, data?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

/**
 * Convenience methods for common HTTP methods
 */
export const api = {
  get: <T = unknown>(path: string, headers?: Record<string, string>) =>
    apiRequest<T>(path, { method: 'GET', headers }),

  post: <T = unknown>(path: string, body?: unknown, headers?: Record<string, string>) =>
    apiRequest<T>(path, { method: 'POST', body, headers }),

  put: <T = unknown>(path: string, body?: unknown, headers?: Record<string, string>) =>
    apiRequest<T>(path, { method: 'PUT', body, headers }),

  patch: <T = unknown>(path: string, body?: unknown, headers?: Record<string, string>) =>
    apiRequest<T>(path, { method: 'PATCH', body, headers }),

  delete: <T = unknown>(path: string, headers?: Record<string, string>) =>
    apiRequest<T>(path, { method: 'DELETE', headers }),
}

// ============================================================================
// Active Runs API
// ============================================================================

/**
 * Active run information - shows which agent is working on which story
 */
export interface ActiveRun {
  runId: string
  storyId: string | null
  agent: string // LLM provider: 'claude' | 'openai'
  status: string
  startedAt: string | null
  lastHeartbeatAt: string | null
  podName: string | null
  // Specialized agent info
  agentId: string | null
  agentName: string | null // e.g., "Frontend Developer Agent"
  agentType: string | null // e.g., "frontend_developer"
  assignmentStatus: string | null // 'assigned' | 'working'
}

/**
 * Active agent assignment - shows which specialized agent is assigned to work
 */
export interface AgentAssignment {
  agentId: string
  agentName: string
  agentType: string
  storyId: string | null
  runId: string | null
  status: string
  startedAt: string | null
}

/**
 * Response from active runs endpoint
 */
export interface ActiveRunsResponse {
  runs: ActiveRun[]
  assignments: AgentAssignment[]
}

/**
 * Fetch currently running runs and agent assignments for a project
 */
export async function getActiveRuns(projectId: string): Promise<ActiveRunsResponse> {
  return api.get<ActiveRunsResponse>(
    `/api/projects/${encodeURIComponent(projectId)}/runs/active`
  )
}

// ============================================================================
// PM Questions API
// ============================================================================

/**
 * PM Question - represents a question from PM Agent requiring user input
 */
export interface PmQuestion {
  id: string
  projectId: string
  prdId: string | null
  storyId: string | null
  question: string
  questionType: 'secret' | 'config' | 'clarification' | 'approval'
  context: string | null
  secretKey: string | null
  status: 'pending' | 'answered' | 'skipped' | 'auto_resolved'
  isBlocking: boolean
  priority: number
  answer: string | null
  createdAt: string
  createdBy: string | null
}

/**
 * Fetch pending questions for a project
 */
export async function getProjectQuestions(projectId: string): Promise<PmQuestion[]> {
  const result = await api.get<{ questions: PmQuestion[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/questions`
  )
  return result.questions
}

/**
 * Answer a PM question
 */
export async function answerQuestion(
  projectId: string,
  questionId: string,
  answer: string
): Promise<void> {
  await api.post(
    `/api/projects/${encodeURIComponent(projectId)}/questions/${encodeURIComponent(questionId)}/answer`,
    { answer }
  )
}

// ============================================================================
// Project Secrets API
// ============================================================================

/**
 * Project secret metadata (values never exposed)
 */
export interface ProjectSecret {
  id: string
  key: string
  description: string | null
  isRequired: boolean
  source: string
  createdAt: string
  updatedAt: string
}

/**
 * Fetch project secrets metadata
 */
export async function getProjectSecrets(projectId: string): Promise<ProjectSecret[]> {
  const result = await api.get<{ secrets: ProjectSecret[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/secrets`
  )
  return result.secrets
}

/**
 * Set a project secret (create or update)
 */
export async function setProjectSecretApi(
  projectId: string,
  key: string,
  value: string,
  description?: string
): Promise<void> {
  await api.post(
    `/api/projects/${encodeURIComponent(projectId)}/secrets`,
    { key, value, description }
  )
}

/**
 * Delete a project secret
 */
export async function deleteProjectSecretApi(
  projectId: string,
  key: string
): Promise<void> {
  await api.delete(
    `/api/projects/${encodeURIComponent(projectId)}/secrets/${encodeURIComponent(key)}`
  )
}

// ============================================================================
// Story Management API
// ============================================================================

/**
 * Update a story's status (e.g., unblock a blocked story)
 */
export async function updateStoryStatus(
  projectId: string,
  storyId: string,
  status: 'open' | 'in_progress' | 'done' | 'blocked'
): Promise<void> {
  await api.patch(
    `/api/projects/${encodeURIComponent(projectId)}/stories/${encodeURIComponent(storyId)}`,
    { status }
  )
}
