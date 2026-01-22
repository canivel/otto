/**
 * Dashboard Page placeholder
 * Will be implemented in US-030
 */

import { useOrgContext } from '@/hooks/useOrgContext'

export function DashboardPage() {
  const { orgName } = useOrgContext()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Dashboard</h1>
        <p className="mt-2 text-muted-foreground">
          Welcome to {orgName || 'Otto Cloud'}
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {/* Placeholder cards */}
        {['Projects', 'Active Runs', 'Stories Done', 'Team Members'].map((title) => (
          <div
            key={title}
            className="rounded-lg border bg-card p-6 text-card-foreground shadow-sm"
          >
            <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
            <p className="mt-2 text-2xl font-bold">-</p>
          </div>
        ))}
      </div>

      <div className="rounded-lg border bg-card p-6 text-card-foreground shadow-sm">
        <h2 className="text-lg font-semibold">Recent Activity</h2>
        <p className="mt-4 text-center text-muted-foreground">
          Dashboard content coming soon...
        </p>
      </div>
    </div>
  )
}
