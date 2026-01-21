import { Routes, Route, Navigate, Link } from 'react-router-dom'
import {
  SignedIn,
  SignedOut,
  useAuth,
  useUser,
  useOrganizationList,
} from '@clerk/clerk-react'
import { useEffect } from 'react'
import { LoginPage } from './pages/LoginPage'
import { SignupPage } from './pages/SignupPage'
import { BillingPage } from './pages/BillingPage'
import { SettingsPage } from './pages/SettingsPage'
import { UserButton } from './components/UserButton'
import { OrgSwitcher, NoOrgPrompt } from './components/OrgSwitcher'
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

function HomePage() {
  const { hasOrg, orgName, isSyncing } = useOrgContext()
  const { userMemberships, isLoaded } = useOrganizationList()

  const hasOrgs = isLoaded && userMemberships?.data && userMemberships.data.length > 0

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between border-b px-6 py-4">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold">Otto Cloud</h1>
          <SignedIn>
            {hasOrgs && <OrgSwitcher />}
          </SignedIn>
        </div>
        <div className="flex items-center gap-4">
          {hasOrg && (
            <>
              <Link
                to="/billing"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Billing
              </Link>
              <Link
                to="/settings"
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Settings
              </Link>
            </>
          )}
          {hasOrg && orgName && (
            <span className="text-sm text-muted-foreground">
              {isSyncing ? 'Syncing...' : orgName}
            </span>
          )}
          <SignedIn>
            <UserButton />
          </SignedIn>
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center p-6">
        <SignedIn>
          {!isLoaded ? (
            <div className="text-center">
              <span className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent inline-block" />
              <p className="mt-2 text-muted-foreground">Loading...</p>
            </div>
          ) : !hasOrgs ? (
            <NoOrgPrompt />
          ) : hasOrg ? (
            <div className="text-center">
              <h1 className="text-4xl font-bold text-foreground">Welcome to Otto Cloud</h1>
              <p className="mt-4 text-muted-foreground">
                Autonomous coding agents in the cloud
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                Organization: {orgName}
              </p>
            </div>
          ) : (
            <div className="text-center">
              <h1 className="text-4xl font-bold text-foreground">Select an Organization</h1>
              <p className="mt-4 text-muted-foreground">
                Use the organization switcher in the header to select an organization.
              </p>
            </div>
          )}
        </SignedIn>
        <SignedOut>
          <div className="text-center">
            <h1 className="text-4xl font-bold text-foreground">Otto Cloud</h1>
            <p className="mt-4 text-muted-foreground">
              Autonomous coding agents in the cloud
            </p>
          </div>
        </SignedOut>
      </main>
    </div>
  )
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
        <Route path="/login/*" element={<LoginPage />} />
        <Route path="/signup/*" element={<SignupPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <HomePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing"
          element={
            <ProtectedRoute>
              <BillingPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <SettingsPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  )
}

function App() {
  return (
    <OrgProvider>
      <AppContent />
    </OrgProvider>
  )
}

export default App
