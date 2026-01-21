/**
 * Billing Page
 * Displays billing information including usage, payment methods, and invoices
 */

import { useState, useEffect, useCallback } from 'react'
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
  CreditCard,
  Download,
  ExternalLink,
  AlertCircle,
  TrendingUp,
  Coins,
  Zap,
  Calendar,
} from 'lucide-react'

// Types for API responses
interface BillingSummary {
  currentPeriodStart: string
  currentPeriodEnd: string
  nextBillingDate: string | null
  totalUsage: {
    runs: number
    tokens: number
    cost: number
  }
  hasPaymentMethod: boolean
  stripeCustomerId: string | null
}

interface PaymentMethod {
  id: string
  type: string
  brand: string | null
  last4: string | null
  expMonth: number | null
  expYear: number | null
  isDefault: boolean
}

interface Invoice {
  id: string
  number: string | null
  status: string
  amountDue: number
  amountPaid: number
  currency: string
  periodStart: string
  periodEnd: string
  createdAt: string
  paidAt: string | null
  hostedInvoiceUrl: string | null
  invoicePdfUrl: string | null
}

interface UsageRecord {
  id: string
  runId: string
  tokensUsed: number
  cost: string
  recordedAt: string
}

interface UsageResponse {
  records: UsageRecord[]
  total: number
  aggregation: {
    totalTokens: number
    totalCost: number
    recordCount: number
  }
  pagination: {
    limit: number
    offset: number
    hasMore: boolean
  }
}

// Helper functions
function formatCurrency(amount: number, currency: string = 'usd'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount / 100) // Stripe amounts are in cents
}

function formatCost(cost: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(cost)
}

function formatTokens(tokens: number): string {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(2)}M`
  }
  if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(1)}K`
  }
  return tokens.toString()
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function getStatusBadgeClass(status: string): string {
  switch (status.toLowerCase()) {
    case 'paid':
      return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
    case 'open':
    case 'pending':
      return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200'
    case 'uncollectible':
    case 'void':
      return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200'
    default:
      return 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200'
  }
}

// Loading skeleton components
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

function PaymentMethodSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-48" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-12 w-full" />
      </CardContent>
    </Card>
  )
}

function InvoicesTableSkeleton() {
  return (
    <div className="space-y-2">
      {[1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}

// No payment method prompt component
function NoPaymentMethodPrompt({ onSetup }: { onSetup: () => void }) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center justify-center py-8">
        <AlertCircle className="h-12 w-12 text-muted-foreground" />
        <h3 className="mt-4 text-lg font-medium">No Payment Method</h3>
        <p className="mt-2 text-center text-sm text-muted-foreground">
          Add a payment method to continue using Otto Cloud after your free tier.
        </p>
        <Button onClick={onSetup} className="mt-4">
          <CreditCard className="mr-2 h-4 w-4" />
          Add Payment Method
        </Button>
      </CardContent>
    </Card>
  )
}

// Usage Chart component (simple bar chart using CSS)
function UsageChart({ records }: { records: UsageRecord[] }) {
  if (records.length === 0) {
    return (
      <div className="flex h-32 items-center justify-center text-muted-foreground">
        No usage data yet
      </div>
    )
  }

  // Group usage by day for the last 7 days
  const now = new Date()
  const days: { date: string; tokens: number; label: string }[] = []

  for (let i = 6; i >= 0; i--) {
    const date = new Date(now)
    date.setDate(date.getDate() - i)
    const dateStr = date.toISOString().split('T')[0]
    const dayRecords = records.filter(
      (r) => r.recordedAt.split('T')[0] === dateStr
    )
    const tokens = dayRecords.reduce((sum, r) => sum + r.tokensUsed, 0)
    days.push({
      date: dateStr,
      tokens,
      label: date.toLocaleDateString('en-US', { weekday: 'short' }),
    })
  }

  const maxTokens = Math.max(...days.map((d) => d.tokens), 1)

  return (
    <div className="flex h-32 items-end justify-between gap-2">
      {days.map((day) => (
        <div key={day.date} className="flex flex-1 flex-col items-center gap-1">
          <div
            className="w-full rounded-t bg-primary transition-all hover:bg-primary/80"
            style={{
              height: `${(day.tokens / maxTokens) * 100}%`,
              minHeight: day.tokens > 0 ? '4px' : '2px',
            }}
            title={`${formatTokens(day.tokens)} tokens`}
          />
          <span className="text-xs text-muted-foreground">{day.label}</span>
        </div>
      ))}
    </div>
  )
}

export function BillingPage() {
  const { orgId, hasOrg, orgName } = useOrgContext()

  const [summary, setSummary] = useState<BillingSummary | null>(null)
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [usageRecords, setUsageRecords] = useState<UsageRecord[]>([])

  const [isLoadingSummary, setIsLoadingSummary] = useState(true)
  const [isLoadingPayment, setIsLoadingPayment] = useState(true)
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(true)
  const [isLoadingUsage, setIsLoadingUsage] = useState(true)
  const [isUpdatingPayment, setIsUpdatingPayment] = useState(false)

  const [error, setError] = useState<string | null>(null)

  // Fetch billing data
  const fetchBillingData = useCallback(async () => {
    if (!orgId) return

    setError(null)

    // Fetch summary
    setIsLoadingSummary(true)
    try {
      const summaryData = await api.get<BillingSummary>(
        `/api/orgs/${orgId}/billing/summary`
      )
      setSummary(summaryData)
    } catch (err) {
      console.error('Failed to fetch billing summary:', err)
      setError('Failed to load billing summary')
    } finally {
      setIsLoadingSummary(false)
    }

    // Fetch payment methods
    setIsLoadingPayment(true)
    try {
      const paymentData = await api.get<{ paymentMethods: PaymentMethod[] }>(
        `/api/orgs/${orgId}/billing/payment-methods`
      )
      setPaymentMethods(paymentData.paymentMethods)
    } catch (err) {
      console.error('Failed to fetch payment methods:', err)
    } finally {
      setIsLoadingPayment(false)
    }

    // Fetch invoices
    setIsLoadingInvoices(true)
    try {
      const invoiceData = await api.get<{ invoices: Invoice[] }>(
        `/api/orgs/${orgId}/billing/invoices`
      )
      setInvoices(invoiceData.invoices)
    } catch (err) {
      console.error('Failed to fetch invoices:', err)
    } finally {
      setIsLoadingInvoices(false)
    }

    // Fetch usage records
    setIsLoadingUsage(true)
    try {
      // Get usage for current month
      const now = new Date()
      const startDate = new Date(now.getFullYear(), now.getMonth(), 1)
      const usageData = await api.get<UsageResponse>(
        `/api/orgs/${orgId}/usage?startDate=${startDate.toISOString()}&limit=100`
      )
      setUsageRecords(usageData.records)
    } catch (err) {
      console.error('Failed to fetch usage records:', err)
    } finally {
      setIsLoadingUsage(false)
    }
  }, [orgId])

  useEffect(() => {
    fetchBillingData()
  }, [fetchBillingData])

  // Handle payment method update
  const handleUpdatePaymentMethod = async () => {
    if (!orgId) return

    setIsUpdatingPayment(true)
    try {
      const result = await api.post<{ url: string }>('/api/stripe/checkout', {
        successUrl: `${window.location.origin}/billing?success=true`,
        cancelUrl: `${window.location.origin}/billing?canceled=true`,
        mode: 'setup',
      })

      // Redirect to Stripe checkout
      window.location.href = result.url
    } catch (err) {
      console.error('Failed to create checkout session:', err)
      setError('Failed to open payment setup. Please try again.')
    } finally {
      setIsUpdatingPayment(false)
    }
  }

  // Check for success/cancel URL params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('success') === 'true') {
      // Refresh data after successful payment setup
      fetchBillingData()
      // Clean URL
      window.history.replaceState({}, '', '/billing')
    } else if (params.get('canceled') === 'true') {
      // Clean URL
      window.history.replaceState({}, '', '/billing')
    }
  }, [fetchBillingData])

  if (!hasOrg) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold">Select an Organization</h1>
          <p className="mt-2 text-muted-foreground">
            Please select an organization to view billing information.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="container mx-auto py-8 px-4">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Billing</h1>
        <p className="mt-2 text-muted-foreground">
          Manage billing and view usage for {orgName}
        </p>
      </div>

      {error && (
        <div className="mb-6 rounded-lg border border-destructive bg-destructive/10 p-4 text-destructive">
          {error}
        </div>
      )}

      {/* Usage Summary Cards */}
      <div className="mb-8 grid gap-4 md:grid-cols-4">
        {isLoadingSummary ? (
          <>
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
            <SummaryCardSkeleton />
          </>
        ) : summary ? (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Zap className="h-4 w-4" />
                  Runs This Period
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{summary.totalUsage.runs}</p>
                <p className="text-xs text-muted-foreground">
                  {formatDate(summary.currentPeriodStart)} - {formatDate(summary.currentPeriodEnd)}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <TrendingUp className="h-4 w-4" />
                  Tokens Used
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{formatTokens(summary.totalUsage.tokens)}</p>
                <p className="text-xs text-muted-foreground">
                  Total this billing period
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Coins className="h-4 w-4" />
                  Estimated Cost
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">{formatCost(summary.totalUsage.cost)}</p>
                <p className="text-xs text-muted-foreground">
                  Current period usage
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center gap-1">
                  <Calendar className="h-4 w-4" />
                  Next Billing Date
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-bold">
                  {summary.nextBillingDate
                    ? formatDate(summary.nextBillingDate)
                    : 'N/A'}
                </p>
                <p className="text-xs text-muted-foreground">
                  Monthly billing cycle
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>

      {/* Usage Chart */}
      <Card className="mb-8">
        <CardHeader>
          <CardTitle>Usage Over Time</CardTitle>
          <CardDescription>Token usage for the last 7 days</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoadingUsage ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <UsageChart records={usageRecords} />
          )}
        </CardContent>
      </Card>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* Payment Method */}
        <div>
          <h2 className="mb-4 text-xl font-semibold">Payment Method</h2>
          {isLoadingPayment ? (
            <PaymentMethodSkeleton />
          ) : paymentMethods.length === 0 ? (
            <NoPaymentMethodPrompt onSetup={handleUpdatePaymentMethod} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Card on File</CardTitle>
                <CardDescription>
                  Your payment method for billing
                </CardDescription>
              </CardHeader>
              <CardContent>
                {paymentMethods.map((pm) => (
                  <div
                    key={pm.id}
                    className="flex items-center justify-between rounded-lg border p-4"
                  >
                    <div className="flex items-center gap-3">
                      <CreditCard className="h-8 w-8 text-muted-foreground" />
                      <div>
                        <p className="font-medium capitalize">
                          {pm.brand} **** {pm.last4}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Expires {pm.expMonth}/{pm.expYear}
                        </p>
                      </div>
                    </div>
                    {pm.isDefault && (
                      <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">
                        Default
                      </span>
                    )}
                  </div>
                ))}
                <Button
                  variant="outline"
                  className="mt-4 w-full"
                  onClick={handleUpdatePaymentMethod}
                  disabled={isUpdatingPayment}
                >
                  {isUpdatingPayment ? 'Opening...' : 'Update Payment Method'}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Invoices */}
        <div>
          <h2 className="mb-4 text-xl font-semibold">Invoices</h2>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Billing History</CardTitle>
              <CardDescription>
                Your past invoices and payment history
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isLoadingInvoices ? (
                <InvoicesTableSkeleton />
              ) : invoices.length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">
                  No invoices yet
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Invoice</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invoices.map((invoice) => (
                      <TableRow key={invoice.id}>
                        <TableCell className="font-medium">
                          {invoice.number ?? invoice.id.slice(0, 8)}
                        </TableCell>
                        <TableCell>{formatDate(invoice.createdAt)}</TableCell>
                        <TableCell>
                          {formatCurrency(invoice.amountDue, invoice.currency)}
                        </TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${getStatusBadgeClass(
                              invoice.status
                            )}`}
                          >
                            {invoice.status}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-2">
                            {invoice.hostedInvoiceUrl && (
                              <Button
                                variant="ghost"
                                size="sm"
                                asChild
                              >
                                <a
                                  href={invoice.hostedInvoiceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </a>
                              </Button>
                            )}
                            {invoice.invoicePdfUrl && (
                              <Button
                                variant="ghost"
                                size="sm"
                                asChild
                              >
                                <a
                                  href={invoice.invoicePdfUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <Download className="h-4 w-4" />
                                </a>
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
