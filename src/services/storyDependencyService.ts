/**
 * Story Dependency Service
 * Scans story titles and descriptions to detect external API/service dependencies
 * and returns the required secrets/credentials needed for execution.
 */

import type { Story } from '../db/schema/index.js';

/**
 * Represents an external dependency detected in a story
 */
export interface StoryDependency {
  type: 'api_key' | 'database' | 'oauth' | 'webhook' | 'storage';
  service: string;
  envVarName: string;
  description: string;
  detectedIn: 'title' | 'description' | 'both';
  testEndpoint?: string | undefined;
  testMethod?: 'GET' | 'POST' | undefined;
}

/**
 * Pattern definitions for detecting various service dependencies
 */
interface DependencyPattern {
  patterns: RegExp[];
  service: string;
  envVarName: string;
  type: StoryDependency['type'];
  description: string;
  testEndpoint?: string;
  testMethod?: 'GET' | 'POST';
}

const DEPENDENCY_PATTERNS: DependencyPattern[] = [
  // Weather APIs
  {
    patterns: [/\bweather\b/i, /\bforecast\b/i, /\bopenweather/i, /\bweatherapi\b/i, /\bmeteo\b/i],
    service: 'OpenWeatherMap',
    envVarName: 'OPENWEATHER_API_KEY',
    type: 'api_key',
    description: 'Weather data and forecasts',
    testEndpoint: 'https://api.openweathermap.org/data/2.5/weather?q=London&appid=',
    testMethod: 'GET',
  },
  // Maps & Geocoding
  {
    patterns: [/\bgoogle\s*maps?\b/i, /\bplaces?\s*api\b/i, /\bplaces?\s*autocomplete\b/i],
    service: 'Google Maps',
    envVarName: 'GOOGLE_MAPS_API_KEY',
    type: 'api_key',
    description: 'Maps, places, and location services',
    testEndpoint: 'https://maps.googleapis.com/maps/api/geocode/json?address=test&key=',
    testMethod: 'GET',
  },
  {
    patterns: [/\bgeocod/i, /\blocation\s*search\b/i, /\bcity\s*search\b/i, /\baddress\s*lookup\b/i],
    service: 'Geocoding API',
    envVarName: 'GEOCODING_API_KEY',
    type: 'api_key',
    description: 'Address and location geocoding',
  },
  {
    patterns: [/\bmapbox\b/i],
    service: 'Mapbox',
    envVarName: 'MAPBOX_ACCESS_TOKEN',
    type: 'api_key',
    description: 'Maps and navigation',
    testEndpoint: 'https://api.mapbox.com/geocoding/v5/mapbox.places/test.json?access_token=',
    testMethod: 'GET',
  },
  // Payment
  {
    patterns: [/\bstripe\b/i, /\bpayment\b/i, /\bcheckout\b/i, /\bbilling\b/i, /\bsubscription\b/i],
    service: 'Stripe',
    envVarName: 'STRIPE_SECRET_KEY',
    type: 'api_key',
    description: 'Payment processing',
    testEndpoint: 'https://api.stripe.com/v1/balance',
    testMethod: 'GET',
  },
  // Email
  {
    patterns: [/\bsendgrid\b/i],
    service: 'SendGrid',
    envVarName: 'SENDGRID_API_KEY',
    type: 'api_key',
    description: 'Email delivery service',
  },
  {
    patterns: [/\bmailgun\b/i],
    service: 'Mailgun',
    envVarName: 'MAILGUN_API_KEY',
    type: 'api_key',
    description: 'Email delivery service',
  },
  {
    patterns: [/\bresend\b/i],
    service: 'Resend',
    envVarName: 'RESEND_API_KEY',
    type: 'api_key',
    description: 'Email delivery service',
  },
  {
    patterns: [/\bemail\s*notif/i, /\bsend\s*email\b/i, /\bemail\s*service\b/i],
    service: 'Email Service',
    envVarName: 'EMAIL_API_KEY',
    type: 'api_key',
    description: 'Email sending functionality',
  },
  // SMS
  {
    patterns: [/\btwilio\b/i, /\bsms\b/i, /\btext\s*message\b/i],
    service: 'Twilio',
    envVarName: 'TWILIO_AUTH_TOKEN',
    type: 'api_key',
    description: 'SMS and messaging service',
  },
  // Authentication
  {
    patterns: [/\bauth0\b/i],
    service: 'Auth0',
    envVarName: 'AUTH0_CLIENT_SECRET',
    type: 'oauth',
    description: 'Authentication and authorization',
  },
  {
    patterns: [/\bclerk\b/i],
    service: 'Clerk',
    envVarName: 'CLERK_SECRET_KEY',
    type: 'oauth',
    description: 'User authentication',
  },
  {
    patterns: [/\bfirebase\s*auth\b/i],
    service: 'Firebase Auth',
    envVarName: 'FIREBASE_API_KEY',
    type: 'oauth',
    description: 'Firebase authentication',
  },
  {
    patterns: [/\bsupabase\s*auth\b/i],
    service: 'Supabase Auth',
    envVarName: 'SUPABASE_ANON_KEY',
    type: 'oauth',
    description: 'Supabase authentication',
  },
  // Databases (external/managed)
  {
    patterns: [/\bsupabase\b/i],
    service: 'Supabase',
    envVarName: 'SUPABASE_URL',
    type: 'database',
    description: 'Supabase backend services',
  },
  {
    patterns: [/\bplanetscale\b/i],
    service: 'PlanetScale',
    envVarName: 'DATABASE_URL',
    type: 'database',
    description: 'PlanetScale MySQL database',
  },
  {
    patterns: [/\bneon\b/i, /\bneon\s*postgres\b/i],
    service: 'Neon',
    envVarName: 'DATABASE_URL',
    type: 'database',
    description: 'Neon serverless Postgres',
  },
  {
    patterns: [/\bmongodb\s*atlas\b/i, /\bmongo\s*cloud\b/i],
    service: 'MongoDB Atlas',
    envVarName: 'MONGODB_URI',
    type: 'database',
    description: 'MongoDB Atlas cloud database',
  },
  {
    patterns: [/\bredis\s*cloud\b/i, /\bupstash\b/i],
    service: 'Redis Cloud',
    envVarName: 'REDIS_URL',
    type: 'database',
    description: 'Redis cloud database',
  },
  // Storage
  {
    patterns: [/\bs3\b/i, /\baws\s*s3\b/i, /\bs3\s*bucket\b/i],
    service: 'AWS S3',
    envVarName: 'AWS_SECRET_ACCESS_KEY',
    type: 'storage',
    description: 'AWS S3 file storage',
  },
  {
    patterns: [/\bcloudinary\b/i],
    service: 'Cloudinary',
    envVarName: 'CLOUDINARY_API_SECRET',
    type: 'storage',
    description: 'Image and video management',
  },
  {
    patterns: [/\buploadthing\b/i],
    service: 'UploadThing',
    envVarName: 'UPLOADTHING_SECRET',
    type: 'storage',
    description: 'File uploads for Next.js',
  },
  // AI/ML
  {
    patterns: [/\bopenai\b/i, /\bgpt\b/i, /\bchatgpt\b/i],
    service: 'OpenAI',
    envVarName: 'OPENAI_API_KEY',
    type: 'api_key',
    description: 'OpenAI API for AI/ML features',
    testEndpoint: 'https://api.openai.com/v1/models',
    testMethod: 'GET',
  },
  {
    patterns: [/\banthrop/i, /\bclaude\s*api\b/i],
    service: 'Anthropic',
    envVarName: 'ANTHROPIC_API_KEY',
    type: 'api_key',
    description: 'Anthropic Claude API',
  },
  // Analytics
  {
    patterns: [/\bsegment\b/i],
    service: 'Segment',
    envVarName: 'SEGMENT_WRITE_KEY',
    type: 'api_key',
    description: 'Analytics and data collection',
  },
  {
    patterns: [/\bmixpanel\b/i],
    service: 'Mixpanel',
    envVarName: 'MIXPANEL_TOKEN',
    type: 'api_key',
    description: 'Product analytics',
  },
  // Push Notifications
  {
    patterns: [/\bpush\s*notif/i, /\bfcm\b/i, /\bfirebase\s*cloud\s*messag/i],
    service: 'Firebase Cloud Messaging',
    envVarName: 'FCM_SERVER_KEY',
    type: 'api_key',
    description: 'Push notifications',
  },
  // Webhooks
  {
    patterns: [/\bwebhook\b/i, /\bslack\s*notif/i, /\bslack\s*integrat/i],
    service: 'Slack Webhook',
    envVarName: 'SLACK_WEBHOOK_URL',
    type: 'webhook',
    description: 'Slack notifications',
  },
  {
    patterns: [/\bdiscord\s*webhook\b/i, /\bdiscord\s*notif/i],
    service: 'Discord Webhook',
    envVarName: 'DISCORD_WEBHOOK_URL',
    type: 'webhook',
    description: 'Discord notifications',
  },
  // Social APIs
  {
    patterns: [/\btwitter\s*api\b/i, /\btweet\b/i],
    service: 'Twitter/X API',
    envVarName: 'TWITTER_API_KEY',
    type: 'api_key',
    description: 'Twitter/X integration',
  },
  {
    patterns: [/\bgithub\s*api\b/i],
    service: 'GitHub API',
    envVarName: 'GITHUB_TOKEN',
    type: 'api_key',
    description: 'GitHub API access',
  },
];

/**
 * Scan a story's title and description for external service dependencies
 */
export function scanStoryForDependencies(story: Story): StoryDependency[] {
  const dependencies: StoryDependency[] = [];
  const seenEnvVars = new Set<string>();

  const title = story.title ?? '';
  const description = story.description ?? '';

  for (const pattern of DEPENDENCY_PATTERNS) {
    // Check if any pattern matches
    const matchesTitle = pattern.patterns.some((p) => p.test(title));
    const matchesDescription = pattern.patterns.some((p) => p.test(description));

    if (matchesTitle || matchesDescription) {
      // Avoid duplicate env vars (e.g., if story mentions both "weather" and "forecast")
      if (seenEnvVars.has(pattern.envVarName)) {
        continue;
      }
      seenEnvVars.add(pattern.envVarName);

      let detectedIn: StoryDependency['detectedIn'] = 'description';
      if (matchesTitle && matchesDescription) {
        detectedIn = 'both';
      } else if (matchesTitle) {
        detectedIn = 'title';
      }

      dependencies.push({
        type: pattern.type,
        service: pattern.service,
        envVarName: pattern.envVarName,
        description: pattern.description,
        detectedIn,
        testEndpoint: pattern.testEndpoint,
        testMethod: pattern.testMethod,
      });
    }
  }

  return dependencies;
}

/**
 * Get a human-readable summary of story dependencies
 */
export function summarizeDependencies(dependencies: StoryDependency[]): string {
  if (dependencies.length === 0) {
    return 'No external service dependencies detected.';
  }

  const lines = dependencies.map(
    (d) => `- ${d.service} (${d.envVarName}): ${d.description}`
  );

  return `Detected ${dependencies.length} external service(s):\n${lines.join('\n')}`;
}

/**
 * Check if any dependencies require secrets that are commonly required
 */
export function hasApiKeyDependencies(story: Story): boolean {
  const deps = scanStoryForDependencies(story);
  return deps.some((d) => d.type === 'api_key');
}

/**
 * Get the env var names needed for a story
 */
export function getRequiredEnvVars(story: Story): string[] {
  const deps = scanStoryForDependencies(story);
  return deps.map((d) => d.envVarName);
}
