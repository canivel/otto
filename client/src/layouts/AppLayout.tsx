/**
 * Main application layout with collapsible sidebar navigation
 */

import { useState, useEffect } from 'react'
import { Link, useLocation, Outlet } from 'react-router-dom'
import { useOrganization, useOrganizationList } from '@clerk/clerk-react'
import {
  LayoutDashboard,
  FolderKanban,
  Users,
  CreditCard,
  Settings,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Moon,
  Sun,
  Activity,
  Bot,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from '@/components/ui/tooltip'
import { OrgSwitcher, NoOrgPrompt } from '@/components/OrgSwitcher'
import { UserButton } from '@/components/UserButton'
import { CredentialAlertBanner } from '@/components/CredentialAlertBanner'
import { useOrgContext } from '@/hooks/useOrgContext'

// Navigation items
const navItems = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Projects', href: '/projects', icon: FolderKanban },
  { name: 'Agents', href: '/agents', icon: Bot },
  { name: 'System Health', href: '/system-health', icon: Activity },
  { name: 'Team', href: '/team', icon: Users },
  { name: 'Billing', href: '/billing', icon: CreditCard },
  { name: 'Settings', href: '/settings', icon: Settings },
  { name: 'API Docs', href: '/docs', icon: BookOpen },
]

// Local storage keys
const SIDEBAR_COLLAPSED_KEY = 'otto_sidebar_collapsed'
const DARK_MODE_KEY = 'otto_user_preferences'

function loadDarkMode(): boolean {
  try {
    const stored = localStorage.getItem(DARK_MODE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored)
      return parsed.darkMode ?? false
    }
  } catch {
    // Ignore
  }
  return false
}

function saveDarkMode(isDark: boolean) {
  try {
    const stored = localStorage.getItem(DARK_MODE_KEY)
    const current = stored ? JSON.parse(stored) : {}
    localStorage.setItem(DARK_MODE_KEY, JSON.stringify({ ...current, darkMode: isDark }))
  } catch {
    // Ignore
  }
}

export function AppLayout() {
  const location = useLocation()
  const { hasOrg, orgName, isSyncing } = useOrgContext()
  const { organization, isLoaded: isOrgLoaded } = useOrganization()
  const { userMemberships, isLoaded: isListLoaded } = useOrganizationList({
    userMemberships: {
      infinite: true,
    },
  })

  const [isCollapsed, setIsCollapsed] = useState(() => {
    const stored = localStorage.getItem(SIDEBAR_COLLAPSED_KEY)
    return stored === 'true'
  })

  const [isDarkMode, setIsDarkMode] = useState(loadDarkMode)

  const isLoaded = isOrgLoaded && isListLoaded
  // User has organizations if they have memberships OR if they have an active organization
  const hasOrgs = (userMemberships?.data && userMemberships.data.length > 0) || !!organization

  // Debug logging
  console.log('AppLayout Debug:', {
    isOrgLoaded,
    isListLoaded,
    organization: organization?.name,
    userMemberships: userMemberships?.data?.length,
    hasOrgs,
  })

  // Apply dark mode on mount
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
  }, [isDarkMode])

  // Save collapsed state
  useEffect(() => {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(isCollapsed))
  }, [isCollapsed])

  const toggleDarkMode = () => {
    const newValue = !isDarkMode
    setIsDarkMode(newValue)
    saveDarkMode(newValue)
  }

  return (
    <TooltipProvider>
      <div className="flex min-h-screen">
        {/* Sidebar */}
        <aside
          className={cn(
            'fixed left-0 top-0 z-30 flex h-screen flex-col border-r bg-sidebar transition-all duration-300',
            isCollapsed ? 'w-16' : 'w-64'
          )}
        >
          {/* Logo */}
          <div className="flex h-14 items-center border-b px-4">
            <Link
              to="/"
              className={cn(
                'flex items-center gap-2 font-bold text-lg text-sidebar-foreground transition-all',
                isCollapsed && 'justify-center'
              )}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                O
              </span>
              {!isCollapsed && <span>Otto Agent</span>}
            </Link>
          </div>

          {/* Org Switcher (when expanded) */}
          {!isCollapsed && hasOrgs && (
            <div className="border-b px-3 py-2">
              <OrgSwitcher />
            </div>
          )}

          {/* Navigation */}
          <nav className="flex-1 overflow-y-auto p-2">
            <ul className="space-y-1">
              {navItems.map((item) => {
                const isActive = location.pathname === item.href ||
                  (item.href !== '/dashboard' && location.pathname.startsWith(item.href))
                const Icon = item.icon

                return (
                  <li key={item.href}>
                    {isCollapsed ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Link
                            to={item.href}
                            className={cn(
                              'flex h-10 w-10 items-center justify-center rounded-md mx-auto transition-colors',
                              isActive
                                ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                                : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                            )}
                          >
                            <Icon className="h-5 w-5" />
                          </Link>
                        </TooltipTrigger>
                        <TooltipContent side="right">{item.name}</TooltipContent>
                      </Tooltip>
                    ) : (
                      <Link
                        to={item.href}
                        className={cn(
                          'flex items-center gap-3 rounded-md px-3 py-2 transition-colors',
                          isActive
                            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                            : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                        )}
                      >
                        <Icon className="h-5 w-5" />
                        <span>{item.name}</span>
                      </Link>
                    )}
                  </li>
                )
              })}
            </ul>
          </nav>

          {/* Bottom section: Collapse toggle */}
          <div className="border-t p-2">
            {isCollapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="mx-auto flex h-10 w-10"
                    onClick={() => setIsCollapsed(false)}
                  >
                    <ChevronRight className="h-5 w-5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">Expand sidebar</TooltipContent>
              </Tooltip>
            ) : (
              <Button
                variant="ghost"
                className="w-full justify-start gap-3"
                onClick={() => setIsCollapsed(true)}
              >
                <ChevronLeft className="h-5 w-5" />
                <span>Collapse</span>
              </Button>
            )}
          </div>
        </aside>

        {/* Main content area */}
        <div
          className={cn(
            'flex flex-1 flex-col transition-all duration-300',
            isCollapsed ? 'ml-16' : 'ml-64'
          )}
        >
          {/* Credential expiration alert banner */}
          <CredentialAlertBanner />

          {/* Header */}
          <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b bg-background px-6">
            {/* Left side: breadcrumb or title could go here */}
            <div className="flex items-center gap-4">
              {hasOrg && orgName && (
                <span className="text-sm text-muted-foreground">
                  {isSyncing ? 'Syncing...' : orgName}
                </span>
              )}
            </div>

            {/* Right side: dark mode toggle + user button */}
            <div className="flex items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleDarkMode}
                    aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                  >
                    {isDarkMode ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  {isDarkMode ? 'Light mode' : 'Dark mode'}
                </TooltipContent>
              </Tooltip>
              <UserButton />
            </div>
          </header>

          {/* Page content */}
          <main className="flex-1 p-6">
            {!isLoaded ? (
              <div className="flex items-center justify-center py-12">
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent inline-block" />
              </div>
            ) : !hasOrgs ? (
              <div className="flex items-center justify-center py-12">
                <NoOrgPrompt />
              </div>
            ) : (
              <Outlet />
            )}
          </main>
        </div>
      </div>
    </TooltipProvider>
  )
}
