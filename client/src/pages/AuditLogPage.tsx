/**
 * Audit Log Page
 * Displays organization audit logs with filtering and export for compliance
 */

import { useState, useEffect, useCallback } from 'react'
import { useOrganization } from '@clerk/clerk-react'
import { useOrgContext } from '../hooks/useOrgContext'
import { api } from '../lib/api'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import { Skeleton } from '../components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../components/ui/select'
import { Badge } from '../components/ui/badge'
import {
  FileText,
  Download,
  Filter,
  ChevronLeft,
  ChevronRight,
  Calendar,
  User,
  Activity,
  Box,
  Shield,
  RefreshCw,
} from 'lucide-react'

// Types
interface AuditLogEntry {
  id: string
  userId: string | null
  userName: string | null
  userEmail: string | null
  action: string
  resourceType: string
  resourceId: string | null
  metadata: unknown
  ipAddress: string | null
  createdAt: string
}

interface FilterUser {
  id: string
  name: string | null
  email: string
}

interface FiltersResponse {
  actions: string[]
  resourceTypes: string[]
  users: FilterUser[]
}

interface AuditLogsResponse {
  logs: AuditLogEntry[]
  total: number
  pagination: {
    limit: number
    offset: number
    hasMore: boolean
  }
}

// Constants
const PAGE_SIZE = 50

// Helper functions
function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatAction(action: string): string {
  return action.replace(/\./g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

function getActionBadgeVariant(action: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (action.includes('create') || action.includes('add')) return 'default'
  if (action.includes('delete') || action.includes('remove')) return 'destructive'
  if (action.includes('update') || action.includes('edit')) return 'secondary'
  return 'outline'
}

// Loading skeleton
function TableSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3, 4, 5].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}

// Filter section component
function FilterSection({
  filters,
  startDate,
  endDate,
  selectedUser,
  selectedAction,
  selectedResourceType,
  onStartDateChange,
  onEndDateChange,
  onUserChange,
  onActionChange,
  onResourceTypeChange,
  onClearFilters,
}: {
  filters: FiltersResponse | null
  startDate: string
  endDate: string
  selectedUser: string
  selectedAction: string
  selectedResourceType: string
  onStartDateChange: (value: string) => void
  onEndDateChange: (value: string) => void
  onUserChange: (value: string) => void
  onActionChange: (value: string) => void
  onResourceTypeChange: (value: string) => void
  onClearFilters: () => void
}) {
  const hasFilters =
    startDate || endDate || selectedUser || selectedAction || selectedResourceType

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4" />
            <CardTitle className="text-base">Filters</CardTitle>
          </div>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={onClearFilters}>
              Clear All
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {/* Date Range */}
          <div className="space-y-2">
            <Label className="flex items-center gap-1 text-sm">
              <Calendar className="h-3 w-3" />
              Start Date
            </Label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => onStartDateChange(e.target.value)}
              className="h-9"
            />
          </div>
          <div className="space-y-2">
            <Label className="flex items-center gap-1 text-sm">
              <Calendar className="h-3 w-3" />
              End Date
            </Label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => onEndDateChange(e.target.value)}
              className="h-9"
            />
          </div>

          {/* User Filter */}
          <div className="space-y-2">
            <Label className="flex items-center gap-1 text-sm">
              <User className="h-3 w-3" />
              User
            </Label>
            <Select value={selectedUser} onValueChange={onUserChange}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="All users" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All users</SelectItem>
                {filters?.users.map((user) => (
                  <SelectItem key={user.id} value={user.id}>
                    {user.name || user.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Action Filter */}
          <div className="space-y-2">
            <Label className="flex items-center gap-1 text-sm">
              <Activity className="h-3 w-3" />
              Action
            </Label>
            <Select value={selectedAction} onValueChange={onActionChange}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="All actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All actions</SelectItem>
                {filters?.actions.map((action) => (
                  <SelectItem key={action} value={action}>
                    {formatAction(action)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Resource Type Filter */}
          <div className="space-y-2">
            <Label className="flex items-center gap-1 text-sm">
              <Box className="h-3 w-3" />
              Resource Type
            </Label>
            <Select value={selectedResourceType} onValueChange={onResourceTypeChange}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="All types" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {filters?.resourceTypes.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type.charAt(0).toUpperCase() + type.slice(1)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

// Main AuditLogPage component
export function AuditLogPage() {
  const { organization, isLoaded: isOrgLoaded, membership } = useOrganization()
  const { orgId } = useOrgContext()

  // State
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isExporting, setIsExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Filters state
  const [filters, setFilters] = useState<FiltersResponse | null>(null)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [selectedUser, setSelectedUser] = useState('all')
  const [selectedAction, setSelectedAction] = useState('all')
  const [selectedResourceType, setSelectedResourceType] = useState('all')

  // Check if current user is admin or owner
  const currentUserRole = membership?.role
  const isAdmin =
    currentUserRole === 'org:admin' ||
    currentUserRole === 'admin' ||
    currentUserRole === 'org:owner' ||
    currentUserRole === 'owner'

  // Fetch filter options
  const fetchFilters = useCallback(async () => {
    if (!orgId) return

    try {
      const response = await api.get<FiltersResponse>(
        `/api/orgs/${orgId}/audit-log/filters`
      )
      setFilters(response)
    } catch (err) {
      console.error('Failed to fetch filters:', err)
      // Don't set error for filters - not critical
    }
  }, [orgId])

  // Fetch audit logs
  const fetchLogs = useCallback(async () => {
    if (!orgId) return

    setIsLoading(true)
    setError(null)

    try {
      const params = new URLSearchParams()
      params.set('limit', String(PAGE_SIZE))
      params.set('offset', String(page * PAGE_SIZE))

      if (startDate) {
        params.set('startDate', new Date(startDate).toISOString())
      }
      if (endDate) {
        // Set end date to end of day
        const end = new Date(endDate)
        end.setHours(23, 59, 59, 999)
        params.set('endDate', end.toISOString())
      }
      if (selectedUser && selectedUser !== 'all') {
        params.set('userId', selectedUser)
      }
      if (selectedAction && selectedAction !== 'all') {
        params.set('action', selectedAction)
      }
      if (selectedResourceType && selectedResourceType !== 'all') {
        params.set('resourceType', selectedResourceType)
      }

      const response = await api.get<AuditLogsResponse>(
        `/api/orgs/${orgId}/audit-log?${params.toString()}`
      )
      setLogs(response.logs)
      setTotal(response.total)
    } catch (err) {
      console.error('Failed to fetch audit logs:', err)
      setError(err instanceof Error ? err.message : 'Failed to load audit logs')
    } finally {
      setIsLoading(false)
    }
  }, [orgId, page, startDate, endDate, selectedUser, selectedAction, selectedResourceType])

  // Export to CSV
  const handleExport = async () => {
    if (!orgId) return

    setIsExporting(true)
    setError(null)

    try {
      const params = new URLSearchParams()

      if (startDate) {
        params.set('startDate', new Date(startDate).toISOString())
      }
      if (endDate) {
        const end = new Date(endDate)
        end.setHours(23, 59, 59, 999)
        params.set('endDate', end.toISOString())
      }
      if (selectedUser && selectedUser !== 'all') {
        params.set('userId', selectedUser)
      }
      if (selectedAction && selectedAction !== 'all') {
        params.set('action', selectedAction)
      }
      if (selectedResourceType && selectedResourceType !== 'all') {
        params.set('resourceType', selectedResourceType)
      }

      // Fetch as blob via native fetch (api client doesn't support blob responses)
      const token = localStorage.getItem('otto_api_token')
      const response = await fetch(
        `/api/orgs/${orgId}/audit-log/export?${params.toString()}`,
        {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'x-org-id': orgId,
          },
        }
      )

      if (!response.ok) {
        throw new Error('Export failed')
      }

      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `audit-log-${new Date().toISOString().split('T')[0]}.csv`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Failed to export audit logs:', err)
      setError(err instanceof Error ? err.message : 'Failed to export audit logs')
    } finally {
      setIsExporting(false)
    }
  }

  // Clear all filters
  const handleClearFilters = () => {
    setStartDate('')
    setEndDate('')
    setSelectedUser('all')
    setSelectedAction('all')
    setSelectedResourceType('all')
    setPage(0)
  }

  // Reset page when filters change
  useEffect(() => {
    setPage(0)
  }, [startDate, endDate, selectedUser, selectedAction, selectedResourceType])

  // Load data when org changes
  useEffect(() => {
    if (isOrgLoaded && orgId && isAdmin) {
      fetchFilters()
      fetchLogs()
    }
  }, [isOrgLoaded, orgId, isAdmin, fetchFilters, fetchLogs])

  // Calculate pagination
  const totalPages = Math.ceil(total / PAGE_SIZE)
  const hasNextPage = page < totalPages - 1
  const hasPrevPage = page > 0

  // Loading state
  if (!isOrgLoaded) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Audit Log</h1>
          <p className="mt-2 text-muted-foreground">
            Track all organization actions for compliance
          </p>
        </div>
        <TableSkeleton />
      </div>
    )
  }

  // No organization selected
  if (!organization) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Audit Log</h1>
          <p className="mt-2 text-muted-foreground">
            Track all organization actions for compliance
          </p>
        </div>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <FileText className="h-12 w-12 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-medium">No Organization Selected</h3>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              Please select an organization to view audit logs.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // Not admin
  if (!isAdmin) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold">Audit Log</h1>
          <p className="mt-2 text-muted-foreground">
            Track all organization actions for compliance
          </p>
        </div>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Shield className="h-12 w-12 text-muted-foreground" />
            <h3 className="mt-4 text-lg font-medium">Access Denied</h3>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              Only organization administrators can access audit logs.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Audit Log</h1>
          <p className="mt-2 text-muted-foreground">
            Track all actions in {organization.name} for compliance
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={fetchLogs}
            disabled={isLoading}
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            onClick={handleExport}
            disabled={isExporting || isLoading || logs.length === 0}
          >
            <Download className="h-4 w-4" />
            {isExporting ? 'Exporting...' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {/* Error display */}
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* Filters */}
      <FilterSection
        filters={filters}
        startDate={startDate}
        endDate={endDate}
        selectedUser={selectedUser}
        selectedAction={selectedAction}
        selectedResourceType={selectedResourceType}
        onStartDateChange={setStartDate}
        onEndDateChange={setEndDate}
        onUserChange={setSelectedUser}
        onActionChange={setSelectedAction}
        onResourceTypeChange={setSelectedResourceType}
        onClearFilters={handleClearFilters}
      />

      {/* Audit Log Table */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Activity History</CardTitle>
              <CardDescription>
                {total} {total === 1 ? 'entry' : 'entries'} found
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <TableSkeleton />
          ) : logs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12">
              <FileText className="h-12 w-12 text-muted-foreground" />
              <h3 className="mt-4 text-lg font-medium">No Audit Logs</h3>
              <p className="mt-2 text-center text-sm text-muted-foreground">
                {startDate || endDate || selectedUser !== 'all' || selectedAction !== 'all' || selectedResourceType !== 'all'
                  ? 'No logs match your current filters. Try adjusting them.'
                  : 'No activity has been recorded yet.'}
              </p>
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead>IP Address</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {formatDate(log.createdAt)}
                      </TableCell>
                      <TableCell>
                        <div>
                          <p className="font-medium">
                            {log.userName || 'System'}
                          </p>
                          {log.userEmail && (
                            <p className="text-xs text-muted-foreground">
                              {log.userEmail}
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={getActionBadgeVariant(log.action)}>
                          {formatAction(log.action)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div>
                          <p className="font-medium capitalize">
                            {log.resourceType}
                          </p>
                          {log.resourceId && (
                            <p className="text-xs text-muted-foreground font-mono">
                              {log.resourceId.substring(0, 8)}...
                            </p>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground font-mono text-sm">
                        {log.ipAddress || '-'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between mt-4 pt-4 border-t">
                  <p className="text-sm text-muted-foreground">
                    Showing {page * PAGE_SIZE + 1} -{' '}
                    {Math.min((page + 1) * PAGE_SIZE, total)} of {total}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage(page - 1)}
                      disabled={!hasPrevPage}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </Button>
                    <span className="text-sm text-muted-foreground">
                      Page {page + 1} of {totalPages}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage(page + 1)}
                      disabled={!hasNextPage}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
