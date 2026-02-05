/**
 * API Connectivity Service
 * Verifies that external APIs are reachable and credentials are valid
 * Used by PM Agent during evaluation to ensure integrations actually work
 */

import { getProjectSecret } from './projectSecretsService.js';
import { scanStoryForDependencies } from './storyDependencyService.js';
import type { Story } from '../db/schema/index.js';

/**
 * Result of a connectivity check for a single service
 */
export interface ConnectivityResult {
  service: string;
  envVarName: string;
  endpoint: string;
  status: 'healthy' | 'failed' | 'not_tested' | 'missing_credentials';
  statusCode?: number;
  error?: string;
  responseTimeMs?: number;
}

/**
 * Overall connectivity verification result
 */
export interface ConnectivityVerification {
  projectId: string;
  storyId: string;
  timestamp: Date;
  results: ConnectivityResult[];
  allHealthy: boolean;
  summary: string;
}

/**
 * Test endpoint configurations for various services
 */
interface ServiceTestConfig {
  service: string;
  envVarName: string;
  buildUrl: (apiKey: string) => string;
  method: 'GET' | 'POST';
  headers?: Record<string, string>;
  expectedStatus?: number[];
  validateResponse?: (body: unknown) => boolean;
}

const SERVICE_TEST_CONFIGS: ServiceTestConfig[] = [
  {
    service: 'OpenWeatherMap',
    envVarName: 'OPENWEATHER_API_KEY',
    buildUrl: (key) => `https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}`,
    method: 'GET',
    expectedStatus: [200],
  },
  {
    service: 'Google Maps',
    envVarName: 'GOOGLE_MAPS_API_KEY',
    buildUrl: (key) => `https://maps.googleapis.com/maps/api/geocode/json?address=test&key=${key}`,
    method: 'GET',
    expectedStatus: [200],
  },
  {
    service: 'Mapbox',
    envVarName: 'MAPBOX_ACCESS_TOKEN',
    buildUrl: (key) => `https://api.mapbox.com/geocoding/v5/mapbox.places/test.json?access_token=${key}`,
    method: 'GET',
    expectedStatus: [200],
  },
  {
    service: 'Stripe',
    envVarName: 'STRIPE_SECRET_KEY',
    buildUrl: () => 'https://api.stripe.com/v1/balance',
    method: 'GET',
    headers: { Authorization: 'Bearer {key}' },
    expectedStatus: [200],
  },
  {
    service: 'OpenAI',
    envVarName: 'OPENAI_API_KEY',
    buildUrl: () => 'https://api.openai.com/v1/models',
    method: 'GET',
    headers: { Authorization: 'Bearer {key}' },
    expectedStatus: [200],
  },
  {
    service: 'SendGrid',
    envVarName: 'SENDGRID_API_KEY',
    buildUrl: () => 'https://api.sendgrid.com/v3/scopes',
    method: 'GET',
    headers: { Authorization: 'Bearer {key}' },
    expectedStatus: [200],
  },
  {
    service: 'Resend',
    envVarName: 'RESEND_API_KEY',
    buildUrl: () => 'https://api.resend.com/domains',
    method: 'GET',
    headers: { Authorization: 'Bearer {key}' },
    expectedStatus: [200],
  },
];

/**
 * Test connectivity to a single service
 */
async function testServiceConnectivity(
  config: ServiceTestConfig,
  apiKey: string
): Promise<ConnectivityResult> {
  const startTime = Date.now();

  try {
    const url = config.buildUrl(apiKey);
    const headers: Record<string, string> = {
      'User-Agent': 'Otto-Agent/1.0',
    };

    // Build headers with API key if needed
    if (config.headers) {
      for (const [key, value] of Object.entries(config.headers)) {
        headers[key] = value.replace('{key}', apiKey);
      }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000); // 10 second timeout

    const response = await fetch(url, {
      method: config.method,
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeout);

    const responseTimeMs = Date.now() - startTime;
    const expectedStatuses = config.expectedStatus ?? [200];

    if (expectedStatuses.includes(response.status)) {
      return {
        service: config.service,
        envVarName: config.envVarName,
        endpoint: config.buildUrl('***'),
        status: 'healthy',
        statusCode: response.status,
        responseTimeMs,
      };
    } else {
      // API responded but with unexpected status
      let errorMessage = `HTTP ${response.status}`;
      try {
        const body = await response.text();
        if (body.length < 200) {
          errorMessage += `: ${body}`;
        }
      } catch {
        // Ignore body parsing errors
      }

      return {
        service: config.service,
        envVarName: config.envVarName,
        endpoint: config.buildUrl('***'),
        status: 'failed',
        statusCode: response.status,
        error: errorMessage,
        responseTimeMs,
      };
    }
  } catch (error) {
    const responseTimeMs = Date.now() - startTime;
    let errorMessage = 'Unknown error';

    if (error instanceof Error) {
      if (error.name === 'AbortError') {
        errorMessage = 'Request timeout (10s)';
      } else if (error.message.includes('ECONNREFUSED')) {
        errorMessage = 'Connection refused';
      } else if (error.message.includes('ENOTFOUND')) {
        errorMessage = 'DNS resolution failed';
      } else if (error.message.includes('certificate')) {
        errorMessage = 'TLS certificate error';
      } else {
        errorMessage = error.message;
      }
    }

    return {
      service: config.service,
      envVarName: config.envVarName,
      endpoint: config.buildUrl('***'),
      status: 'failed',
      error: errorMessage,
      responseTimeMs,
    };
  }
}

/**
 * Verify API connectivity for all dependencies in a story
 */
export async function verifyApiConnectivity(
  projectId: string,
  story: Story
): Promise<ConnectivityVerification> {
  const dependencies = scanStoryForDependencies(story);
  const results: ConnectivityResult[] = [];

  for (const dep of dependencies) {
    // Find test config for this service
    const testConfig = SERVICE_TEST_CONFIGS.find(
      (c) => c.envVarName === dep.envVarName
    );

    if (!testConfig) {
      // No test config available - check if credential exists at least
      const secret = await getProjectSecret(projectId, dep.envVarName);
      results.push({
        service: dep.service,
        envVarName: dep.envVarName,
        endpoint: 'N/A',
        status: secret ? 'not_tested' : 'missing_credentials',
        error: secret ? 'No test endpoint configured' : 'API key not configured',
      });
      continue;
    }

    // Get the API key
    const apiKey = await getProjectSecret(projectId, dep.envVarName);

    if (!apiKey) {
      results.push({
        service: dep.service,
        envVarName: dep.envVarName,
        endpoint: testConfig.buildUrl('***'),
        status: 'missing_credentials',
        error: `${dep.envVarName} not configured in project secrets`,
      });
      continue;
    }

    // Test connectivity
    const result = await testServiceConnectivity(testConfig, apiKey);
    results.push(result);
  }

  // Build summary
  const healthy = results.filter((r) => r.status === 'healthy').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  const missing = results.filter((r) => r.status === 'missing_credentials').length;
  const notTested = results.filter((r) => r.status === 'not_tested').length;

  let summary: string;
  if (results.length === 0) {
    summary = 'No external API dependencies detected.';
  } else if (failed > 0 || missing > 0) {
    summary = `API connectivity issues: ${failed} failed, ${missing} missing credentials, ${healthy} healthy.`;
  } else if (notTested > 0) {
    summary = `${healthy} APIs healthy, ${notTested} could not be tested (no test endpoint).`;
  } else {
    summary = `All ${healthy} API(s) are healthy and responding.`;
  }

  return {
    projectId,
    storyId: story.id,
    timestamp: new Date(),
    results,
    allHealthy: failed === 0 && missing === 0,
    summary,
  };
}

/**
 * Format connectivity results for inclusion in evaluation prompt
 */
export function formatConnectivityForPrompt(verification: ConnectivityVerification): string {
  if (verification.results.length === 0) {
    return 'No external API dependencies detected for this story.';
  }

  const lines: string[] = [];
  lines.push(`## API Connectivity Verification (${verification.timestamp.toISOString()})`);
  lines.push('');

  for (const result of verification.results) {
    const statusEmoji =
      result.status === 'healthy'
        ? '✅'
        : result.status === 'not_tested'
          ? '⚠️'
          : '❌';

    let line = `${statusEmoji} **${result.service}** (${result.envVarName}): ${result.status.toUpperCase()}`;

    if (result.responseTimeMs) {
      line += ` (${result.responseTimeMs}ms)`;
    }

    if (result.error) {
      line += `\n   Error: ${result.error}`;
    }

    lines.push(line);
  }

  lines.push('');
  lines.push(`**Summary:** ${verification.summary}`);

  if (!verification.allHealthy) {
    lines.push('');
    lines.push(
      '⚠️ **IMPORTANT:** One or more API integrations have issues. ' +
      'If the story requires these APIs, you should mark the outcome as "needs_revision" ' +
      'and include the API connectivity failure in your recommendations.'
    );
  }

  return lines.join('\n');
}

/**
 * Quick check if a story has any API dependencies that need verification
 */
export function storyNeedsConnectivityCheck(story: Story): boolean {
  const deps = scanStoryForDependencies(story);
  return deps.length > 0;
}
