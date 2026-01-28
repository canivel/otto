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
