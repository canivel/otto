/**
 * Vercel Setup Guide Component
 * Comprehensive guide for connecting GitHub repositories to Vercel
 */

import { useState } from 'react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../ui/card'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../ui/accordion'
import {
  Github,
  ExternalLink,
  CheckCircle2,
  GitBranch,
  Globe,
  Zap,
  AlertCircle,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '../ui/alert'

interface VercelSetupGuideProps {
  repoUrl?: string
  projectName?: string
  vercelProjectId?: string
  deploymentConfig?: Record<string, unknown>
}

export function VercelSetupGuide({ repoUrl, projectName, vercelProjectId, deploymentConfig }: VercelSetupGuideProps) {
  const [currentStep, setCurrentStep] = useState(1)

  // Extract repo owner and name from URL
  const getRepoInfo = () => {
    if (!repoUrl) return null
    const match = repoUrl.match(/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/)
    if (!match) return null
    return { owner: match[1], name: match[2] }
  }

  const repoInfo = getRepoInfo()

  // Check if Vercel project has been created and linked
  const isVercelProjectLinked = !!(vercelProjectId || deploymentConfig?.vercelProjectId)

  return (
    <div className="space-y-6">
      {/* Setup Status */}
      <Card className="border-blue-200 bg-blue-50/50 dark:border-blue-900 dark:bg-blue-950/20">
        <CardHeader>
          <CardTitle className="text-lg">Setup Progress</CardTitle>
          <CardDescription>Track your Vercel deployment configuration</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-green-500" />
            <div className="flex-1">
              <p className="font-medium text-sm">Vercel API Token Configured</p>
              <p className="text-xs text-muted-foreground">Otto can now interact with your Vercel account</p>
            </div>
            <Badge variant="default" className="bg-green-500">Complete</Badge>
          </div>
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-green-500" />
            <div className="flex-1">
              <p className="font-medium text-sm">Environments Created</p>
              <p className="text-xs text-muted-foreground">Development, Staging, and Production environments ready</p>
            </div>
            <Badge variant="default" className="bg-green-500">Complete</Badge>
          </div>
          <div className="flex items-center gap-3">
            {isVercelProjectLinked ? (
              <CheckCircle2 className="h-5 w-5 text-green-500" />
            ) : (
              <AlertCircle className="h-5 w-5 text-orange-500" />
            )}
            <div className="flex-1">
              <p className="font-medium text-sm">Vercel Project Created & Linked</p>
              <p className="text-xs text-muted-foreground">
                {isVercelProjectLinked
                  ? `Project linked to GitHub repository - auto-deployments enabled`
                  : 'Vercel project will be created automatically'}
              </p>
            </div>
            {isVercelProjectLinked ? (
              <Badge variant="default" className="bg-green-500">Complete</Badge>
            ) : (
              <Badge variant="outline" className="border-orange-500 text-orange-500">Auto-creating...</Badge>
            )}
          </div>
          {isVercelProjectLinked && (
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
              <div className="flex-1">
                <p className="font-medium text-sm">Ready to Deploy</p>
                <p className="text-xs text-muted-foreground">
                  Push code to GitHub to trigger automatic deployment
                </p>
              </div>
              <Badge variant="default" className="bg-green-500">Ready</Badge>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Header */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Github className="h-6 w-6" />
            <Zap className="h-6 w-6 text-blue-500" />
            <CardTitle>GitHub + Vercel Integration</CardTitle>
          </div>
          <CardDescription>
            Connect your GitHub repository to Vercel for automatic deployments on every push
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!isVercelProjectLinked && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Action Required</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>You must install the <strong>Vercel GitHub App</strong> before Otto can create projects.</p>
                <div className="flex gap-2 mt-2">
                  <Button
                    size="sm"
                    onClick={() => window.open('https://github.com/apps/vercel/installations/new', '_blank')}
                    className="bg-white text-black hover:bg-gray-100"
                  >
                    Install GitHub App
                    <ExternalLink className="ml-1 h-3 w-3" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => window.open('https://vercel.com/docs/deployments/git#vercel-for-github', '_blank')}
                  >
                    View Docs
                    <ExternalLink className="ml-1 h-3 w-3" />
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          {repoInfo && (
            <Alert>
              <Github className="h-4 w-4" />
              <AlertTitle>Repository Detected</AlertTitle>
              <AlertDescription>
                <code className="text-sm bg-muted px-2 py-1 rounded">
                  {repoInfo.owner}/{repoInfo.name}
                </code>
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-2">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-500 mt-0.5" />
              <div>
                <p className="font-medium">Automatic Deployments</p>
                <p className="text-sm text-muted-foreground">
                  Every push to your repository triggers a new deployment
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <GitBranch className="h-5 w-5 text-blue-500 mt-0.5" />
              <div>
                <p className="font-medium">Branch-Based Environments</p>
                <p className="text-sm text-muted-foreground">
                  Production, staging, and development environments on different branches
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Globe className="h-5 w-5 text-purple-500 mt-0.5" />
              <div>
                <p className="font-medium">Preview Deployments</p>
                <p className="text-sm text-muted-foreground">
                  Automatic preview URLs for every pull request
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Setup Steps */}
      <Card>
        <CardHeader>
          <CardTitle>Setup Steps</CardTitle>
          <CardDescription>
            Follow these steps to connect your GitHub repository to Vercel
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Accordion type="single" collapsible className="w-full">
            {/* Step 1: Create Vercel Account */}
            <AccordionItem value="step-1">
              <AccordionTrigger className="hover:no-underline">
                <div className="flex items-center gap-3">
                  <Badge variant={currentStep >= 1 ? "default" : "outline"}>1</Badge>
                  <span>Create Vercel Account</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 pt-4">
                <ol className="list-decimal list-inside space-y-2 text-sm">
                  <li>
                    Go to{' '}
                    <Button
                      variant="link"
                      className="p-0 h-auto"
                      onClick={() => window.open('https://vercel.com/signup', '_blank')}
                    >
                      vercel.com/signup
                      <ExternalLink className="ml-1 h-3 w-3" />
                    </Button>
                  </li>
                  <li>Sign up with your GitHub account (recommended)</li>
                  <li>Authorize Vercel to access your GitHub account</li>
                </ol>
                <Button onClick={() => setCurrentStep(2)} size="sm">
                  Next Step
                </Button>
              </AccordionContent>
            </AccordionItem>

            {/* Step 2: Connect GitHub Repository */}
            <AccordionItem value="step-2">
              <AccordionTrigger className="hover:no-underline">
                <div className="flex items-center gap-3">
                  <Badge variant={currentStep >= 2 ? "default" : "outline"}>2</Badge>
                  <span>Connect GitHub Repository to Vercel</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 pt-4">
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Important</AlertTitle>
                  <AlertDescription>
                    Vercel needs to be connected directly to your GitHub repository.
                    Otto will use Vercel's API to trigger deployments, but the initial
                    connection must be made in the Vercel dashboard.
                  </AlertDescription>
                </Alert>

                <ol className="list-decimal list-inside space-y-3 text-sm">
                  <li>
                    In Vercel dashboard, click{' '}
                    <Button
                      variant="link"
                      className="p-0 h-auto"
                      onClick={() => window.open('https://vercel.com/new', '_blank')}
                    >
                      "Add New Project"
                      <ExternalLink className="ml-1 h-3 w-3" />
                    </Button>
                  </li>
                  <li>Select "Import Git Repository"</li>
                  {repoInfo && (
                    <li>
                      Search for{' '}
                      <code className="bg-muted px-2 py-1 rounded text-xs">
                        {repoInfo.owner}/{repoInfo.name}
                      </code>
                    </li>
                  )}
                  <li>Click "Import" next to your repository</li>
                  <li>
                    Configure project settings:
                    <ul className="list-disc list-inside ml-6 mt-2 space-y-1">
                      <li>
                        <strong>Project Name:</strong> {projectName || 'your-project-name'}
                      </li>
                      <li>
                        <strong>Framework Preset:</strong> Auto-detected (Next.js, Vite, etc.)
                      </li>
                      <li>
                        <strong>Root Directory:</strong> ./ (or specific directory for monorepos)
                      </li>
                      <li>
                        <strong>Build Command:</strong> Auto-detected or custom
                      </li>
                      <li>
                        <strong>Output Directory:</strong> Auto-detected
                      </li>
                    </ul>
                  </li>
                  <li>
                    Add environment variables (or add them later in Otto's Secrets tab)
                  </li>
                  <li>Click "Deploy"</li>
                </ol>

                <Alert className="bg-blue-50 dark:bg-blue-950">
                  <Zap className="h-4 w-4 text-blue-600" />
                  <AlertDescription className="text-sm">
                    <strong>What happens next:</strong> Vercel will automatically create
                    webhooks in your GitHub repository. Every push will trigger a deployment!
                  </AlertDescription>
                </Alert>

                <Button onClick={() => setCurrentStep(3)} size="sm">
                  Next Step
                </Button>
              </AccordionContent>
            </AccordionItem>

            {/* Step 3: Configure Branch Environments */}
            <AccordionItem value="step-3">
              <AccordionTrigger className="hover:no-underline">
                <div className="flex items-center gap-3">
                  <Badge variant={currentStep >= 3 ? "default" : "outline"}>3</Badge>
                  <span>Configure Branch-Based Environments</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 pt-4">
                <p className="text-sm text-muted-foreground">
                  Vercel automatically handles different environments based on Git branches:
                </p>

                <div className="space-y-3">
                  {/* Production Environment */}
                  <Card className="border-green-200 dark:border-green-900">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="default" className="bg-green-600">Production</Badge>
                        <GitBranch className="h-4 w-4" />
                      </div>
                    </CardHeader>
                    <CardContent className="text-sm space-y-2">
                      <div>
                        <strong>Branch:</strong> <code className="bg-muted px-2 py-1 rounded">main</code> or <code className="bg-muted px-2 py-1 rounded">master</code>
                      </div>
                      <div>
                        <strong>Behavior:</strong> Pushes to this branch update your production domain
                      </div>
                      <div>
                        <strong>Domain:</strong> your-project.vercel.app + custom domains
                      </div>
                    </CardContent>
                  </Card>

                  {/* Staging Environment */}
                  <Card className="border-yellow-200 dark:border-yellow-900">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary" className="bg-yellow-600">Staging</Badge>
                        <GitBranch className="h-4 w-4" />
                      </div>
                    </CardHeader>
                    <CardContent className="text-sm space-y-2">
                      <div>
                        <strong>Branch:</strong> <code className="bg-muted px-2 py-1 rounded">staging</code> (or any custom branch)
                      </div>
                      <div>
                        <strong>Behavior:</strong> Creates preview deployment for testing
                      </div>
                      <div>
                        <strong>Domain:</strong> your-project-staging-xxx.vercel.app
                      </div>
                    </CardContent>
                  </Card>

                  {/* Development Environment */}
                  <Card className="border-blue-200 dark:border-blue-900">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">Development</Badge>
                        <GitBranch className="h-4 w-4" />
                      </div>
                    </CardHeader>
                    <CardContent className="text-sm space-y-2">
                      <div>
                        <strong>Branch:</strong> <code className="bg-muted px-2 py-1 rounded">develop</code> or <code className="bg-muted px-2 py-1 rounded">dev</code>
                      </div>
                      <div>
                        <strong>Behavior:</strong> Creates preview deployment
                      </div>
                      <div>
                        <strong>Domain:</strong> your-project-develop-xxx.vercel.app
                      </div>
                    </CardContent>
                  </Card>
                </div>

                <Alert className="bg-purple-50 dark:bg-purple-950">
                  <Globe className="h-4 w-4 text-purple-600" />
                  <AlertDescription className="text-sm">
                    <strong>Pull Request Previews:</strong> Every PR automatically gets a unique
                    preview URL. Vercel adds a comment with the preview link!
                  </AlertDescription>
                </Alert>

                <Button onClick={() => setCurrentStep(4)} size="sm">
                  Next Step
                </Button>
              </AccordionContent>
            </AccordionItem>

            {/* Step 4: Get Vercel API Token */}
            <AccordionItem value="step-4">
              <AccordionTrigger className="hover:no-underline">
                <div className="flex items-center gap-3">
                  <Badge variant={currentStep >= 4 ? "default" : "outline"}>4</Badge>
                  <span>Get Vercel API Token for Otto</span>
                </div>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 pt-4">
                <p className="text-sm text-muted-foreground">
                  Otto needs a Vercel API token to trigger deployments and check status.
                </p>

                <ol className="list-decimal list-inside space-y-2 text-sm">
                  <li>
                    Go to{' '}
                    <Button
                      variant="link"
                      className="p-0 h-auto"
                      onClick={() => window.open('https://vercel.com/account/tokens', '_blank')}
                    >
                      Vercel Account Settings → Tokens
                      <ExternalLink className="ml-1 h-3 w-3" />
                    </Button>
                  </li>
                  <li>Click "Create Token"</li>
                  <li>
                    Name it: <code className="bg-muted px-2 py-1 rounded text-xs">Otto Agent</code>
                  </li>
                  <li>
                    Select scope: <strong>Full Account</strong> or specific project
                  </li>
                  <li>
                    Set expiration: <strong>No Expiration</strong> (recommended) or custom
                  </li>
                  <li>Click "Create Token"</li>
                  <li>
                    <strong>Copy the token immediately</strong> (you won't see it again!)
                  </li>
                </ol>

                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-sm">
                    Keep your token secure! Paste it in the "Provider" tab above to configure Vercel.
                  </AlertDescription>
                </Alert>

                <div className="pt-2">
                  <h4 className="font-medium text-sm mb-2">Optional: Team ID</h4>
                  <p className="text-sm text-muted-foreground mb-2">
                    If your project is under a Vercel team (not personal account):
                  </p>
                  <ol className="list-decimal list-inside space-y-1 text-sm text-muted-foreground">
                    <li>
                      Go to{' '}
                      <Button
                        variant="link"
                        className="p-0 h-auto"
                        onClick={() => window.open('https://vercel.com/teams', '_blank')}
                      >
                        Team Settings
                        <ExternalLink className="ml-1 h-3 w-3" />
                      </Button>
                    </li>
                    <li>Copy the Team ID (starts with "team_")</li>
                    <li>Add it to Otto's provider configuration</li>
                  </ol>
                </div>

                <Button onClick={() => setCurrentStep(5)} size="sm">
                  Complete Setup
                </Button>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>

      {/* How It Works */}
      <Card>
        <CardHeader>
          <CardTitle>How Automatic Deployments Work</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3 text-sm">
            <div className="flex items-start gap-3">
              <div className="bg-blue-100 dark:bg-blue-900 p-2 rounded-full">
                <Github className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              </div>
              <div>
                <p className="font-medium">1. You push code to GitHub</p>
                <p className="text-muted-foreground">
                  Git push to any branch (main, staging, feature branches, etc.)
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="bg-purple-100 dark:bg-purple-900 p-2 rounded-full">
                <Zap className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              </div>
              <div>
                <p className="font-medium">2. GitHub webhook triggers Vercel</p>
                <p className="text-muted-foreground">
                  Vercel automatically receives the push event
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="bg-green-100 dark:bg-green-900 p-2 rounded-full">
                <Globe className="h-4 w-4 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="font-medium">3. Vercel builds and deploys</p>
                <p className="text-muted-foreground">
                  Automatic build → Production or Preview deployment based on branch
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <div className="bg-yellow-100 dark:bg-yellow-900 p-2 rounded-full">
                <CheckCircle2 className="h-4 w-4 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="font-medium">4. Otto tracks deployment status</p>
                <p className="text-muted-foreground">
                  View deployment history and logs in the "History" tab
                </p>
              </div>
            </div>
          </div>

          <Alert className="bg-green-50 dark:bg-green-950">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <AlertTitle>Zero Configuration Needed After Setup!</AlertTitle>
            <AlertDescription className="text-sm">
              Once connected, every push to your repository automatically deploys.
              No need to manually trigger deployments through Otto (but you can if you want to).
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    </div>
  )
}
