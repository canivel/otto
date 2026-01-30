/**
 * Provider Selector Component
 * Allows users to select and configure deployment providers
 */

import { useState } from 'react'
import { toast } from 'sonner'
import { api } from '../../lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../ui/card'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Badge } from '../ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'
import {
  Cloud,
  Plus,
  Trash2,
  Check,
  AlertTriangle,
  ExternalLink,
  Eye,
  EyeOff,
} from 'lucide-react'
import {
  type DeploymentProvider,
  type ProjectDeployment,
  type DeploymentProviderType,
  type ProjectType,
  type ProviderPurpose,
  type SelectedProviders,
  PROVIDER_INFO,
  PURPOSE_INFO,
} from './DeploymentSettings'

// PRD configuration passed from parent
interface PrdConfig {
  projectType: ProjectType
  frameworks: string[]
  recommendedProviders: Array<{
    provider: string
    purpose: ProviderPurpose
    tier: 'recommended' | 'suitable' | 'possible'
    pros: string[]
    cons: string[]
    estimatedMonthlyCost?: string
    setupComplexity: 'low' | 'medium' | 'high'
  }>
  selectedProviders: SelectedProviders
  requiredEnvVars: Array<{
    key: string
    description: string
    required: boolean
    example?: string
  }>
}

// Environment variable hints - where to find each type of credential
const ENV_VAR_HINTS: Record<string, { provider: string; hint: string; url: string }> = {
  // Clerk
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: { provider: 'Clerk', hint: 'Find in Clerk Dashboard > API Keys', url: 'https://dashboard.clerk.com/last-active?path=api-keys' },
  CLERK_SECRET_KEY: { provider: 'Clerk', hint: 'Find in Clerk Dashboard > API Keys (Secret keys)', url: 'https://dashboard.clerk.com/last-active?path=api-keys' },
  CLERK_WEBHOOK_SECRET: { provider: 'Clerk', hint: 'Create a webhook in Clerk Dashboard > Webhooks', url: 'https://dashboard.clerk.com/last-active?path=webhooks' },

  // Supabase
  NEXT_PUBLIC_SUPABASE_URL: { provider: 'Supabase', hint: 'Find in Supabase Dashboard > Settings > API', url: 'https://app.supabase.com/project/_/settings/api' },
  NEXT_PUBLIC_SUPABASE_ANON_KEY: { provider: 'Supabase', hint: 'Find in Supabase Dashboard > Settings > API (anon public)', url: 'https://app.supabase.com/project/_/settings/api' },
  SUPABASE_SERVICE_ROLE_KEY: { provider: 'Supabase', hint: 'Find in Supabase Dashboard > Settings > API (service_role secret)', url: 'https://app.supabase.com/project/_/settings/api' },
  DATABASE_URL: { provider: 'Supabase/Railway', hint: 'Find in your database provider dashboard under connection strings', url: 'https://app.supabase.com/project/_/settings/database' },
  DIRECT_URL: { provider: 'Supabase', hint: 'Direct database connection URL (for migrations)', url: 'https://app.supabase.com/project/_/settings/database' },

  // Vercel
  VERCEL_TOKEN: { provider: 'Vercel', hint: 'Create token in Vercel Dashboard > Settings > Tokens', url: 'https://vercel.com/account/tokens' },
  VERCEL_ORG_ID: { provider: 'Vercel', hint: 'Find in Vercel Dashboard > Settings > General', url: 'https://vercel.com/account' },
  VERCEL_PROJECT_ID: { provider: 'Vercel', hint: 'Find in Vercel Project > Settings > General', url: 'https://vercel.com' },

  // Railway
  RAILWAY_TOKEN: { provider: 'Railway', hint: 'Create token in Railway Dashboard > Account Settings > Tokens', url: 'https://railway.app/account/tokens' },

  // AWS
  AWS_ACCESS_KEY_ID: { provider: 'AWS', hint: 'Create in AWS Console > IAM > Users > Security credentials', url: 'https://console.aws.amazon.com/iam/home#/users' },
  AWS_SECRET_ACCESS_KEY: { provider: 'AWS', hint: 'Shown once when creating access key in IAM', url: 'https://console.aws.amazon.com/iam/home#/users' },
  AWS_REGION: { provider: 'AWS', hint: 'e.g., us-east-1, eu-west-1', url: 'https://docs.aws.amazon.com/general/latest/gr/rande.html' },
  AWS_S3_BUCKET: { provider: 'AWS', hint: 'Create bucket in AWS Console > S3', url: 'https://s3.console.aws.amazon.com/s3/buckets' },

  // Firebase/GCP
  FIREBASE_API_KEY: { provider: 'Firebase', hint: 'Find in Firebase Console > Project Settings > General', url: 'https://console.firebase.google.com/project/_/settings/general' },
  FIREBASE_AUTH_DOMAIN: { provider: 'Firebase', hint: 'Find in Firebase Console > Project Settings > General', url: 'https://console.firebase.google.com/project/_/settings/general' },
  FIREBASE_PROJECT_ID: { provider: 'Firebase', hint: 'Find in Firebase Console > Project Settings > General', url: 'https://console.firebase.google.com/project/_/settings/general' },
  GOOGLE_CLIENT_ID: { provider: 'Google Cloud', hint: 'Create in Google Cloud Console > APIs & Services > Credentials', url: 'https://console.cloud.google.com/apis/credentials' },
  GOOGLE_CLIENT_SECRET: { provider: 'Google Cloud', hint: 'Shown when creating OAuth client ID', url: 'https://console.cloud.google.com/apis/credentials' },

  // Stripe
  STRIPE_SECRET_KEY: { provider: 'Stripe', hint: 'Find in Stripe Dashboard > Developers > API keys', url: 'https://dashboard.stripe.com/apikeys' },
  STRIPE_PUBLISHABLE_KEY: { provider: 'Stripe', hint: 'Find in Stripe Dashboard > Developers > API keys', url: 'https://dashboard.stripe.com/apikeys' },
  STRIPE_WEBHOOK_SECRET: { provider: 'Stripe', hint: 'Create webhook in Stripe Dashboard > Developers > Webhooks', url: 'https://dashboard.stripe.com/webhooks' },

  // SendGrid/Email
  SENDGRID_API_KEY: { provider: 'SendGrid', hint: 'Create in SendGrid Dashboard > Settings > API Keys', url: 'https://app.sendgrid.com/settings/api_keys' },
  RESEND_API_KEY: { provider: 'Resend', hint: 'Find in Resend Dashboard > API Keys', url: 'https://resend.com/api-keys' },

  // OpenAI/AI
  OPENAI_API_KEY: { provider: 'OpenAI', hint: 'Create in OpenAI Dashboard > API keys', url: 'https://platform.openai.com/api-keys' },
  ANTHROPIC_API_KEY: { provider: 'Anthropic', hint: 'Create in Anthropic Console > API keys', url: 'https://console.anthropic.com/settings/keys' },

  // Generic
  JWT_SECRET: { provider: 'Self-generated', hint: 'Generate a secure random string (32+ characters)', url: '' },
  SESSION_SECRET: { provider: 'Self-generated', hint: 'Generate a secure random string (32+ characters)', url: '' },
  ENCRYPTION_KEY: { provider: 'Self-generated', hint: 'Generate a secure random string (32+ characters)', url: '' },
  APP_URL: { provider: 'Your app', hint: 'Your application URL (e.g., https://myapp.com)', url: '' },
  NEXT_PUBLIC_APP_URL: { provider: 'Your app', hint: 'Your application URL (e.g., https://myapp.com)', url: '' },
}

// Function to get hint for an env var (with fuzzy matching)
function getEnvVarHint(key: string): { provider: string; hint: string; url: string } | null {
  // Exact match
  if (ENV_VAR_HINTS[key]) {
    return ENV_VAR_HINTS[key]
  }

  // Fuzzy matching for common patterns
  const keyUpper = key.toUpperCase()

  if (keyUpper.includes('CLERK')) {
    return { provider: 'Clerk', hint: 'Find in Clerk Dashboard', url: 'https://dashboard.clerk.com' }
  }
  if (keyUpper.includes('SUPABASE')) {
    return { provider: 'Supabase', hint: 'Find in Supabase Dashboard > Settings > API', url: 'https://app.supabase.com' }
  }
  if (keyUpper.includes('STRIPE')) {
    return { provider: 'Stripe', hint: 'Find in Stripe Dashboard', url: 'https://dashboard.stripe.com' }
  }
  if (keyUpper.includes('AWS') || keyUpper.includes('S3')) {
    return { provider: 'AWS', hint: 'Find in AWS Console', url: 'https://console.aws.amazon.com' }
  }
  if (keyUpper.includes('FIREBASE') || keyUpper.includes('GCP') || keyUpper.includes('GOOGLE')) {
    return { provider: 'Google/Firebase', hint: 'Find in Firebase or Google Cloud Console', url: 'https://console.firebase.google.com' }
  }
  if (keyUpper.includes('VERCEL')) {
    return { provider: 'Vercel', hint: 'Find in Vercel Dashboard', url: 'https://vercel.com/account' }
  }
  if (keyUpper.includes('RAILWAY')) {
    return { provider: 'Railway', hint: 'Find in Railway Dashboard', url: 'https://railway.app' }
  }
  if (keyUpper.includes('DATABASE') || keyUpper.includes('DB_') || keyUpper.includes('_DB')) {
    return { provider: 'Database Provider', hint: 'Connection string from your database provider', url: '' }
  }
  if (keyUpper.includes('SECRET') || keyUpper.includes('KEY') || keyUpper.includes('TOKEN')) {
    return { provider: 'Various', hint: 'Check the service documentation for this credential', url: '' }
  }

  return null
}

// Environment variables required by each provider
const PROVIDER_ENV_VARS: Record<string, Array<{
  key: string
  description: string
  required: boolean
  example?: string
}>> = {
  clerk: [
    { key: 'NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY', description: 'Clerk publishable key for frontend auth', required: true, example: 'pk_live_xxx or pk_test_xxx' },
    { key: 'CLERK_SECRET_KEY', description: 'Clerk secret key for backend auth', required: true, example: 'sk_live_xxx or sk_test_xxx' },
    { key: 'NEXT_PUBLIC_CLERK_SIGN_IN_URL', description: 'URL for sign-in page', required: false, example: '/sign-in' },
    { key: 'NEXT_PUBLIC_CLERK_SIGN_UP_URL', description: 'URL for sign-up page', required: false, example: '/sign-up' },
  ],
  supabase: [
    { key: 'NEXT_PUBLIC_SUPABASE_URL', description: 'Supabase project URL', required: true, example: 'https://xxx.supabase.co' },
    { key: 'NEXT_PUBLIC_SUPABASE_ANON_KEY', description: 'Supabase anonymous/public key', required: true, example: 'eyJhbG...' },
    { key: 'SUPABASE_SERVICE_ROLE_KEY', description: 'Supabase service role key (backend only)', required: false, example: 'eyJhbG...' },
    { key: 'DATABASE_URL', description: 'PostgreSQL connection string', required: true, example: 'postgresql://user:pass@host:5432/db' },
  ],
  vercel: [
    { key: 'VERCEL_TOKEN', description: 'Vercel API token for deployments', required: true },
  ],
  railway: [
    { key: 'RAILWAY_TOKEN', description: 'Railway API token', required: true },
    { key: 'DATABASE_URL', description: 'PostgreSQL connection string', required: true, example: 'postgresql://user:pass@host:5432/db' },
  ],
  aws_ecs: [
    { key: 'AWS_ACCESS_KEY_ID', description: 'AWS access key ID', required: true, example: 'AKIA...' },
    { key: 'AWS_SECRET_ACCESS_KEY', description: 'AWS secret access key', required: true },
    { key: 'AWS_REGION', description: 'AWS region', required: true, example: 'us-east-1' },
  ],
  aws_lambda: [
    { key: 'AWS_ACCESS_KEY_ID', description: 'AWS access key ID', required: true, example: 'AKIA...' },
    { key: 'AWS_SECRET_ACCESS_KEY', description: 'AWS secret access key', required: true },
    { key: 'AWS_REGION', description: 'AWS region', required: true, example: 'us-east-1' },
  ],
  aws_s3_cloudfront: [
    { key: 'AWS_ACCESS_KEY_ID', description: 'AWS access key ID', required: true, example: 'AKIA...' },
    { key: 'AWS_SECRET_ACCESS_KEY', description: 'AWS secret access key', required: true },
    { key: 'AWS_REGION', description: 'AWS region', required: true, example: 'us-east-1' },
    { key: 'AWS_S3_BUCKET', description: 'S3 bucket name for static files', required: true, example: 'my-app-bucket' },
  ],
  gcp_cloud_run: [
    { key: 'GCP_PROJECT_ID', description: 'Google Cloud project ID', required: true, example: 'my-project-123' },
    { key: 'GCP_SERVICE_ACCOUNT_KEY', description: 'GCP service account JSON key', required: true },
    { key: 'GCP_REGION', description: 'GCP region', required: true, example: 'us-central1' },
  ],
  gcp_firebase: [
    { key: 'FIREBASE_API_KEY', description: 'Firebase API key', required: true },
    { key: 'FIREBASE_AUTH_DOMAIN', description: 'Firebase auth domain', required: true, example: 'my-app.firebaseapp.com' },
    { key: 'FIREBASE_PROJECT_ID', description: 'Firebase project ID', required: true, example: 'my-app-12345' },
    { key: 'FIREBASE_STORAGE_BUCKET', description: 'Firebase storage bucket', required: false, example: 'my-app.appspot.com' },
  ],
  azure_app_service: [
    { key: 'AZURE_SUBSCRIPTION_ID', description: 'Azure subscription ID', required: true },
    { key: 'AZURE_TENANT_ID', description: 'Azure tenant ID', required: true },
    { key: 'AZURE_CLIENT_ID', description: 'Azure client/application ID', required: true },
    { key: 'AZURE_CLIENT_SECRET', description: 'Azure client secret', required: true },
  ],
  azure_static_web_apps: [
    { key: 'AZURE_STATIC_WEB_APPS_API_TOKEN', description: 'Azure Static Web Apps deployment token', required: true },
  ],
  // Third-party services commonly used
  stripe: [
    { key: 'STRIPE_SECRET_KEY', description: 'Stripe secret API key', required: true, example: 'sk_live_xxx or sk_test_xxx' },
    { key: 'STRIPE_PUBLISHABLE_KEY', description: 'Stripe publishable key for frontend', required: true, example: 'pk_live_xxx or pk_test_xxx' },
    { key: 'STRIPE_WEBHOOK_SECRET', description: 'Stripe webhook signing secret', required: false, example: 'whsec_xxx' },
  ],
}

// Function to derive environment variables from selected providers
function deriveEnvVarsFromProviders(selectedProviders: SelectedProviders): Array<{
  key: string
  description: string
  required: boolean
  example?: string
}> {
  const envVars: Array<{
    key: string
    description: string
    required: boolean
    example?: string
  }> = []
  const seenKeys = new Set<string>()

  // Get env vars from each selected provider
  const providers = Object.values(selectedProviders).filter(Boolean) as string[]

  for (const provider of providers) {
    const providerEnvVars = PROVIDER_ENV_VARS[provider]
    if (providerEnvVars) {
      for (const envVar of providerEnvVars) {
        if (!seenKeys.has(envVar.key)) {
          seenKeys.add(envVar.key)
          envVars.push(envVar)
        }
      }
    }
  }

  return envVars
}

// Provider credential fields configuration
const PROVIDER_CREDENTIALS: Record<DeploymentProviderType, Array<{
  key: string
  label: string
  type: 'text' | 'password'
  placeholder: string
  required: boolean
  helpUrl?: string
}>> = {
  vercel: [
    { key: 'token', label: 'API Token', type: 'password', placeholder: 'Enter your Vercel API token', required: true, helpUrl: 'https://vercel.com/account/tokens' },
    { key: 'teamId', label: 'Team ID (optional)', type: 'text', placeholder: 'team_xxx', required: false },
  ],
  railway: [
    { key: 'apiToken', label: 'API Token', type: 'password', placeholder: 'Enter your Railway API token', required: true, helpUrl: 'https://railway.app/account/tokens' },
  ],
  supabase: [
    { key: 'accessToken', label: 'Access Token', type: 'password', placeholder: 'Enter your Supabase access token', required: true, helpUrl: 'https://app.supabase.com/account/tokens' },
    { key: 'organizationId', label: 'Organization ID', type: 'text', placeholder: 'org_xxx', required: true },
  ],
  clerk: [
    { key: 'secretKey', label: 'Secret Key', type: 'password', placeholder: 'sk_live_xxx or sk_test_xxx', required: true, helpUrl: 'https://dashboard.clerk.com/last-active?path=api-keys' },
    { key: 'publishableKey', label: 'Publishable Key', type: 'text', placeholder: 'pk_live_xxx or pk_test_xxx', required: true },
  ],
  aws_ecs: [
    { key: 'accessKeyId', label: 'Access Key ID', type: 'text', placeholder: 'AKIA...', required: true },
    { key: 'secretAccessKey', label: 'Secret Access Key', type: 'password', placeholder: 'Enter your AWS secret key', required: true },
    { key: 'region', label: 'Region', type: 'text', placeholder: 'us-east-1', required: true },
    { key: 'clusterArn', label: 'Cluster ARN', type: 'text', placeholder: 'arn:aws:ecs:...', required: false },
  ],
  aws_lambda: [
    { key: 'accessKeyId', label: 'Access Key ID', type: 'text', placeholder: 'AKIA...', required: true },
    { key: 'secretAccessKey', label: 'Secret Access Key', type: 'password', placeholder: 'Enter your AWS secret key', required: true },
    { key: 'region', label: 'Region', type: 'text', placeholder: 'us-east-1', required: true },
  ],
  aws_s3_cloudfront: [
    { key: 'accessKeyId', label: 'Access Key ID', type: 'text', placeholder: 'AKIA...', required: true },
    { key: 'secretAccessKey', label: 'Secret Access Key', type: 'password', placeholder: 'Enter your AWS secret key', required: true },
    { key: 'region', label: 'Region', type: 'text', placeholder: 'us-east-1', required: true },
    { key: 'bucketName', label: 'S3 Bucket Name', type: 'text', placeholder: 'my-bucket', required: false },
  ],
  gcp_cloud_run: [
    { key: 'serviceAccountKey', label: 'Service Account Key (JSON)', type: 'password', placeholder: 'Paste your service account JSON', required: true },
    { key: 'projectId', label: 'GCP Project ID', type: 'text', placeholder: 'my-project-123', required: true },
    { key: 'region', label: 'Region', type: 'text', placeholder: 'us-central1', required: true },
  ],
  gcp_firebase: [
    { key: 'serviceAccountKey', label: 'Service Account Key (JSON)', type: 'password', placeholder: 'Paste your service account JSON', required: true },
    { key: 'projectId', label: 'Firebase Project ID', type: 'text', placeholder: 'my-firebase-project', required: true },
  ],
  azure_app_service: [
    { key: 'subscriptionId', label: 'Subscription ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'tenantId', label: 'Tenant ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'clientId', label: 'Client ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'clientSecret', label: 'Client Secret', type: 'password', placeholder: 'Enter your client secret', required: true },
  ],
  azure_static_web_apps: [
    { key: 'subscriptionId', label: 'Subscription ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'tenantId', label: 'Tenant ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'clientId', label: 'Client ID', type: 'text', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', required: true },
    { key: 'clientSecret', label: 'Client Secret', type: 'password', placeholder: 'Enter your client secret', required: true },
    { key: 'deploymentToken', label: 'Deployment Token (optional)', type: 'password', placeholder: 'Enter deployment token', required: false },
  ],
}

interface ProviderSelectorProps {
  projectId: string
  deployment: ProjectDeployment | null
  providers: DeploymentProvider[]
  prdConfig: PrdConfig | null
  onUpdate: (updates: Partial<ProjectDeployment>) => Promise<void>
  onProvidersChange: () => void
}

export function ProviderSelector({
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  projectId: _projectId,
  deployment,
  providers,
  prdConfig,
  onUpdate,
  onProvidersChange,
}: ProviderSelectorProps) {
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false)
  const [selectedProviderType, setSelectedProviderType] = useState<DeploymentProviderType | ''>('')
  const [providerName, setProviderName] = useState('')
  const [credentials, setCredentials] = useState<Record<string, string>>({})
  const [showPasswords, setShowPasswords] = useState<Record<string, boolean>>({})
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isTesting, setIsTesting] = useState(false)
  const [testResult, setTestResult] = useState<'success' | 'error' | null>(null)

  type RecommendedProvider = NonNullable<NonNullable<typeof prdConfig>['recommendedProviders']>[number]

  // Group PRD recommendations by purpose
  const recommendationsByPurpose = (prdConfig?.recommendedProviders || []).reduce((acc, rec) => {
    if (!acc[rec.purpose]) acc[rec.purpose] = []
    acc[rec.purpose].push(rec)
    return acc
  }, {} as Record<ProviderPurpose, RecommendedProvider[]>)

  // Get unique purposes that have recommendations or selections
  const activePurposes = [...new Set([
    ...Object.keys(recommendationsByPurpose) as ProviderPurpose[],
    ...Object.keys(prdConfig?.selectedProviders || {}) as ProviderPurpose[],
  ])]

  // Group providers by type for display
  const providerOptions = Object.entries(PROVIDER_INFO).map(([type, info]) => ({
    type: type as DeploymentProviderType,
    ...info,
  }))

  // Reset form
  const resetForm = () => {
    setSelectedProviderType('')
    setProviderName('')
    setCredentials({})
    setShowPasswords({})
    setError(null)
    setTestResult(null)
  }

  // Handle provider selection for this project
  const handleSelectProvider = async (providerId: string) => {
    await onUpdate({ providerId })
  }

  // Test credentials
  const handleTestCredentials = async () => {
    if (!selectedProviderType) return

    setIsTesting(true)
    setTestResult(null)
    setError(null)

    try {
      const response = await api.post<{ valid: boolean; error?: string }>(
        '/api/deployment-providers/test',
        {
          provider: selectedProviderType,
          credentials,
        }
      )

      if (response.valid) {
        setTestResult('success')
      } else {
        setTestResult('error')
        setError(response.error || 'Credentials validation failed')
      }
    } catch (err) {
      setTestResult('error')
      setError('Failed to test credentials')
    } finally {
      setIsTesting(false)
    }
  }

  // Create new provider
  const handleCreateProvider = async () => {
    if (!selectedProviderType || !providerName.trim()) return

    setIsSubmitting(true)
    setError(null)

    try {
      const result = await api.post<{ id: string; envVars: string[]; message: string }>(
        '/api/deployment-providers',
        {
          provider: selectedProviderType,
          name: providerName.trim(),
          credentials,
        }
      )

      // Auto-create/update deployment config with this provider
      // This triggers environment creation and secret population
      try {
        const updateResult = await onUpdate({
          providerId: result.id,
          projectType: prdConfig?.projectType || 'fullstack',
        })

        // Check if Vercel project creation failed
        const vercelSetup = (updateResult as any)?.vercelSetup
        if (selectedProviderType === 'vercel' && vercelSetup) {
          if (vercelSetup.created) {
            toast.success('Vercel project created!', {
              description: `GitHub repository linked. Project ID: ${vercelSetup.projectId}`,
              duration: 6000,
            })
          } else if (vercelSetup.error) {
            // Show the specific error to help user fix it
            if (vercelSetup.error.includes('GitHub integration')) {
              toast.error('GitHub Integration Required', {
                description: 'Install the Vercel GitHub App first. Check the Setup Guide tab for instructions.',
                duration: 8000,
              })
            } else {
              toast.warning('Vercel Project Not Created', {
                description: vercelSetup.error,
                duration: 6000,
              })
            }
          }
        }

        // Show success toast with env vars
        if (result.envVars && result.envVars.length > 0) {
          toast.success('Provider configured!', {
            description: `Environment variables created: ${result.envVars.join(', ')}`,
            duration: 5000,
          })
        } else {
          toast.success('Provider configured successfully')
        }
      } catch (updateErr) {
        console.error('Failed to update deployment config:', updateErr)
        // Provider was created but deployment config failed - still show partial success
        toast.success('Provider created', {
          description: 'Note: Failed to auto-configure deployment. Please set up manually.',
        })
      }

      setIsAddDialogOpen(false)
      resetForm()
      onProvidersChange()
    } catch (err) {
      console.error('Failed to create provider:', err)
      const errorMessage = err instanceof Error ? err.message : 'Failed to create provider'
      setError(errorMessage)
      toast.error('Failed to create provider', {
        description: errorMessage,
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  // Delete provider
  const handleDeleteProvider = async (providerId: string) => {
    if (!confirm('Are you sure you want to delete this provider?')) return

    try {
      await api.delete(`/api/deployment-providers/${providerId}`)
      toast.success('Provider deleted successfully')
      onProvidersChange()
    } catch (err) {
      console.error('Failed to delete provider:', err)
      toast.error('Failed to delete provider')
    }
  }

  // Get credential fields for selected provider
  const credentialFields = selectedProviderType ? PROVIDER_CREDENTIALS[selectedProviderType] : []

  // Check if form is valid
  const isFormValid = selectedProviderType && providerName.trim() && credentialFields.every(
    (field) => !field.required || credentials[field.key]?.trim()
  )

  // Check if a provider is configured for a specific purpose
  const isProviderConfigured = (purpose: ProviderPurpose): boolean => {
    const selectedProvider = prdConfig?.selectedProviders?.[purpose]
    if (!selectedProvider) return false
    return providers?.some(p => p.provider === selectedProvider) ?? false
  }

  // Get configured provider for a purpose
  const getConfiguredProvider = (purpose: ProviderPurpose) => {
    const selectedProvider = prdConfig?.selectedProviders?.[purpose]
    if (!selectedProvider) return null
    return providers?.find(p => p.provider === selectedProvider)
  }

  return (
    <>
      <div className="space-y-6">
        {/* Project Type and Frameworks Card */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Project Configuration</CardTitle>
            <CardDescription>
              {prdConfig ? (
                <>Detected from PRD: <span className="font-medium">{prdConfig.projectType}</span></>
              ) : (
                'Configure your project type and deployment settings'
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Show detected frameworks */}
            {prdConfig && prdConfig.frameworks.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {prdConfig.frameworks.map((framework) => (
                  <Badge key={framework} variant="secondary">{framework}</Badge>
                ))}
              </div>
            )}

            {/* Show selected providers summary */}
            {prdConfig?.selectedProviders && Object.keys(prdConfig.selectedProviders).length > 0 && (
              <div className="rounded-lg border bg-muted/50 p-4">
                <h4 className="text-sm font-medium mb-3">PRD Recommended Stack</h4>
                <div className="flex flex-wrap gap-3">
                  {(Object.entries(prdConfig.selectedProviders) as [ProviderPurpose, string][])
                    .filter(([, provider]) => provider)
                    .map(([purpose, provider]) => {
                      const purposeInfo = PURPOSE_INFO[purpose]
                      const providerInfo = PROVIDER_INFO[provider as DeploymentProviderType]
                      const isConfigured = isProviderConfigured(purpose)
                      return (
                        <div key={purpose} className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2">
                          <span className="text-lg">{purposeInfo?.icon}</span>
                          <div className="flex flex-col">
                            <span className="text-xs text-muted-foreground">{purposeInfo?.name}</span>
                            <span className="text-sm font-medium">{providerInfo?.name || provider}</span>
                          </div>
                          {isConfigured ? (
                            <Check className="h-4 w-4 text-green-500 ml-1" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-amber-500 ml-1" />
                          )}
                        </div>
                      )
                    })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* PRD Recommended Providers by Purpose */}
        {activePurposes.length > 0 && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Provider Configuration</CardTitle>
                  <CardDescription>
                    Configure credentials for each provider recommended by your PRD
                  </CardDescription>
                </div>
                <Button onClick={() => setIsAddDialogOpen(true)} variant="outline">
                  <Plus className="h-4 w-4" />
                  Add Custom Provider
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                {activePurposes.map((purpose) => {
                  const purposeInfo = PURPOSE_INFO[purpose]
                  const selectedProvider = prdConfig?.selectedProviders?.[purpose]
                  const configuredProvider = getConfiguredProvider(purpose)
                  const recommendations = recommendationsByPurpose[purpose] || []

                  return (
                    <div key={purpose} className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{purposeInfo?.icon}</span>
                        <h4 className="font-medium">{purposeInfo?.name}</h4>
                        <span className="text-sm text-muted-foreground">- {purposeInfo?.description}</span>
                      </div>

                      {selectedProvider ? (
                        <div className="ml-8 space-y-2">
                          {/* Selected Provider */}
                          {(() => {
                            const providerInfo = PROVIDER_INFO[selectedProvider as DeploymentProviderType]
                            const recommendation = recommendations.find(r => r.provider === selectedProvider)
                            return (
                              <div
                                className={`rounded-lg border p-4 ${
                                  configuredProvider ? 'border-green-500 bg-green-50 dark:bg-green-950/20' : 'border-amber-500 bg-amber-50 dark:bg-amber-950/20'
                                }`}
                              >
                                <div className="flex items-start justify-between">
                                  <div className="flex items-center gap-3">
                                    <div className={`rounded-lg p-2 ${providerInfo?.color || 'bg-gray-500'}`}>
                                      <Cloud className="h-5 w-5 text-white" />
                                    </div>
                                    <div>
                                      <div className="flex items-center gap-2">
                                        <h5 className="font-medium">{providerInfo?.name || selectedProvider}</h5>
                                        <Badge variant="default">Recommended</Badge>
                                        {configuredProvider && (
                                          <Badge variant="success" className="bg-green-600">Configured</Badge>
                                        )}
                                      </div>
                                      <p className="text-sm text-muted-foreground mt-1">
                                        {providerInfo?.description}
                                      </p>
                                      {recommendation?.pros && recommendation.pros.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mt-2">
                                          {recommendation.pros.slice(0, 3).map((pro, i) => (
                                            <Badge key={i} variant="outline" className="text-xs text-green-700 dark:text-green-400">
                                              {pro}
                                            </Badge>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  {!configuredProvider && (
                                    <Button
                                      size="sm"
                                      onClick={() => {
                                        setSelectedProviderType(selectedProvider as DeploymentProviderType)
                                        setProviderName(`${providerInfo?.name || selectedProvider} - ${purposeInfo?.name}`)
                                        setIsAddDialogOpen(true)
                                      }}
                                    >
                                      <Plus className="h-4 w-4 mr-1" />
                                      Configure
                                    </Button>
                                  )}
                                  {configuredProvider && (
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => handleDeleteProvider(configuredProvider.id)}
                                      className="text-destructive hover:text-destructive"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </div>
                              </div>
                            )
                          })()}
                        </div>
                      ) : (
                        <div className="ml-8 text-sm text-muted-foreground">
                          No provider selected for this purpose in PRD
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Fallback: Show all configured providers if no PRD recommendations */}
        {activePurposes.length === 0 && (
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-lg">Deployment Providers</CardTitle>
                  <CardDescription>
                    Configure your deployment providers. Generate a PRD with deployment settings to get recommendations.
                  </CardDescription>
                </div>
                <Button onClick={() => setIsAddDialogOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Add Provider
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {(providers?.length ?? 0) === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <Cloud className="h-12 w-12 text-muted-foreground" />
                  <h3 className="mt-4 text-lg font-medium">No Providers Configured</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Add a deployment provider or regenerate your PRD with deployment settings
                  </p>
                  <Button onClick={() => setIsAddDialogOpen(true)} className="mt-4">
                    <Plus className="h-4 w-4" />
                    Add Your First Provider
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {(providers ?? []).map((provider) => {
                    const info = PROVIDER_INFO[provider.provider]
                    const isSelected = deployment?.providerId === provider.id

                    return (
                      <div
                        key={provider.id}
                        className={`flex items-center justify-between rounded-lg border p-4 cursor-pointer transition-colors ${
                          isSelected
                            ? 'border-primary bg-primary/5'
                            : 'hover:bg-muted'
                        }`}
                        onClick={() => handleSelectProvider(provider.id)}
                      >
                        <div className="flex items-center gap-4">
                          <div className={`rounded-lg p-2 ${info?.color || 'bg-gray-500'}`}>
                            <Cloud className="h-5 w-5 text-white" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="font-medium">{provider.name}</h4>
                              <Badge variant="outline">{info?.name || provider.provider}</Badge>
                              {provider.isDefault && (
                                <Badge variant="secondary">Default</Badge>
                              )}
                            </div>
                            <p className="text-sm text-muted-foreground">
                              {info?.description}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {isSelected && (
                            <Check className="h-5 w-5 text-primary" />
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDeleteProvider(provider.id)
                            }}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Build Configuration */}
        {deployment && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Build Configuration</CardTitle>
              <CardDescription>
                Configure how your project is built
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="build-command">Build Command</Label>
                  <Input
                    id="build-command"
                    placeholder="npm run build"
                    value={deployment.buildCommand || ''}
                    onChange={(e) => onUpdate({ buildCommand: e.target.value || null })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="output-dir">Output Directory</Label>
                  <Input
                    id="output-dir"
                    placeholder="dist"
                    value={deployment.outputDirectory || ''}
                    onChange={(e) => onUpdate({ outputDirectory: e.target.value || null })}
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Required Environment Variables */}
        {(() => {
          // Use PRD env vars if available, otherwise derive from selected providers
          const envVarsToShow = (prdConfig?.requiredEnvVars && prdConfig.requiredEnvVars.length > 0)
            ? prdConfig.requiredEnvVars
            : (prdConfig?.selectedProviders && Object.keys(prdConfig.selectedProviders).length > 0)
              ? deriveEnvVarsFromProviders(prdConfig.selectedProviders)
              : []

          if (envVarsToShow.length === 0) return null

          return (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Required Environment Variables</CardTitle>
                <CardDescription>
                  These variables are needed for your deployment. Add them to your provider's environment settings.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {envVarsToShow.map((envVar) => {
                    const hint = getEnvVarHint(envVar.key)
                    return (
                      <div
                        key={envVar.key}
                        className="rounded-lg border p-4 space-y-2"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-2">
                            <code className="font-mono text-sm font-medium bg-muted px-2 py-1 rounded">
                              {envVar.key}
                            </code>
                            {envVar.required && (
                              <Badge variant="destructive" className="text-xs">Required</Badge>
                            )}
                            {!envVar.required && (
                              <Badge variant="secondary" className="text-xs">Optional</Badge>
                            )}
                          </div>
                          {hint?.url && (
                            <a
                              href={hint.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs text-primary hover:underline flex items-center gap-1"
                            >
                              {hint.provider} <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        <p className="text-sm text-muted-foreground">
                          {envVar.description}
                        </p>

                        {hint && (
                          <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/50 rounded px-2 py-1">
                            <span className="font-medium">Where to find:</span>
                            <span>{hint.hint}</span>
                          </div>
                        )}

                        {envVar.example && (
                          <div className="flex items-center gap-2 text-xs">
                            <span className="text-muted-foreground">Example:</span>
                            <code className="font-mono bg-muted px-1 py-0.5 rounded">{envVar.example}</code>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="mt-4 rounded-lg bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900 p-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="h-5 w-5 text-blue-600 dark:text-blue-400 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-medium text-blue-900 dark:text-blue-100">
                        Where to add these variables
                      </p>
                      <p className="text-blue-700 dark:text-blue-300 mt-1">
                        Add these environment variables in your deployment provider's dashboard under environment or secrets settings.
                        Each environment (Development, Staging, Production) may need different values.
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          )
        })()}
      </div>

      {/* Add Provider Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={(open) => {
        setIsAddDialogOpen(open)
        if (!open) resetForm()
      }}>
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Deployment Provider</DialogTitle>
            <DialogDescription>
              Configure credentials for a deployment provider
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {error && (
              <div className="rounded-lg border border-destructive bg-destructive/10 p-3 text-sm text-destructive flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                {error}
              </div>
            )}

            {/* Provider Type Selection */}
            <div className="space-y-2">
              <Label>Provider Type</Label>
              <Select
                value={selectedProviderType}
                onValueChange={(value) => {
                  setSelectedProviderType(value as DeploymentProviderType)
                  setCredentials({})
                  setTestResult(null)
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a provider" />
                </SelectTrigger>
                <SelectContent>
                  {providerOptions.map((provider) => (
                    <SelectItem key={provider.type} value={provider.type}>
                      <div className="flex items-center gap-2">
                        <span>{provider.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Provider Name */}
            {selectedProviderType && (
              <div className="space-y-2">
                <Label htmlFor="provider-name">Display Name</Label>
                <Input
                  id="provider-name"
                  placeholder="My Production Vercel"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  A friendly name to identify this provider configuration
                </p>
              </div>
            )}

            {/* Credential Fields */}
            {selectedProviderType && credentialFields.map((field) => (
              <div key={field.key} className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor={field.key}>
                    {field.label}
                    {field.required && <span className="text-destructive ml-1">*</span>}
                  </Label>
                  {field.helpUrl && (
                    <a
                      href={field.helpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1"
                    >
                      Get token <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="relative">
                  <Input
                    id={field.key}
                    type={field.type === 'password' && !showPasswords[field.key] ? 'password' : 'text'}
                    placeholder={field.placeholder}
                    value={credentials[field.key] || ''}
                    onChange={(e) => setCredentials((prev) => ({
                      ...prev,
                      [field.key]: e.target.value,
                    }))}
                  />
                  {field.type === 'password' && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0"
                      onClick={() => setShowPasswords((prev) => ({
                        ...prev,
                        [field.key]: !prev[field.key],
                      }))}
                    >
                      {showPasswords[field.key] ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </Button>
                  )}
                </div>
              </div>
            ))}

            {/* Test Credentials Button */}
            {selectedProviderType && credentialFields.length > 0 && (
              <div className="flex items-center gap-4 pt-2">
                <Button
                  variant="outline"
                  onClick={handleTestCredentials}
                  disabled={isTesting || !credentialFields.every(
                    (field) => !field.required || credentials[field.key]?.trim()
                  )}
                >
                  {isTesting ? (
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  ) : (
                    'Test Credentials'
                  )}
                </Button>
                {testResult === 'success' && (
                  <span className="text-sm text-green-600 flex items-center gap-1">
                    <Check className="h-4 w-4" />
                    Credentials valid
                  </span>
                )}
                {testResult === 'error' && (
                  <span className="text-sm text-destructive flex items-center gap-1">
                    <AlertTriangle className="h-4 w-4" />
                    Validation failed
                  </span>
                )}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setIsAddDialogOpen(false)
              resetForm()
            }}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateProvider}
              disabled={!isFormValid || isSubmitting}
            >
              {isSubmitting ? 'Creating...' : 'Add Provider'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
