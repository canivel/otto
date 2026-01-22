/**
 * Projects Page placeholder
 * Will be implemented in US-031
 */

export function ProjectsPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Projects</h1>
          <p className="mt-2 text-muted-foreground">
            Manage your projects and track progress
          </p>
        </div>
      </div>

      <div className="rounded-lg border bg-card p-12 text-center text-card-foreground shadow-sm">
        <h3 className="text-lg font-semibold">No Projects Yet</h3>
        <p className="mt-2 text-muted-foreground">
          Projects list coming soon...
        </p>
      </div>
    </div>
  )
}
