import { Routes, Route, Navigate } from 'react-router-dom'
import { SignedIn, SignedOut, useAuth, useUser } from '@clerk/clerk-react'
import { useEffect } from 'react'
import { Toaster } from 'sonner'
import { LandingPage } from './pages/LandingPage'
import { LoginPage } from './pages/LoginPage'
import { SignupPage } from './pages/SignupPage'
import { DashboardPage } from './pages/DashboardPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { NewProjectPage } from './pages/NewProjectPage'
import { ProjectPage } from './pages/ProjectPage'
import { RunDetailPage } from './pages/RunDetailPage'
import { TeamPage } from './pages/TeamPage'
import { AuditLogPage } from './pages/AuditLogPage'
import { BillingPage } from './pages/BillingPage'
import { SettingsPage } from './pages/SettingsPage'
import { DocsPage } from './pages/DocsPage'
import { SystemHealthPage } from './pages/SystemHealthPage'
import { AgentsPage } from './pages/AgentsPage'
import DesktopLoginPage from './pages/DesktopLoginPage'
import { AppLayout } from './layouts/AppLayout'
import { PublicLayout } from './layouts/PublicLayout'
import { OrgProvider } from './contexts/OrgContext'
import { useOrgContext } from './hooks/useOrgContext'
import { configureApiClient } from './lib/api'

function AuthSync() {
  const { getToken, isSignedIn } = useAuth()
  const { user } = useUser()

  useEffect(() => {
    async function syncUser() {
      if (!isSignedIn || !user) return

      try {
        const token = await getToken()
        await fetch('/api/auth/sync', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
        })
      } catch (error) {
        console.error('Failed to sync user:', error)
      }
    }

    syncUser()
  }, [isSignedIn, user, getToken])

  return null
}

function ApiClientConfig() {
  const { getToken } = useAuth()
  const { orgId } = useOrgContext()

  useEffect(() => {
    configureApiClient({
      getToken,
      getOrgId: () => orgId,
    })
  }, [getToken, orgId])

  return null
}

function NotFoundPage() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <h1 className="text-4xl font-bold text-foreground">404</h1>
        <p className="mt-4 text-muted-foreground">Page not found</p>
      </div>
    </div>
  )
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SignedIn>{children}</SignedIn>
      <SignedOut>
        <Navigate to="/login" replace />
      </SignedOut>
    </>
  )
}

function AppContent() {
  return (
    <>
      <SignedIn>
        <AuthSync />
        <ApiClientConfig />
      </SignedIn>
      <Routes>
        {/* Landing page (public, handles its own auth redirect) */}
        <Route path="/" element={<LandingPage />} />

        {/* Public routes with PublicLayout */}
        <Route element={<PublicLayout />}>
          <Route path="/login/*" element={<LoginPage />} />
          <Route path="/signup/*" element={<SignupPage />} />
        </Route>

        {/* Desktop client OAuth login (standalone, no layout) */}
        <Route path="/auth/desktop-login" element={<DesktopLoginPage />} />

        {/* Protected routes with AppLayout */}
        <Route
          element={
            <ProtectedRoute>
              <AppLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/projects/new" element={<NewProjectPage />} />
          <Route path="/projects/:id/runs/:runId" element={<RunDetailPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/team" element={<TeamPage />} />
          <Route path="/team/audit-log" element={<AuditLogPage />} />
          <Route path="/billing" element={<BillingPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/docs" element={<DocsPage />} />
          <Route path="/system-health" element={<SystemHealthPage />} />
          <Route path="/agents" element={<AgentsPage />} />
        </Route>

        {/* 404 page */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  )
}

function App() {
  return (
    <OrgProvider>
      <AppContent />
      <Toaster position="top-right" richColors closeButton />
    </OrgProvider>
  )
}

export default App
