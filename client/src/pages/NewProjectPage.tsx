/**
 * New Project Page
 * Multi-step wizard for creating a new project
 */

import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOrgContext } from '@/hooks/useOrgContext'
import { api, ApiError } from '@/lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  FileText,
  Github,
  Settings,
  Upload,
  ChevronRight,
  ChevronLeft,
  Check,
  AlertCircle,
  ExternalLink,
  Loader2,
  FolderKanban,
  Users,
  Lock,
  Unlock,
} from 'lucide-react'

// Types
interface GitHubRepo {
  id: number
  name: string
  fullName: string
  private: boolean
  description: string | null
  htmlUrl: string
  cloneUrl: string
  defaultBranch: string
  owner: {
    login: string
    avatarUrl: string
  }
}

interface GitHubReposResponse {
  repos: GitHubRepo[]
  total: number
  installation: {
    id: string
    accountLogin: string
  }
}

interface GitHubInstallationResponse {
  installed: boolean
  message?: string
  installation?: {
    id: string
    installationId: number
    accountLogin: string
    accountType: string
  }
}

interface GitHubInstallUrlResponse {
  installUrl: string
  message: string
}

interface CreatedProject {
  project: {
    id: string
    name: string
    slug: string
    description: string | null
    githubRepoUrl: string | null
    defaultBranch: string | null
    defaultAgent: string | null
    status: string
  }
}

interface PrdContent {
  version: number
  project: string
  stories?: Array<{
    id: string
    title: string
    status?: string
    description?: string
  }>
}

// Wizard step types
type WizardStep = 1 | 2 | 3 | 4

const STEPS = [
  { step: 1, title: 'Project Details', icon: FileText },
  { step: 2, title: 'Connect Repository', icon: Github },
  { step: 3, title: 'Configuration', icon: Settings },
  { step: 4, title: 'Initial PRD', icon: Upload },
] as const

// Validation helpers
function validateProjectName(name: string): string | null {
  if (!name.trim()) {
    return 'Project name is required'
  }
  if (name.length < 2) {
    return 'Project name must be at least 2 characters'
  }
  if (name.length > 100) {
    return 'Project name must be less than 100 characters'
  }
  return null
}

function validatePrdContent(content: string): { valid: boolean; error?: string; data?: PrdContent } {
  if (!content.trim()) {
    return { valid: true } // Empty is valid (optional)
  }

  try {
    const parsed = JSON.parse(content) as unknown

    // Check required fields
    if (typeof parsed !== 'object' || parsed === null) {
      return { valid: false, error: 'PRD must be a JSON object' }
    }

    const prd = parsed as Record<string, unknown>
    if (typeof prd.version !== 'number') {
      return { valid: false, error: 'PRD must have a numeric "version" field' }
    }

    if (typeof prd.project !== 'string') {
      return { valid: false, error: 'PRD must have a string "project" field' }
    }

    return { valid: true, data: parsed as PrdContent }
  } catch {
    return { valid: false, error: 'Invalid JSON format' }
  }
}

// Progress indicator component
function StepIndicator({
  currentStep,
  onStepClick,
}: {
  currentStep: WizardStep
  onStepClick: (step: WizardStep) => void
}) {
  return (
    <div className="flex items-center justify-center gap-2">
      {STEPS.map(({ step, title, icon: Icon }, index) => {
        const isCompleted = step < currentStep
        const isCurrent = step === currentStep
        const isClickable = step < currentStep

        return (
          <div key={step} className="flex items-center">
            <button
              type="button"
              onClick={() => isClickable && onStepClick(step as WizardStep)}
              disabled={!isClickable}
              className={`
                flex items-center gap-2 rounded-lg px-3 py-2 transition-colors
                ${isCurrent ? 'bg-primary text-primary-foreground' : ''}
                ${isCompleted ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300 cursor-pointer hover:bg-green-200 dark:hover:bg-green-800' : ''}
                ${!isCurrent && !isCompleted ? 'bg-muted text-muted-foreground' : ''}
              `}
            >
              {isCompleted ? (
                <Check className="h-4 w-4" />
              ) : (
                <Icon className="h-4 w-4" />
              )}
              <span className="hidden sm:inline text-sm font-medium">{title}</span>
              <span className="sm:hidden text-sm font-medium">{step}</span>
            </button>
            {index < STEPS.length - 1 && (
              <ChevronRight className="h-4 w-4 mx-1 text-muted-foreground" />
            )}
          </div>
        )
      })}
    </div>
  )
}

// Step 1: Project Details
function ProjectDetailsStep({
  name,
  description,
  onNameChange,
  onDescriptionChange,
  error,
}: {
  name: string
  description: string
  onNameChange: (value: string) => void
  onDescriptionChange: (value: string) => void
  error: string | null
}) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="project-name">
          Project Name <span className="text-destructive">*</span>
        </Label>
        <Input
          id="project-name"
          placeholder="My Awesome Project"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          autoFocus
        />
        {error && (
          <p className="text-sm text-destructive flex items-center gap-1">
            <AlertCircle className="h-3 w-3" />
            {error}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          A unique name for your project. This will be used to generate a URL-friendly slug.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="project-description">Description</Label>
        <Textarea
          id="project-description"
          placeholder="A brief description of what this project does..."
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          rows={3}
        />
        <p className="text-sm text-muted-foreground">
          Optional. Helps team members understand the project purpose.
        </p>
      </div>
    </div>
  )
}

// Step 2: Connect Repository
function ConnectRepoStep({
  repos,
  selectedRepo,
  isLoading,
  hasInstallation,
  installUrl,
  onSelectRepo,
  onRefresh,
}: {
  repos: GitHubRepo[]
  selectedRepo: GitHubRepo | null
  isLoading: boolean
  hasInstallation: boolean
  installUrl: string | null
  onSelectRepo: (repo: GitHubRepo | null) => void
  onRefresh: () => void
}) {
  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      </div>
    )
  }

  if (!hasInstallation) {
    return (
      <div className="flex flex-col items-center py-8 text-center">
        <div className="rounded-full bg-yellow-100 dark:bg-yellow-900 p-4">
          <Github className="h-12 w-12 text-yellow-600 dark:text-yellow-400" />
        </div>
        <h3 className="mt-4 text-lg font-semibold">GitHub App Not Installed</h3>
        <p className="mt-2 text-muted-foreground max-w-md">
          To connect a repository, you need to install the Otto Agent GitHub App on your GitHub account or organization.
        </p>
        <div className="mt-6 flex gap-3">
          {installUrl ? (
            <Button asChild>
              <a href={installUrl} target="_blank" rel="noopener noreferrer">
                <Github className="mr-2 h-4 w-4" />
                Install GitHub App
                <ExternalLink className="ml-2 h-4 w-4" />
              </a>
            </Button>
          ) : (
            <Button disabled>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading...
            </Button>
          )}
          <Button variant="outline" onClick={onRefresh}>
            Refresh
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {selectedRepo
            ? 'Click a different repository to change selection, or clear to deselect'
            : 'Select a repository to connect to your project'
          }
        </p>
        <div className="flex items-center gap-2">
          {selectedRepo && (
            <Button variant="ghost" size="sm" onClick={() => onSelectRepo(null)}>
              Clear selection
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onRefresh}>
            Refresh
          </Button>
        </div>
      </div>

      {repos.length === 0 ? (
        <div className="flex flex-col items-center py-8 text-center border rounded-lg border-dashed">
          <FolderKanban className="h-12 w-12 text-muted-foreground" />
          <p className="mt-4 text-muted-foreground">No repositories found</p>
          <p className="text-sm text-muted-foreground">
            Make sure you've granted access to your repositories
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-[400px] overflow-y-auto">
          {repos.map((repo) => (
            <button
              key={repo.id}
              type="button"
              onClick={() => onSelectRepo(selectedRepo?.id === repo.id ? null : repo)}
              className={`
                w-full flex items-center gap-3 p-3 rounded-lg border text-left transition-colors
                ${selectedRepo?.id === repo.id
                  ? 'border-primary bg-primary/5'
                  : 'border-border hover:border-primary/50 hover:bg-muted/50'
                }
              `}
            >
              <img
                src={repo.owner.avatarUrl}
                alt={repo.owner.login}
                className="h-8 w-8 rounded-full"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium truncate">{repo.fullName}</p>
                  {repo.private ? (
                    <Lock className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                  ) : (
                    <Unlock className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                  )}
                </div>
                {repo.description && (
                  <p className="text-sm text-muted-foreground truncate">
                    {repo.description}
                  </p>
                )}
              </div>
              {selectedRepo?.id === repo.id && (
                <Check className="h-5 w-5 text-primary flex-shrink-0" />
              )}
            </button>
          ))}
        </div>
      )}

      {selectedRepo ? (
        <div className="flex items-center justify-between pt-4 border-t bg-primary/5 -mx-4 px-4 py-3 rounded-b-lg">
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">Selected: {selectedRepo.fullName}</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSelectRepo(null)}
          >
            Change
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2 pt-4 border-t">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onSelectRepo(null)}
            disabled
          >
            Skip (no repository)
          </Button>
          <p className="text-xs text-muted-foreground">
            You can connect a repository later
          </p>
        </div>
      )}

      {/* Button to add more repositories via GitHub App configuration */}
      <div className="flex items-center justify-center pt-4 border-t">
        {installUrl ? (
          <Button variant="outline" size="sm" asChild>
            <a href={installUrl} target="_blank" rel="noopener noreferrer">
              <Github className="mr-2 h-4 w-4" />
              Add More Repositories
              <ExternalLink className="ml-2 h-4 w-4" />
            </a>
          </Button>
        ) : (
          <a
            href="https://github.com/settings/installations"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-muted-foreground hover:text-primary flex items-center gap-1"
          >
            <Settings className="h-3 w-3" />
            Manage repository access in GitHub Settings
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    </div>
  )
}

// Step 3: Configuration
function ConfigurationStep({
  selectedRepo,
  defaultBranch,
  defaultAgent,
  onBranchChange,
  onAgentChange,
}: {
  selectedRepo: GitHubRepo | null
  defaultBranch: string
  defaultAgent: 'claude' | 'openai'
  onBranchChange: (value: string) => void
  onAgentChange: (value: 'claude' | 'openai') => void
}) {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="default-branch">Default Branch</Label>
        <Input
          id="default-branch"
          placeholder="main"
          value={defaultBranch}
          onChange={(e) => onBranchChange(e.target.value)}
        />
        <p className="text-sm text-muted-foreground">
          {selectedRepo
            ? `Repository default: ${selectedRepo.defaultBranch}`
            : 'The branch agents will work on by default'
          }
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="default-agent">Default Agent</Label>
        <Select value={defaultAgent} onValueChange={(v) => onAgentChange(v as 'claude' | 'openai')}>
          <SelectTrigger id="default-agent">
            <SelectValue placeholder="Select an agent" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="claude">
              <div className="flex items-center gap-2">
                <span>Claude</span>
                <Badge variant="secondary" className="text-xs">Recommended</Badge>
              </div>
            </SelectItem>
            <SelectItem value="openai">OpenAI</SelectItem>
          </SelectContent>
        </Select>
        <p className="text-sm text-muted-foreground">
          The AI agent that will be used for autonomous coding tasks
        </p>
      </div>

      {selectedRepo && (
        <div className="rounded-lg border p-4 bg-muted/50">
          <h4 className="font-medium flex items-center gap-2">
            <Github className="h-4 w-4" />
            Connected Repository
          </h4>
          <p className="mt-1 text-sm text-muted-foreground">
            {selectedRepo.fullName}
          </p>
          <a
            href={selectedRepo.htmlUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            View on GitHub
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}
    </div>
  )
}

// Step 4: Initial PRD
function InitialPrdStep({
  prdContent,
  onPrdContentChange,
  error,
}: {
  prdContent: string
  onPrdContentChange: (value: string) => void
  error: string | null
}) {
  const examplePrd = `{
  "version": 1,
  "project": "My Project",
  "stories": [
    {
      "id": "US-001",
      "title": "Initial setup",
      "status": "open",
      "description": "Set up the initial project structure"
    }
  ]
}`

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="prd-content">PRD Content (JSON)</Label>
        <Textarea
          id="prd-content"
          placeholder={examplePrd}
          value={prdContent}
          onChange={(e) => onPrdContentChange(e.target.value)}
          rows={12}
          className="font-mono text-sm"
        />
        {error && (
          <p className="text-sm text-destructive flex items-center gap-1">
            <AlertCircle className="h-3 w-3" />
            {error}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Optional. Upload your PRD in Otto JSON format to pre-populate stories.
        </p>
      </div>

      <div className="rounded-lg border p-4 bg-muted/50">
        <h4 className="font-medium text-sm">PRD Format</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          The PRD should be a JSON object with a version number, project name, and optionally an array of stories.
          Each story should have an id, title, and optionally a description and status.
        </p>
      </div>
    </div>
  )
}

// Main component
export function NewProjectPage() {
  const { orgId, hasOrg } = useOrgContext()
  const navigate = useNavigate()

  // Wizard state
  const [currentStep, setCurrentStep] = useState<WizardStep>(1)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // Step 1: Project details
  const [projectName, setProjectName] = useState('')
  const [projectDescription, setProjectDescription] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)

  // Step 2: GitHub repo
  const [repos, setRepos] = useState<GitHubRepo[]>([])
  const [selectedRepo, setSelectedRepo] = useState<GitHubRepo | null>(null)
  const [isLoadingRepos, setIsLoadingRepos] = useState(true)
  const [hasInstallation, setHasInstallation] = useState(false)
  const [installUrl, setInstallUrl] = useState<string | null>(null)
  const [installationId, setInstallationId] = useState<string | null>(null)

  // Step 3: Configuration
  const [defaultBranch, setDefaultBranch] = useState('main')
  const [defaultAgent, setDefaultAgent] = useState<'claude' | 'openai'>('claude')

  // Step 4: PRD
  const [prdContent, setPrdContent] = useState('')
  const [prdError, setPrdError] = useState<string | null>(null)

  // Fetch GitHub installation and repos
  const fetchGitHubData = useCallback(async () => {
    if (!orgId) return

    setIsLoadingRepos(true)

    try {
      // Check installation status
      const installationData = await api.get<GitHubInstallationResponse>('/api/github/installation')

      // Always fetch install URL so users can add more repos
      try {
        const installData = await api.get<GitHubInstallUrlResponse>('/api/github/install-url')
        setInstallUrl(installData.installUrl)
      } catch {
        setInstallUrl(null)
      }

      if (installationData.installed && installationData.installation) {
        setHasInstallation(true)
        setInstallationId(installationData.installation.id)

        // Fetch repos
        try {
          const reposData = await api.get<GitHubReposResponse>('/api/github/repos')
          setRepos(reposData.repos)
        } catch (err) {
          console.error('Failed to fetch repos:', err)
          setRepos([])
        }
      } else {
        setHasInstallation(false)
        setRepos([])
      }
    } catch (err) {
      console.error('Failed to fetch GitHub data:', err)
      setHasInstallation(false)
      setRepos([])

      // Try to get install URL even if installation check failed
      try {
        const installData = await api.get<GitHubInstallUrlResponse>('/api/github/install-url')
        setInstallUrl(installData.installUrl)
      } catch {
        setInstallUrl(null)
      }
    } finally {
      setIsLoadingRepos(false)
    }
  }, [orgId])

  useEffect(() => {
    fetchGitHubData()
  }, [fetchGitHubData])

  // Update default branch when repo is selected
  useEffect(() => {
    if (selectedRepo) {
      setDefaultBranch(selectedRepo.defaultBranch)
    }
  }, [selectedRepo])

  // Validate current step
  const validateStep = (step: WizardStep): boolean => {
    switch (step) {
      case 1: {
        const error = validateProjectName(projectName)
        setNameError(error)
        return error === null
      }
      case 2:
        // Repo is optional
        return true
      case 3:
        // Configuration is optional with defaults
        return true
      case 4: {
        const validation = validatePrdContent(prdContent)
        setPrdError(validation.error ?? null)
        return validation.valid
      }
      default:
        return true
    }
  }

  // Navigate between steps
  const goToNextStep = () => {
    if (validateStep(currentStep) && currentStep < 4) {
      setCurrentStep((currentStep + 1) as WizardStep)
    }
  }

  const goToPreviousStep = () => {
    if (currentStep > 1) {
      setCurrentStep((currentStep - 1) as WizardStep)
    }
  }

  const goToStep = (step: WizardStep) => {
    if (step < currentStep) {
      setCurrentStep(step)
    }
  }

  // Submit the wizard
  const handleSubmit = async () => {
    // Validate all steps
    for (let step = 1; step <= 4; step++) {
      if (!validateStep(step as WizardStep)) {
        setCurrentStep(step as WizardStep)
        return
      }
    }

    setIsSubmitting(true)
    setSubmitError(null)

    try {
      // Create the project
      const projectData: {
        name: string
        description?: string
        githubRepoUrl?: string
        githubInstallationId?: string
        defaultBranch?: string
        defaultAgent?: 'claude' | 'openai'
      } = {
        name: projectName.trim(),
      }

      if (projectDescription.trim()) {
        projectData.description = projectDescription.trim()
      }

      if (selectedRepo) {
        projectData.githubRepoUrl = selectedRepo.cloneUrl
        if (installationId) {
          projectData.githubInstallationId = installationId
        }
      }

      if (defaultBranch.trim()) {
        projectData.defaultBranch = defaultBranch.trim()
      }

      projectData.defaultAgent = defaultAgent

      const response = await api.post<CreatedProject>('/api/projects', projectData)

      // If PRD content was provided, upload it
      if (prdContent.trim()) {
        const prdValidation = validatePrdContent(prdContent)
        if (prdValidation.valid && prdValidation.data) {
          try {
            await api.post(`/api/projects/${response.project.id}/prd`, prdValidation.data)
          } catch (prdErr) {
            console.error('Failed to upload PRD:', prdErr)
            // Don't fail the whole wizard, just note the error
          }
        }
      }

      // Navigate to the new project's PRD tab so user can see PRD generation progress
      navigate(`/projects/${response.project.id}?tab=prd`)
    } catch (err) {
      console.error('Failed to create project:', err)
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setSubmitError('A project with this name already exists. Please choose a different name.')
          setCurrentStep(1)
        } else {
          setSubmitError(err.message || 'Failed to create project')
        }
      } else {
        setSubmitError('An unexpected error occurred. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  // Show org selection prompt if no org
  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Users className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization from the menu to create a project.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold">Create New Project</h1>
        <p className="mt-2 text-muted-foreground">
          Set up your project in a few simple steps
        </p>
      </div>

      {/* Progress Indicator */}
      <StepIndicator currentStep={currentStep} onStepClick={goToStep} />

      {/* Error message */}
      {submitError && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive flex items-start gap-2">
          <AlertCircle className="h-5 w-5 flex-shrink-0 mt-0.5" />
          <p>{submitError}</p>
        </div>
      )}

      {/* Step Content */}
      <Card>
        <CardHeader>
          <CardTitle>
            {STEPS.find(s => s.step === currentStep)?.title}
          </CardTitle>
          <CardDescription>
            {currentStep === 1 && 'Enter basic information about your project'}
            {currentStep === 2 && 'Connect a GitHub repository to enable source control'}
            {currentStep === 3 && 'Configure default settings for your project'}
            {currentStep === 4 && 'Optionally upload an initial PRD to define your stories'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {currentStep === 1 && (
            <ProjectDetailsStep
              name={projectName}
              description={projectDescription}
              onNameChange={setProjectName}
              onDescriptionChange={setProjectDescription}
              error={nameError}
            />
          )}

          {currentStep === 2 && (
            <ConnectRepoStep
              repos={repos}
              selectedRepo={selectedRepo}
              isLoading={isLoadingRepos}
              hasInstallation={hasInstallation}
              installUrl={installUrl}
              onSelectRepo={setSelectedRepo}
              onRefresh={fetchGitHubData}
            />
          )}

          {currentStep === 3 && (
            <ConfigurationStep
              selectedRepo={selectedRepo}
              defaultBranch={defaultBranch}
              defaultAgent={defaultAgent}
              onBranchChange={setDefaultBranch}
              onAgentChange={setDefaultAgent}
            />
          )}

          {currentStep === 4 && (
            <InitialPrdStep
              prdContent={prdContent}
              onPrdContentChange={setPrdContent}
              error={prdError}
            />
          )}
        </CardContent>
      </Card>

      {/* Navigation */}
      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          onClick={goToPreviousStep}
          disabled={currentStep === 1}
        >
          <ChevronLeft className="mr-2 h-4 w-4" />
          Back
        </Button>

        {currentStep < 4 ? (
          <Button onClick={goToNextStep}>
            Next
            <ChevronRight className="ml-2 h-4 w-4" />
          </Button>
        ) : (
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating...
              </>
            ) : (
              <>
                Create Project
                <Check className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  )
}
