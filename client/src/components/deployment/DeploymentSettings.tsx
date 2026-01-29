/**
 * Deployment Settings Component
 * Main component for managing project deployment configuration
 */

import { useState, useEffect, useCallback } from 'react'
import { api } from '../../lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Switch } from '../ui/switch'
import { Label } from '../ui/label'
import { Skeleton } from '../ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import {
  Cloud,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  Settings2,
  Key,
  History,
  Layers,
} from 'lucide-react'
import { ProviderSelector } from './ProviderSelector'
import { EnvironmentManager } from './EnvironmentManager'
import { SecretsManager } from './SecretsManager'
import { DeploymentHistory } from './DeploymentHistory'
import { VercelSetupGuide } from './VercelSetupGuide'

// Types
export type DeploymentProviderType =
  | 'vercel'
  | 'railway'
  | 'supabase'
  | 'clerk'
  | 'aws_ecs'
  | 'aws_lambda'
  | 'aws_s3_cloudfront'
  | 'gcp_cloud_run'
  | 'gcp_firebase'
  | 'azure_app_service'
  | 'azure_static_web_apps'

export type ProviderPurpose = 'hosting' | 'database' | 'auth' | 'storage' | 'serverless' | 'payments'

export interface SelectedProviders {
  hosting?: string
  database?: string
  auth?: string
  storage?: string
  serverless?: string
  payments?: string
}

export type ProjectType = 'frontend' | 'backend' | 'fullstack' | 'static' | 'api'

export type EnvironmentType = 'development' | 'staging' | 'production'

export interface DeploymentProvider {
  id: string
  orgId: string
  provider: DeploymentProviderType
  name: string
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface ProjectDeployment {
  id: string
  projectId: string
  providerId: string | null
  projectType: ProjectType
  iacTool: 'terraform' | 'pulumi' | 'none'
  autoDeployOnMerge: boolean
  previewEnvironments: boolean
  buildCommand: string | null
  outputDirectory: string | null
  config: Record<string, unknown>
  createdAt: string
  updatedAt: string
  provider?: DeploymentProvider
}

export interface DeploymentEnvironment {
  id: string
  deploymentId: string
  type: EnvironmentType
  name: string
  url: string | null
  branch: string | null
  config: Record<string, unknown>
  displayOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

interface DeploymentSettingsProps {
  projectId: string
}

// PRD content interface for stack detection
interface PrdRecommendedProvider {
  provider: string
  purpose: ProviderPurpose
  tier: 'recommended' | 'suitable' | 'possible'
  pros: string[]
  cons: string[]
  estimatedMonthlyCost?: string
  setupComplexity: 'low' | 'medium' | 'high'
}

interface PrdContent {
  stack?: Record<string, string>
  deployment?: {
    projectType?: ProjectType
    detectedFrameworks?: string[]
    recommendedProviders?: PrdRecommendedProvider[]
    selectedProviders?: SelectedProviders
    requiredEnvVars?: Array<{
      key: string
      description: string
      required: boolean
      example?: string
    }>
  }
}

interface DetectedFromPrd {
  projectType: ProjectType
  frameworks: string[]
  recommendedProviders: PrdRecommendedProvider[]
  selectedProviders: SelectedProviders
  requiredEnvVars: Array<{ key: string; description: string; required: boolean; example?: string }>
}

/**
 * Detect project type and providers from PRD configuration
 */
function detectFromPrd(prd: PrdContent | null): DetectedFromPrd {
  const defaultResult: DetectedFromPrd = {
    projectType: 'fullstack',
    frameworks: [],
    recommendedProviders: [],
    selectedProviders: {},
    requiredEnvVars: [],
  }

  if (!prd) {
    return defaultResult
  }

  // If PRD already has deployment config, use it
  if (prd.deployment) {
    return {
      projectType: prd.deployment.projectType || defaultResult.projectType,
      frameworks: prd.deployment.detectedFrameworks || [],
      recommendedProviders: prd.deployment.recommendedProviders || [],
      selectedProviders: prd.deployment.selectedProviders || {},
      requiredEnvVars: prd.deployment.requiredEnvVars || [],
    }
  }

  // Fall back to detecting from stack
  const stack = prd.stack || {}
  const stackValues = Object.values(stack).map(v => v.toLowerCase())
  const stackKeys = Object.keys(stack).map(k => k.toLowerCase())
  const allStack = [...stackValues, ...stackKeys].join(' ')

  const frameworks: string[] = []

  // Detect frameworks
  const frameworkPatterns: Array<{ pattern: RegExp; name: string }> = [
    { pattern: /next\.?js/i, name: 'Next.js' },
    { pattern: /react/i, name: 'React' },
    { pattern: /vue/i, name: 'Vue' },
    { pattern: /angular/i, name: 'Angular' },
    { pattern: /svelte/i, name: 'Svelte' },
    { pattern: /remix/i, name: 'Remix' },
    { pattern: /nuxt/i, name: 'Nuxt' },
    { pattern: /express/i, name: 'Express' },
    { pattern: /fastify/i, name: 'Fastify' },
    { pattern: /nest\.?js/i, name: 'NestJS' },
    { pattern: /django/i, name: 'Django' },
    { pattern: /flask/i, name: 'Flask' },
    { pattern: /fastapi/i, name: 'FastAPI' },
    { pattern: /rails/i, name: 'Rails' },
    { pattern: /laravel/i, name: 'Laravel' },
    { pattern: /spring/i, name: 'Spring' },
    { pattern: /postgres|postgresql/i, name: 'PostgreSQL' },
    { pattern: /mysql/i, name: 'MySQL' },
    { pattern: /mongo/i, name: 'MongoDB' },
    { pattern: /redis/i, name: 'Redis' },
    { pattern: /supabase/i, name: 'Supabase' },
    { pattern: /firebase/i, name: 'Firebase' },
    { pattern: /tailwind/i, name: 'Tailwind' },
    { pattern: /clerk/i, name: 'Clerk' },
  ]

  for (const { pattern, name } of frameworkPatterns) {
    if (pattern.test(allStack)) {
      frameworks.push(name)
    }
  }

  // Determine project type based on stack
  const hasFrontend = stackKeys.includes('frontend') || /react|vue|angular|svelte/i.test(allStack)
  const hasBackend = stackKeys.includes('backend') || /express|fastify|nestjs|django|flask|rails|laravel|spring/i.test(allStack)
  const hasDatabase = stackKeys.includes('database') || /postgres|mysql|mongo|supabase|firebase/i.test(allStack)
  const isFullstack = /next\.?js|remix|nuxt/i.test(allStack)
  const isStatic = /gatsby|hugo|jekyll|static/i.test(allStack) && !hasBackend
  const isApiOnly = hasBackend && !hasFrontend && !isFullstack

  let projectType: ProjectType = 'fullstack'

  if (isFullstack) {
    projectType = 'fullstack'
  } else if (isStatic) {
    projectType = 'static'
  } else if (isApiOnly) {
    projectType = hasDatabase ? 'backend' : 'api'
  } else if (hasFrontend && !hasBackend) {
    projectType = 'frontend'
  } else if (hasBackend && !hasFrontend) {
    projectType = hasDatabase ? 'backend' : 'api'
  } else if (hasFrontend && hasBackend) {
    projectType = 'fullstack'
  }

  // Detect selected providers from stack
  const selectedProviders: SelectedProviders = {}

  // Detect hosting provider
  if (/vercel/i.test(allStack)) {
    selectedProviders.hosting = 'vercel'
  } else if (/railway/i.test(allStack)) {
    selectedProviders.hosting = 'railway'
  } else if (/next\.?js|react|vue|angular|svelte/i.test(allStack)) {
    // Default to vercel for frontend frameworks
    selectedProviders.hosting = 'vercel'
  } else if (hasBackend) {
    // Default to railway for backend
    selectedProviders.hosting = 'railway'
  }

  // Detect database provider
  if (/supabase/i.test(allStack)) {
    selectedProviders.database = 'supabase'
  } else if (/firebase|firestore/i.test(allStack)) {
    selectedProviders.database = 'gcp_firebase'
  } else if (/railway/i.test(allStack) && hasDatabase) {
    selectedProviders.database = 'railway'
  } else if (/postgres|mysql|database/i.test(allStack)) {
    // Default to supabase for PostgreSQL
    selectedProviders.database = 'supabase'
  }

  // Detect auth provider
  if (/clerk/i.test(allStack)) {
    selectedProviders.auth = 'clerk'
  } else if (/supabase/i.test(allStack) && /auth/i.test(allStack)) {
    selectedProviders.auth = 'supabase'
  } else if (/firebase/i.test(allStack) && /auth/i.test(allStack)) {
    selectedProviders.auth = 'gcp_firebase'
  } else if (hasFrontend || isFullstack) {
    // Default to clerk for apps with frontend
    selectedProviders.auth = 'clerk'
  }

  // Detect storage provider
  if (/supabase/i.test(allStack) && /storage/i.test(allStack)) {
    selectedProviders.storage = 'supabase'
  } else if (/s3|cloudfront/i.test(allStack)) {
    selectedProviders.storage = 'aws_s3_cloudfront'
  } else if (/firebase/i.test(allStack) && /storage/i.test(allStack)) {
    selectedProviders.storage = 'gcp_firebase'
  }

  // Detect payments provider
  if (/stripe/i.test(allStack)) {
    selectedProviders.payments = 'stripe'
  }

  return { projectType, frameworks, recommendedProviders: [], selectedProviders, requiredEnvVars: [] }
}

// Loading skeleton
function DeploymentSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  )
}

// Provider display names, purposes, and icons
export const PROVIDER_INFO: Record<DeploymentProviderType, {
  name: string
  description: string
  color: string
  purposes: ProviderPurpose[]
}> = {
  vercel: { name: 'Vercel', description: 'Zero-config deployments for frontend apps', color: 'bg-black', purposes: ['hosting', 'serverless'] },
  railway: { name: 'Railway', description: 'Simple full-stack deployments with databases', color: 'bg-purple-600', purposes: ['hosting', 'database'] },
  supabase: { name: 'Supabase', description: 'Backend-as-a-service with PostgreSQL', color: 'bg-emerald-600', purposes: ['database', 'auth', 'storage'] },
  clerk: { name: 'Clerk', description: 'Modern authentication with great DX', color: 'bg-violet-600', purposes: ['auth'] },
  aws_ecs: { name: 'AWS ECS', description: 'Container orchestration at scale', color: 'bg-orange-500', purposes: ['hosting'] },
  aws_lambda: { name: 'AWS Lambda', description: 'Serverless functions', color: 'bg-orange-500', purposes: ['serverless'] },
  aws_s3_cloudfront: { name: 'AWS S3 + CloudFront', description: 'Static site hosting with CDN', color: 'bg-orange-500', purposes: ['hosting', 'storage'] },
  gcp_cloud_run: { name: 'GCP Cloud Run', description: 'Serverless containers', color: 'bg-blue-500', purposes: ['hosting'] },
  gcp_firebase: { name: 'GCP Firebase', description: 'Full-stack with Firestore', color: 'bg-amber-500', purposes: ['hosting', 'database', 'auth', 'storage'] },
  azure_app_service: { name: 'Azure App Service', description: 'Container hosting on Azure', color: 'bg-blue-600', purposes: ['hosting'] },
  azure_static_web_apps: { name: 'Azure Static Web Apps', description: 'Static sites with serverless API', color: 'bg-blue-600', purposes: ['hosting'] },
}

// Purpose display names
export const PURPOSE_INFO: Record<ProviderPurpose, { name: string; description: string; icon: string }> = {
  hosting: { name: 'Hosting', description: 'Deploy your application', icon: '🚀' },
  database: { name: 'Database', description: 'Data persistence', icon: '🗄️' },
  auth: { name: 'Authentication', description: 'User authentication', icon: '🔐' },
  storage: { name: 'Storage', description: 'File and media storage', icon: '📦' },
  serverless: { name: 'Serverless', description: 'Serverless functions', icon: '⚡' },
  payments: { name: 'Payments', description: 'Payment processing', icon: '💳' },
}

export function DeploymentSettings({ projectId }: DeploymentSettingsProps) {
  const [deployment, setDeployment] = useState<ProjectDeployment | null>(null)
  const [environments, setEnvironments] = useState<DeploymentEnvironment[]>([])
  const [providers, setProviders] = useState<DeploymentProvider[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [prdConfig, setPrdConfig] = useState<DetectedFromPrd | null>(null)

  // Fetch deployment config
  const fetchDeploymentConfig = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    let fetchedDeployment: ProjectDeployment | null = null

    try {
      // First, fetch PRD to detect project type and recommended providers
      try {
        const prdData = await api.get<{ prd: { content: PrdContent } }>(
          `/api/projects/${projectId}/prd`
        )
        const detected = detectFromPrd(prdData.prd?.content || null)
        setPrdConfig(detected)
      } catch (err) {
        console.error('Failed to fetch PRD for project type detection:', err)
        setPrdConfig({
          projectType: 'fullstack',
          frameworks: [],
          recommendedProviders: [],
          selectedProviders: {},
          requiredEnvVars: [],
        })
      }

      // Fetch deployment config
      try {
        const data = await api.get<{ deployment: ProjectDeployment }>(
          `/api/projects/${projectId}/deployment`
        )
        fetchedDeployment = data.deployment
        setDeployment(fetchedDeployment)
      } catch (err) {
        // 404 means no deployment configured yet - that's ok
        const apiError = err as { status?: number }
        if (apiError.status !== 404) {
          console.error('Failed to fetch deployment config:', err)
          // Don't throw - continue to try fetching providers
        }
        setDeployment(null)
      }

      // Fetch environments if deployment exists
      if (fetchedDeployment?.id) {
        try {
          const envData = await api.get<{ environments: DeploymentEnvironment[] }>(
            `/api/projects/${projectId}/deployment/environments`
          )
          setEnvironments(envData.environments)
        } catch (err) {
          console.error('Failed to fetch environments:', err)
          setEnvironments([])
        }
      } else {
        setEnvironments([])
      }

      // Fetch available providers (org-level)
      try {
        const providerData = await api.get<{ providers: DeploymentProvider[] }>(
          '/api/deployment-providers'
        )
        setProviders(providerData.providers)
      } catch (err) {
        console.error('Failed to fetch providers:', err)
        // Don't error out - show empty providers list
        setProviders([])
      }
    } catch (err) {
      console.error('Unexpected error in fetchDeploymentConfig:', err)
      setError('Failed to load deployment configuration')
    } finally {
      setIsLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    fetchDeploymentConfig()
  }, [fetchDeploymentConfig])

  // Update deployment config
  const handleUpdateDeployment = async (updates: Partial<ProjectDeployment>) => {
    setIsSaving(true)
    setError(null)
    try {
      if (deployment) {
        const result = await api.patch<{ deployment: ProjectDeployment }>(
          `/api/projects/${projectId}/deployment`,
          updates
        )
        setDeployment(result.deployment)
      } else {
        // Create new deployment config
        const result = await api.post<{ deployment: ProjectDeployment }>(
          `/api/projects/${projectId}/deployment`,
          {
            ...updates,
            projectType: updates.projectType || 'fullstack',
          }
        )
        setDeployment(result.deployment)
      }
    } catch (err) {
      console.error('Failed to update deployment:', err)
      setError('Failed to save deployment configuration')
    } finally {
      setIsSaving(false)
    }
  }

  // Toggle settings
  const handleToggleAutoDeployment = async (enabled: boolean) => {
    await handleUpdateDeployment({ autoDeployOnMerge: enabled })
  }

  const handleTogglePreviewEnvironments = async (enabled: boolean) => {
    await handleUpdateDeployment({ previewEnvironments: enabled })
  }

  if (isLoading) {
    return <DeploymentSkeleton />
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive flex items-center gap-2">
          <AlertTriangle className="h-5 w-5" />
          {error}
        </div>
      )}

      {/* Configuration Status Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cloud className="h-5 w-5" />
              <CardTitle>Deployment Configuration</CardTitle>
            </div>
            <div className="flex items-center gap-2">
              {deployment ? (
                <Badge variant="success" className="flex items-center gap-1">
                  <CheckCircle className="h-3 w-3" />
                  Configured
                </Badge>
              ) : (
                <Badge variant="secondary" className="flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  Not Configured
                </Badge>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={fetchDeploymentConfig}
                disabled={isLoading}
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>
          <CardDescription>
            Configure how your project is deployed to cloud providers
          </CardDescription>
        </CardHeader>
        <CardContent>
          {deployment && (
            <div className="space-y-4">
              {/* Provider Display */}
              {deployment.provider && (
                <div className="flex items-center gap-4 rounded-lg border p-4">
                  <div className={`rounded-lg p-2 ${PROVIDER_INFO[deployment.provider.provider]?.color || 'bg-gray-500'}`}>
                    <Cloud className="h-6 w-6 text-white" />
                  </div>
                  <div className="flex-1">
                    <h4 className="font-medium">
                      {PROVIDER_INFO[deployment.provider.provider]?.name || deployment.provider.provider}
                    </h4>
                    <p className="text-sm text-muted-foreground">
                      {PROVIDER_INFO[deployment.provider.provider]?.description}
                    </p>
                  </div>
                  <Badge variant="outline">{deployment.projectType}</Badge>
                </div>
              )}

              {/* Quick Settings */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-lg border p-4">
                  <div>
                    <Label className="font-medium">Auto-deploy on merge</Label>
                    <p className="text-sm text-muted-foreground">
                      Automatically deploy when code is merged to main
                    </p>
                  </div>
                  <Switch
                    checked={deployment.autoDeployOnMerge}
                    onCheckedChange={handleToggleAutoDeployment}
                    disabled={isSaving}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border p-4">
                  <div>
                    <Label className="font-medium">Preview environments</Label>
                    <p className="text-sm text-muted-foreground">
                      Create preview URLs for pull requests
                    </p>
                  </div>
                  <Switch
                    checked={deployment.previewEnvironments}
                    onCheckedChange={handleTogglePreviewEnvironments}
                    disabled={isSaving}
                  />
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detailed Settings Tabs */}
      <Tabs defaultValue="provider" className="w-full">
        <TabsList className={`grid w-full ${deployment?.provider?.provider === 'vercel' ? 'grid-cols-5' : 'grid-cols-4'}`}>
          {deployment?.provider?.provider === 'vercel' && (
            <TabsTrigger value="setup" className="flex items-center gap-2">
              <Cloud className="h-4 w-4" />
              Setup Guide
            </TabsTrigger>
          )}
          <TabsTrigger value="provider" className="flex items-center gap-2">
            <Settings2 className="h-4 w-4" />
            Provider
          </TabsTrigger>
          <TabsTrigger value="environments" className="flex items-center gap-2">
            <Layers className="h-4 w-4" />
            Environments
          </TabsTrigger>
          <TabsTrigger value="secrets" className="flex items-center gap-2">
            <Key className="h-4 w-4" />
            Secrets
          </TabsTrigger>
          <TabsTrigger value="history" className="flex items-center gap-2">
            <History className="h-4 w-4" />
            History
          </TabsTrigger>
        </TabsList>

        {deployment?.provider?.provider === 'vercel' && (
          <TabsContent value="setup" className="mt-6">
            <VercelSetupGuide
              repoUrl={deployment.config?.repoUrl as string | undefined}
              projectName={deployment.config?.projectName as string | undefined}
              vercelProjectId={deployment.config?.vercelProjectId as string | undefined}
              deploymentConfig={deployment.config}
            />
          </TabsContent>
        )}

        <TabsContent value="provider" className="mt-6">
          <ProviderSelector
            projectId={projectId}
            deployment={deployment}
            providers={providers}
            prdConfig={prdConfig}
            onUpdate={handleUpdateDeployment}
            onProvidersChange={fetchDeploymentConfig}
          />
        </TabsContent>

        <TabsContent value="environments" className="mt-6">
          <EnvironmentManager
            projectId={projectId}
            deployment={deployment}
            environments={environments}
            onEnvironmentsChange={fetchDeploymentConfig}
          />
        </TabsContent>

        <TabsContent value="secrets" className="mt-6">
          <SecretsManager
            projectId={projectId}
            environments={environments}
            deployment={deployment}
          />
        </TabsContent>

        <TabsContent value="history" className="mt-6">
          <DeploymentHistory projectId={projectId} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
