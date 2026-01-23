/**
 * Public layout for login/signup pages
 * Minimal layout without navigation for authentication flows
 */

import { Outlet } from 'react-router-dom'

export function PublicLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* Simple header with logo */}
      <header className="flex h-14 items-center justify-center border-b px-6">
        <div className="flex items-center gap-2 font-bold text-lg">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            O
          </span>
          <span>Otto Agent</span>
        </div>
      </header>

      {/* Centered content area */}
      <main className="flex flex-1 items-center justify-center p-6">
        <Outlet />
      </main>

      {/* Simple footer */}
      <footer className="flex h-14 items-center justify-center border-t px-6 text-sm text-muted-foreground">
        <p>Autonomous coding agents in the cloud</p>
      </footer>
    </div>
  )
}
