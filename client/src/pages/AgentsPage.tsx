/**
 * Agents Page
 * Displays agent pool, orchestration status, and active work assignments
 */

import { useState, useEffect, useCallback } from 'react'
import { useOrgContext } from '@/hooks/useOrgContext'
import { api } from '@/lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Bot,
  Play,
  Pause,
  RefreshCw,
  Users,
  Zap,
  CheckCircle2,
  Clock,
  AlertCircle,
  Activity,
} from 'lucide-react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'

// Types
interface OrchestratorStatus {
  isRunning: boolean
  startedAt: string | null
  activeProjects: number
  totalRunsInProgress: number
  lastPollAt: string | null
  config: {
    pollIntervalMs: number
    maxConcurrentProjects: number
  }
}

interface AgentCapacity {
  agentId: string
  agentName: string
  agentType: string
  isAvailable: boolean
  currentWorkCount: number
  maxConcurrent: number
}

interface WorkloadSummary {
  totalAgents: number
  activeAgents: number
  idleAgents: number
  totalActiveRuns: number
  agentsByType: Record<string, { total: number; active: number }>
}

interface ActiveWork {
  assignmentId: string
  agentId: string
  agentName: string
  agentType: string
  projectId: string
  storyId: string | null
  runId: string | null
  status: string
  runStatus: string | null
  assignedAt: string
  startedAt: string | null
}

interface PriorityLevel {
  name: string
  value: number
  description: string
}

// Helper functions
function formatRelativeTime(dateString: string): string {
  const date = new Date(dateString)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  const diffSec = Math.floor(diffMs / 1000)
  const diffMin = Math.floor(diffSec / 60)
  const diffHour = Math.floor(diffMin / 60)

  if (diffSec < 60) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  if (diffHour < 24) return `${diffHour}h ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function getAgentTypeColor(type: string): string {
  const colors: Record<string, string> = {
    pm: 'bg-purple-500',
    frontend: 'bg-blue-500',
    backend: 'bg-green-500',
    devops: 'bg-orange-500',
    qa: 'bg-yellow-500',
    fullstack: 'bg-cyan-500',
  }
  return colors[type.toLowerCase()] || 'bg-gray-500'
}

function getStatusBadgeVariant(status: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'assigned':
    case 'working':
      return 'default'
    case 'completed':
      return 'secondary'
    case 'failed':
      return 'destructive'
    default:
      return 'outline'
  }
}

// Loading skeletons
function SummaryCardSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-24" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-8 w-16" />
        <Skeleton className="mt-2 h-3 w-32" />
      </CardContent>
    </Card>
  )
}

function AgentCardSkeleton() {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-3 w-16" />
        </div>
      </div>
    </Card>
  )
}

function TableSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3].map((i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border p-3">
          <Skeleton className="h-8 w-8 rounded-full" />
          <div className="flex-1 space-y-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>
      ))}
    </div>
  )
}

export function AgentsPage() {
  const { hasOrg } = useOrgContext()

  // State
  const [orchestratorStatus, setOrchestratorStatus] = useState<OrchestratorStatus | null>(null)
  const [workloadSummary, setWorkloadSummary] = useState<WorkloadSummary | null>(null)
  const [activeWork, setActiveWork] = useState<ActiveWork[]>([])
  const [priorityLevels, setPriorityLevels] = useState<PriorityLevel[]>([])

  const [isLoadingStatus, setIsLoadingStatus] = useState(true)
  const [isLoadingWorkload, setIsLoadingWorkload] = useState(true)
  const [isLoadingActiveWork, setIsLoadingActiveWork] = useState(true)
  const [isStartingOrStopping, setIsStartingOrStopping] = useState(false)

  const [error, setError] = useState<string | null>(null)

  // Fetch orchestrator status
  const fetchStatus = useCallback(async () => {
    setIsLoadingStatus(true)
    try {
      const data = await api.get<OrchestratorStatus>('/api/orchestration/status')
      setOrchestratorStatus(data)
    } catch (err) {
      console.error('Failed to fetch orchestrator status:', err)
      setError('Failed to load orchestrator status')
    } finally {
      setIsLoadingStatus(false)
    }
  }, [])

  // Fetch workload summary
  const fetchWorkload = useCallback(async () => {
    setIsLoadingWorkload(true)
    try {
      const data = await api.get<WorkloadSummary>('/api/orchestration/agents/workload')
      setWorkloadSummary(data)
    } catch (err) {
      console.error('Failed to fetch workload:', err)
    } finally {
      setIsLoadingWorkload(false)
    }
  }, [])

  // Fetch active work
  const fetchActiveWork = useCallback(async () => {
    setIsLoadingActiveWork(true)
    try {
      const data = await api.get<{ count: number; work: ActiveWork[] }>('/api/orchestration/agents/active-work')
      setActiveWork(data.work)
    } catch (err) {
      console.error('Failed to fetch active work:', err)
    } finally {
      setIsLoadingActiveWork(false)
    }
  }, [])

  // Fetch priority levels
  const fetchPriorityLevels = useCallback(async () => {
    try {
      const data = await api.get<{ levels: PriorityLevel[] }>('/api/orchestration/priority-levels')
      setPriorityLevels(data.levels)
    } catch (err) {
      console.error('Failed to fetch priority levels:', err)
    }
  }, [])

  // Fetch all data
  const fetchAllData = useCallback(async () => {
    setError(null)
    await Promise.all([fetchStatus(), fetchWorkload(), fetchActiveWork(), fetchPriorityLevels()])
  }, [fetchStatus, fetchWorkload, fetchActiveWork, fetchPriorityLevels])

  useEffect(() => {
    if (hasOrg) {
      fetchAllData()
    }
  }, [hasOrg, fetchAllData])

  // Auto-refresh every 10 seconds
  useEffect(() => {
    if (!hasOrg) return

    const interval = setInterval(fetchAllData, 10000)
    return () => clearInterval(interval)
  }, [hasOrg, fetchAllData])

  // Start orchestrator
  const handleStart = async () => {
    setIsStartingOrStopping(true)
    try {
      await api.post('/api/orchestration/start')
      await fetchStatus()
    } catch (err) {
      console.error('Failed to start orchestrator:', err)
      setError('Failed to start orchestrator')
    } finally {
      setIsStartingOrStopping(false)
    }
  }

  // Stop orchestrator
  const handleStop = async () => {
    setIsStartingOrStopping(true)
    try {
      await api.post('/api/orchestration/stop')
      await fetchStatus()
    } catch (err) {
      console.error('Failed to stop orchestrator:', err)
      setError('Failed to stop orchestrator')
    } finally {
      setIsStartingOrStopping(false)
    }
  }

  if (!hasOrg) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Bot className="mx-auto h-12 w-12 text-muted-foreground" />
          <h1 className="mt-4 text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization to view agents.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold">Agents</h1>
          <p className="mt-2 text-muted-foreground">
            Manage autonomous agents and orchestration
          </p>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" onClick={fetchAllData}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* Orchestrator Status Card */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Zap className="h-5 w-5" />
                Orchestration Status
              </CardTitle>
              <CardDescription>
                Autonomous agent orchestration system
              </CardDescription>
            </div>
            <div className="flex gap-2">
              {isLoadingStatus ? (
                <Skeleton className="h-9 w-20" />
              ) : orchestratorStatus?.isRunning ? (
                <Button
                  variant="outline"
                  onClick={handleStop}
                  disabled={isStartingOrStopping}
                >
                  {isStartingOrStopping ? (
                    <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Pause className="mr-2 h-4 w-4" />
                  )}
                  Pause
                </Button>
              ) : (
                <Button
                  onClick={handleStart}
                  disabled={isStartingOrStopping}
                >
                  {isStartingOrStopping ? (
                    <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="mr-2 h-4 w-4" />
                  )}
                  Start
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoadingStatus ? (
            <div className="grid gap-4 md:grid-cols-4">
              <SummaryCardSkeleton />
              <SummaryCardSkeleton />
              <SummaryCardSkeleton />
              <SummaryCardSkeleton />
            </div>
          ) : orchestratorStatus ? (
            <div className="grid gap-4 md:grid-cols-4">
              <div className="rounded-lg border p-4">
                <div className="flex items-center gap-2">
                  {orchestratorStatus.isRunning ? (
                    <CheckCircle2 className="h-5 w-5 text-green-500" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-yellow-500" />
                  )}
                  <span className="text-sm text-muted-foreground">Status</span>
                </div>
                <p className={`mt-2 text-xl font-bold ${orchestratorStatus.isRunning ? 'text-green-500' : 'text-yellow-500'}`}>
                  {orchestratorStatus.isRunning ? 'Running' : 'Paused'}
                </p>
              </div>

              <div className="rounded-lg border p-4">
                <div className="flex items-center gap-2">
                  <Activity className="h-5 w-5 text-blue-500" />
                  <span className="text-sm text-muted-foreground">Active Projects</span>
                </div>
                <p className="mt-2 text-xl font-bold">{orchestratorStatus.activeProjects}</p>
              </div>

              <div className="rounded-lg border p-4">
                <div className="flex items-center gap-2">
                  <Play className="h-5 w-5 text-purple-500" />
                  <span className="text-sm text-muted-foreground">Runs In Progress</span>
                </div>
                <p className="mt-2 text-xl font-bold">{orchestratorStatus.totalRunsInProgress}</p>
              </div>

              <div className="rounded-lg border p-4">
                <div className="flex items-center gap-2">
                  <Clock className="h-5 w-5 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">Last Poll</span>
                </div>
                <p className="mt-2 text-sm font-medium">
                  {orchestratorStatus.lastPollAt
                    ? formatRelativeTime(orchestratorStatus.lastPollAt)
                    : 'Never'}
                </p>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Agent Pool Summary */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Agent Pool
          </CardTitle>
          <CardDescription>
            Available agents by type
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoadingWorkload ? (
            <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <AgentCardSkeleton key={i} />
              ))}
            </div>
          ) : workloadSummary ? (
            <>
              <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-6">
                {Object.entries(workloadSummary.agentsByType).map(([type, stats]) => (
                  <div
                    key={type}
                    className="flex flex-col items-center rounded-lg border p-4"
                  >
                    <div className={`flex h-12 w-12 items-center justify-center rounded-full ${getAgentTypeColor(type)} text-white`}>
                      <Bot className="h-6 w-6" />
                    </div>
                    <p className="mt-2 font-medium capitalize">{type}</p>
                    <p className="text-sm text-muted-foreground">
                      {stats.active} / {stats.total} active
                    </p>
                  </div>
                ))}
              </div>

              <div className="mt-4 flex items-center justify-between rounded-lg bg-muted/50 p-4">
                <div className="flex items-center gap-6">
                  <div>
                    <span className="text-sm text-muted-foreground">Total Agents: </span>
                    <span className="font-bold">{workloadSummary.totalAgents}</span>
                  </div>
                  <div>
                    <span className="text-sm text-muted-foreground">Active: </span>
                    <span className="font-bold text-green-500">{workloadSummary.activeAgents}</span>
                  </div>
                  <div>
                    <span className="text-sm text-muted-foreground">Active Runs: </span>
                    <span className="font-bold">{workloadSummary.totalActiveRuns}</span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center py-8 text-center">
              <Bot className="h-12 w-12 text-muted-foreground" />
              <p className="mt-4 text-lg font-medium">No agents configured</p>
              <p className="text-sm text-muted-foreground">
                Create agents in your project settings to enable orchestration
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Tabs for Active Work and Priority Info */}
      <Tabs defaultValue="active-work">
        <TabsList>
          <TabsTrigger value="active-work">
            Active Work
            {activeWork.length > 0 && (
              <Badge variant="secondary" className="ml-2">
                {activeWork.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="priority-levels">Priority Levels</TabsTrigger>
        </TabsList>

        {/* Active Work Tab */}
        <TabsContent value="active-work" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Currently Active Work</CardTitle>
              <CardDescription>
                Work assignments currently being processed by agents
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingActiveWork ? (
                <TableSkeleton />
              ) : activeWork.length === 0 ? (
                <div className="flex flex-col items-center py-8 text-center">
                  <CheckCircle2 className="h-12 w-12 text-muted-foreground" />
                  <p className="mt-4 text-lg font-medium">No active work</p>
                  <p className="text-sm text-muted-foreground">
                    Agents are idle - activate a project to start orchestration
                  </p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Agent</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Story</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Run Status</TableHead>
                      <TableHead>Duration</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeWork.map((work) => (
                      <TableRow key={work.assignmentId}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <div className={`h-2 w-2 rounded-full ${getAgentTypeColor(work.agentType)}`} />
                            <span className="font-medium">{work.agentName}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="capitalize">
                            {work.agentType}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {work.storyId ? (
                            <span className="font-mono text-sm">{work.storyId.slice(0, 8)}...</span>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={getStatusBadgeVariant(work.status)}>
                            {work.status}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {work.runStatus ? (
                            <Badge variant="secondary">{work.runStatus}</Badge>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-sm text-muted-foreground">
                            {work.startedAt
                              ? formatRelativeTime(work.startedAt)
                              : work.assignedAt
                                ? `assigned ${formatRelativeTime(work.assignedAt)}`
                                : '-'}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Priority Levels Tab */}
        <TabsContent value="priority-levels" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Story Priority Levels</CardTitle>
              <CardDescription>
                Stories are processed in priority order (highest first)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {priorityLevels.map((level) => (
                  <div
                    key={level.name}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-muted font-bold"
                      >
                        {level.value}
                      </div>
                      <div>
                        <p className="font-medium">{level.name}</p>
                        <p className="text-sm text-muted-foreground">{level.description}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
