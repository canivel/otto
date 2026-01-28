/**
 * Project Type Detection Service
 * Analyzes project files to detect project type, frameworks, and provide deployment recommendations
 */

import { Octokit } from '@octokit/rest';
import type { ProjectType, DeploymentProviderType } from '../db/schema/index.js';

/**
 * Detected project information
 */
export interface DetectedProjectType {
  type: ProjectType;
  frameworks: string[];
  languages: string[];
  packageManager: 'npm' | 'yarn' | 'pnpm' | 'pip' | 'go' | 'cargo' | 'unknown';
  buildCommand?: string;
  outputDirectory?: string;
  installCommand?: string;
  confidence: number;
}

/**
 * Deployment provider recommendation
 */
export interface DeploymentRecommendation {
  provider: DeploymentProviderType;
  tier: 'recommended' | 'suitable' | 'possible';
  pros: string[];
  cons: string[];
  estimatedMonthlyCost?: string;
  setupComplexity: 'low' | 'medium' | 'high';
}

/**
 * File content from GitHub
 */
interface FileContent {
  name: string;
  content: string | null;
}

/**
 * Framework detection patterns
 */
const FRAMEWORK_PATTERNS: Record<string, { files: string[]; packageKeywords?: string[] }> = {
  // Frontend Frameworks
  'react': { files: [], packageKeywords: ['react', 'react-dom'] },
  'next.js': { files: ['next.config.js', 'next.config.mjs', 'next.config.ts'], packageKeywords: ['next'] },
  'vue': { files: ['vue.config.js'], packageKeywords: ['vue'] },
  'nuxt': { files: ['nuxt.config.js', 'nuxt.config.ts'], packageKeywords: ['nuxt'] },
  'angular': { files: ['angular.json'], packageKeywords: ['@angular/core'] },
  'svelte': { files: ['svelte.config.js'], packageKeywords: ['svelte'] },
  'sveltekit': { files: ['svelte.config.js'], packageKeywords: ['@sveltejs/kit'] },
  'remix': { files: ['remix.config.js'], packageKeywords: ['@remix-run/react'] },
  'astro': { files: ['astro.config.mjs', 'astro.config.js'], packageKeywords: ['astro'] },
  'gatsby': { files: ['gatsby-config.js'], packageKeywords: ['gatsby'] },
  'vite': { files: ['vite.config.js', 'vite.config.ts'], packageKeywords: ['vite'] },

  // CSS/Styling
  'tailwind': { files: ['tailwind.config.js', 'tailwind.config.ts'], packageKeywords: ['tailwindcss'] },
  'sass': { files: [], packageKeywords: ['sass', 'node-sass'] },

  // Backend Frameworks
  'express': { files: [], packageKeywords: ['express'] },
  'fastify': { files: [], packageKeywords: ['fastify'] },
  'nestjs': { files: ['nest-cli.json'], packageKeywords: ['@nestjs/core'] },
  'hono': { files: [], packageKeywords: ['hono'] },
  'koa': { files: [], packageKeywords: ['koa'] },

  // Python
  'django': { files: ['manage.py'], packageKeywords: ['django'] },
  'flask': { files: [], packageKeywords: ['flask'] },
  'fastapi': { files: [], packageKeywords: ['fastapi'] },

  // Go
  'gin': { files: [], packageKeywords: ['github.com/gin-gonic/gin'] },
  'fiber': { files: [], packageKeywords: ['github.com/gofiber/fiber'] },

  // Databases
  'prisma': { files: ['prisma/schema.prisma'], packageKeywords: ['prisma', '@prisma/client'] },
  'drizzle': { files: ['drizzle.config.ts'], packageKeywords: ['drizzle-orm'] },
  'supabase': { files: [], packageKeywords: ['@supabase/supabase-js'] },

  // Testing
  'jest': { files: ['jest.config.js', 'jest.config.ts'], packageKeywords: ['jest'] },
  'vitest': { files: ['vitest.config.js', 'vitest.config.ts'], packageKeywords: ['vitest'] },

  // Build Tools
  'typescript': { files: ['tsconfig.json'], packageKeywords: ['typescript'] },
  'webpack': { files: ['webpack.config.js'], packageKeywords: ['webpack'] },
  'esbuild': { files: [], packageKeywords: ['esbuild'] },
};

/**
 * Build command patterns by framework
 */
const BUILD_COMMANDS: Record<string, { build: string; output: string; install?: string }> = {
  'next.js': { build: 'npm run build', output: '.next', install: 'npm install' },
  'react': { build: 'npm run build', output: 'build', install: 'npm install' },
  'vite': { build: 'npm run build', output: 'dist', install: 'npm install' },
  'vue': { build: 'npm run build', output: 'dist', install: 'npm install' },
  'nuxt': { build: 'npm run build', output: '.output', install: 'npm install' },
  'angular': { build: 'npm run build', output: 'dist', install: 'npm install' },
  'svelte': { build: 'npm run build', output: 'build', install: 'npm install' },
  'sveltekit': { build: 'npm run build', output: '.svelte-kit', install: 'npm install' },
  'remix': { build: 'npm run build', output: 'build', install: 'npm install' },
  'astro': { build: 'npm run build', output: 'dist', install: 'npm install' },
  'gatsby': { build: 'npm run build', output: 'public', install: 'npm install' },
  'default': { build: 'npm run build', output: 'dist', install: 'npm install' },
};

/**
 * Detect project type from a GitHub repository
 */
export async function detectProjectType(
  repoOwner: string,
  repoName: string,
  branch: string = 'main',
  githubToken?: string
): Promise<DetectedProjectType> {
  const octokit = new Octokit({ auth: githubToken });

  // Fetch key files
  const files = await fetchKeyFiles(octokit, repoOwner, repoName, branch);

  // Analyze the files
  return analyzeProject(files);
}

/**
 * Detect project type from local file contents
 * Used when files are already available (e.g., during PRD generation)
 */
export function detectProjectTypeFromFiles(
  files: Record<string, string>
): DetectedProjectType {
  const fileContents: FileContent[] = Object.entries(files).map(([name, content]) => ({
    name,
    content,
  }));
  return analyzeProject(fileContents);
}

/**
 * Fetch key files from GitHub repository
 */
async function fetchKeyFiles(
  octokit: Octokit,
  owner: string,
  repo: string,
  branch: string
): Promise<FileContent[]> {
  const filesToFetch = [
    'package.json',
    'requirements.txt',
    'pyproject.toml',
    'go.mod',
    'Cargo.toml',
    'Dockerfile',
    'docker-compose.yml',
    'vercel.json',
    'next.config.js',
    'next.config.mjs',
    'next.config.ts',
    'tsconfig.json',
    'vite.config.js',
    'vite.config.ts',
    'nuxt.config.js',
    'nuxt.config.ts',
    'angular.json',
    'svelte.config.js',
    'astro.config.mjs',
    'remix.config.js',
    'nest-cli.json',
    'tailwind.config.js',
    'tailwind.config.ts',
    'prisma/schema.prisma',
  ];

  const files: FileContent[] = [];

  for (const path of filesToFetch) {
    try {
      const response = await octokit.repos.getContent({
        owner,
        repo,
        path,
        ref: branch,
      });

      if ('content' in response.data) {
        const content = Buffer.from(response.data.content, 'base64').toString('utf-8');
        files.push({ name: path, content });
      }
    } catch {
      // File doesn't exist, skip
      files.push({ name: path, content: null });
    }
  }

  return files;
}

/**
 * Analyze project files to determine type and frameworks
 */
function analyzeProject(files: FileContent[]): DetectedProjectType {
  const frameworks: string[] = [];
  const languages: string[] = [];
  let packageManager: DetectedProjectType['packageManager'] = 'unknown';
  let buildCommand: string | undefined;
  let outputDirectory: string | undefined;
  let installCommand: string | undefined;

  // Get file map for easy lookup
  const fileMap = new Map(files.map(f => [f.name, f.content]));

  // Parse package.json if exists
  const packageJsonContent = fileMap.get('package.json');
  let packageJson: Record<string, unknown> | null = null;

  if (packageJsonContent) {
    try {
      packageJson = JSON.parse(packageJsonContent);
      packageManager = 'npm';
      languages.push('javascript', 'typescript');

      // Check for pnpm or yarn
      if (fileMap.has('pnpm-lock.yaml')) {
        packageManager = 'pnpm';
      } else if (fileMap.has('yarn.lock')) {
        packageManager = 'yarn';
      }
    } catch {
      // Invalid package.json
    }
  }

  // Python detection
  if (fileMap.get('requirements.txt') || fileMap.get('pyproject.toml')) {
    packageManager = 'pip';
    languages.push('python');
  }

  // Go detection
  if (fileMap.get('go.mod')) {
    packageManager = 'go';
    languages.push('go');
  }

  // Rust detection
  if (fileMap.get('Cargo.toml')) {
    packageManager = 'cargo';
    languages.push('rust');
  }

  // Detect frameworks from files and package.json
  for (const [framework, patterns] of Object.entries(FRAMEWORK_PATTERNS)) {
    // Check for framework-specific files
    for (const file of patterns.files) {
      if (fileMap.get(file)) {
        frameworks.push(framework);
        break;
      }
    }

    // Check package.json dependencies
    if (packageJson && patterns.packageKeywords) {
      const deps = {
        ...(packageJson.dependencies as Record<string, string> || {}),
        ...(packageJson.devDependencies as Record<string, string> || {}),
      };

      for (const keyword of patterns.packageKeywords) {
        if (deps[keyword]) {
          if (!frameworks.includes(framework)) {
            frameworks.push(framework);
          }
          break;
        }
      }
    }
  }

  // Determine project type based on frameworks
  const type = determineProjectType(frameworks, fileMap);

  // Determine build configuration
  const primaryFramework = frameworks[0] || 'default';
  const buildConfig = BUILD_COMMANDS[primaryFramework] || BUILD_COMMANDS['default']!;

  buildCommand = buildConfig.build;
  outputDirectory = buildConfig.output;
  installCommand = buildConfig.install;

  // Adjust for package manager
  if (packageManager === 'pnpm') {
    buildCommand = buildCommand.replace('npm', 'pnpm');
    if (installCommand) {
      installCommand = installCommand.replace('npm install', 'pnpm install');
    }
  } else if (packageManager === 'yarn') {
    buildCommand = buildCommand.replace('npm run', 'yarn');
    if (installCommand) {
      installCommand = installCommand.replace('npm install', 'yarn install');
    }
  }

  // Calculate confidence
  const confidence = calculateConfidence(frameworks, files, packageJson);

  const result: DetectedProjectType = {
    type,
    frameworks,
    languages: [...new Set(languages)],
    packageManager,
    buildCommand,
    outputDirectory,
    confidence,
  };
  if (installCommand) {
    result.installCommand = installCommand;
  }
  return result;
}

/**
 * Determine project type based on detected frameworks
 */
function determineProjectType(frameworks: string[], fileMap: Map<string, string | null>): ProjectType {
  const frontendFrameworks = ['react', 'vue', 'angular', 'svelte', 'astro', 'gatsby'];
  const backendFrameworks = ['express', 'fastify', 'nestjs', 'hono', 'koa', 'django', 'flask', 'fastapi', 'gin', 'fiber'];
  const fullstackFrameworks = ['next.js', 'nuxt', 'sveltekit', 'remix'];

  // Check for fullstack first
  for (const fw of fullstackFrameworks) {
    if (frameworks.includes(fw)) {
      return 'fullstack';
    }
  }

  const hasFrontend = frameworks.some(fw => frontendFrameworks.includes(fw));
  const hasBackend = frameworks.some(fw => backendFrameworks.includes(fw));

  // Check for database/API indicators
  const hasDatabase = frameworks.includes('prisma') || frameworks.includes('drizzle') || frameworks.includes('supabase');
  const hasDockerfile = !!fileMap.get('Dockerfile');

  if (hasFrontend && (hasBackend || hasDatabase)) {
    return 'fullstack';
  }

  if (hasFrontend) {
    // Check if it's a static site
    if (frameworks.includes('astro') || frameworks.includes('gatsby')) {
      return 'static';
    }
    return 'frontend';
  }

  if (hasBackend || hasDatabase || hasDockerfile) {
    // Pure API if no frontend
    if (!hasFrontend && (frameworks.includes('fastapi') || frameworks.includes('gin') || frameworks.includes('hono'))) {
      return 'api';
    }
    return 'backend';
  }

  // Default to frontend if we have React/Vue etc without backend
  if (frameworks.length > 0) {
    return 'frontend';
  }

  return 'backend'; // Default assumption
}

/**
 * Calculate confidence score for detection
 */
function calculateConfidence(
  frameworks: string[],
  files: FileContent[],
  packageJson: Record<string, unknown> | null
): number {
  let confidence = 0;

  // Base confidence from package.json
  if (packageJson) {
    confidence += 30;
  }

  // Confidence from detected frameworks
  confidence += Math.min(frameworks.length * 15, 45);

  // Confidence from framework-specific config files
  const configFiles = files.filter(f =>
    f.content && (
      f.name.includes('config') ||
      f.name === 'tsconfig.json' ||
      f.name === 'Dockerfile'
    )
  );
  confidence += Math.min(configFiles.length * 5, 25);

  return Math.min(confidence, 100);
}

/**
 * Get deployment provider recommendations based on detected project type
 */
export function getProviderRecommendations(detected: DetectedProjectType): DeploymentRecommendation[] {
  const recommendations: DeploymentRecommendation[] = [];

  switch (detected.type) {
    case 'frontend':
    case 'static':
      recommendations.push(
        {
          provider: 'vercel',
          tier: 'recommended',
          pros: [
            'Zero-config deployment for most frameworks',
            'Instant global CDN',
            'Automatic HTTPS',
            'Preview deployments for every PR',
            'Edge functions support',
          ],
          cons: [
            'Vendor lock-in for advanced features',
            'Can get expensive at scale',
          ],
          estimatedMonthlyCost: 'Free - $20/mo',
          setupComplexity: 'low',
        },
        {
          provider: 'railway',
          tier: 'suitable',
          pros: [
            'Simple deployment experience',
            'Good developer experience',
            'Supports frontend and backend',
            'Preview environments',
          ],
          cons: [
            'Smaller ecosystem than Vercel',
            'Limited edge features',
          ],
          estimatedMonthlyCost: '$5+/mo',
          setupComplexity: 'low',
        },
        {
          provider: 'aws_s3_cloudfront',
          tier: 'possible',
          pros: [
            'Full control over infrastructure',
            'Very cost-effective at scale',
            'Global CDN with CloudFront',
          ],
          cons: [
            'Complex setup and IAM management',
            'Requires more maintenance',
            'No built-in preview deployments',
          ],
          estimatedMonthlyCost: '$1-10/mo',
          setupComplexity: 'high',
        },
        {
          provider: 'azure_static_web_apps',
          tier: 'suitable',
          pros: [
            'Free tier available',
            'Integrated with Azure DevOps',
            'API support with Azure Functions',
          ],
          cons: [
            'Azure ecosystem required',
            'Less flexible than alternatives',
          ],
          estimatedMonthlyCost: 'Free - $9/mo',
          setupComplexity: 'medium',
        }
      );
      break;

    case 'backend':
    case 'api':
      recommendations.push(
        {
          provider: 'railway',
          tier: 'recommended',
          pros: [
            'Simple deployment from Git',
            'Built-in database support (Postgres, Redis)',
            'Easy environment management',
            'Good for small to medium workloads',
          ],
          cons: [
            'Limited scaling options',
            'Can get expensive for high traffic',
          ],
          estimatedMonthlyCost: '$5-50/mo',
          setupComplexity: 'low',
        },
        {
          provider: 'aws_ecs',
          tier: 'suitable',
          pros: [
            'Full container orchestration',
            'Auto-scaling support',
            'Production-ready infrastructure',
            'Integrates with all AWS services',
          ],
          cons: [
            'Steep learning curve',
            'Complex setup and maintenance',
            'Requires IAM knowledge',
          ],
          estimatedMonthlyCost: '$20-200/mo',
          setupComplexity: 'high',
        },
        {
          provider: 'gcp_cloud_run',
          tier: 'suitable',
          pros: [
            'Serverless containers',
            'Auto-scaling to zero',
            'Pay per request',
            'Good for variable workloads',
          ],
          cons: [
            'Cold start latency',
            'GCP ecosystem lock-in',
          ],
          estimatedMonthlyCost: 'Pay-per-use',
          setupComplexity: 'medium',
        },
        {
          provider: 'aws_lambda',
          tier: 'possible',
          pros: [
            'True serverless (no server management)',
            'Scales automatically',
            'Very cost-effective for low traffic',
          ],
          cons: [
            'Cold starts',
            'Limited execution time (15 min)',
            'Requires code adaptation',
          ],
          estimatedMonthlyCost: 'Pay-per-use',
          setupComplexity: 'medium',
        },
        {
          provider: 'azure_app_service',
          tier: 'suitable',
          pros: [
            'Easy deployment from Git',
            'Multiple language support',
            'Built-in CI/CD',
            'Good monitoring',
          ],
          cons: [
            'Azure ecosystem required',
            'Can be expensive',
          ],
          estimatedMonthlyCost: '$13-70/mo',
          setupComplexity: 'medium',
        }
      );
      break;

    case 'fullstack':
      recommendations.push(
        {
          provider: 'vercel',
          tier: 'recommended',
          pros: [
            'Optimized for Next.js/Nuxt/Remix',
            'Edge and serverless functions',
            'Automatic API routes',
            'Preview deployments',
            'Global CDN',
          ],
          cons: [
            'Cost can scale quickly',
            'Limited for complex backends',
          ],
          estimatedMonthlyCost: 'Free - $20/mo',
          setupComplexity: 'low',
        },
        {
          provider: 'railway',
          tier: 'recommended',
          pros: [
            'Full-stack support in one platform',
            'Database included',
            'Simple configuration',
            'Good for monorepos',
          ],
          cons: [
            'Less optimized for edge',
            'Limited advanced features',
          ],
          estimatedMonthlyCost: '$5-100/mo',
          setupComplexity: 'low',
        },
        {
          provider: 'supabase',
          tier: 'suitable',
          pros: [
            'Complete backend-as-a-service',
            'Postgres database included',
            'Auth, storage, realtime built-in',
            'Good free tier',
          ],
          cons: [
            'Vendor lock-in',
            'Limited customization for complex apps',
          ],
          estimatedMonthlyCost: 'Free - $25/mo',
          setupComplexity: 'low',
        },
        {
          provider: 'gcp_firebase',
          tier: 'suitable',
          pros: [
            'Full Firebase ecosystem',
            'Realtime database',
            'Authentication built-in',
            'Good for mobile + web',
          ],
          cons: [
            'Google ecosystem lock-in',
            'Can be expensive at scale',
          ],
          estimatedMonthlyCost: 'Pay-per-use',
          setupComplexity: 'medium',
        },
        {
          provider: 'aws_ecs',
          tier: 'possible',
          pros: [
            'Enterprise-ready',
            'Full control',
            'Integrates with all AWS services',
          ],
          cons: [
            'Complex setup for fullstack',
            'Requires multiple services',
          ],
          estimatedMonthlyCost: '$50-500/mo',
          setupComplexity: 'high',
        }
      );
      break;
  }

  return recommendations;
}

/**
 * Get recommended provider for a project type
 */
export function getRecommendedProvider(detected: DetectedProjectType): DeploymentProviderType {
  const recommendations = getProviderRecommendations(detected);
  const recommended = recommendations.find(r => r.tier === 'recommended');
  return recommended?.provider || 'vercel';
}
