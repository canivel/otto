/**
 * CLI API client utilities
 * Handles HTTP requests to the Otto Agent API with authentication
 */

import { getApiKey, getApiUrl, getOrgId } from './auth.js';

/**
 * Default API URL for local development
 */
const DEFAULT_API_URL = 'http://localhost:3000';

/**
 * Get the effective API URL (from env, config, or default)
 */
export function getEffectiveApiUrl(): string {
  const envUrl = process.env['OTTO_API_URL'];
  if (envUrl) {
    return envUrl;
  }
  const configUrl = getApiUrl();
  // If config URL is the production default but we're likely in dev, use localhost
  if (configUrl === 'https://api.otto.dev') {
    return DEFAULT_API_URL;
  }
  return configUrl;
}

/**
 * API error response
 */
export interface ApiError {
  error: string;
  message: string;
}

/**
 * API response wrapper
 */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError; status: number };

/**
 * Make an authenticated API request
 *
 * @param method - HTTP method
 * @param path - API path (without /api prefix)
 * @param body - Request body (for POST/PATCH/PUT)
 * @returns API result
 */
export async function apiRequest<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown
): Promise<ApiResult<T>> {
  const apiUrl = getEffectiveApiUrl();
  const apiKey = getApiKey();
  const orgId = getOrgId();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  if (orgId) {
    headers['x-org-id'] = orgId;
  }

  try {
    const response = await fetch(`${apiUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (response.ok) {
      const data = await response.json() as T;
      return { ok: true, data };
    }

    // Handle error response
    let error: ApiError;
    try {
      error = await response.json() as ApiError;
    } catch {
      error = {
        error: 'UnknownError',
        message: `Request failed with status ${response.status}`,
      };
    }

    return { ok: false, error, status: response.status };
  } catch (err) {
    // Network error or other fetch error
    return {
      ok: false,
      error: {
        error: 'NetworkError',
        message: err instanceof Error ? err.message : 'Network request failed',
      },
      status: 0,
    };
  }
}

/**
 * GET request helper
 */
export function get<T>(path: string): Promise<ApiResult<T>> {
  return apiRequest<T>('GET', path);
}

/**
 * POST request helper
 */
export function post<T>(path: string, body?: unknown): Promise<ApiResult<T>> {
  return apiRequest<T>('POST', path, body);
}

/**
 * PATCH request helper
 */
export function patch<T>(path: string, body?: unknown): Promise<ApiResult<T>> {
  return apiRequest<T>('PATCH', path, body);
}

/**
 * DELETE request helper
 */
export function del<T>(path: string): Promise<ApiResult<T>> {
  return apiRequest<T>('DELETE', path);
}
