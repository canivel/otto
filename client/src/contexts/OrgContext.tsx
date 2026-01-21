/**
 * Organization context provider component
 * Provides orgId to all components and API client
 */

import { useState, useCallback, useEffect, type ReactNode } from 'react'
import { useOrganization, useAuth } from '@clerk/clerk-react'
import { OrgContext, type OrgContextValue } from './OrgContextTypes'

interface OrgProviderProps {
  children: ReactNode
}

export function OrgProvider({ children }: OrgProviderProps) {
  const { organization, isLoaded: isOrgLoaded } = useOrganization()
  const { getToken, isSignedIn } = useAuth()

  const [orgId, setOrgId] = useState<string | null>(null)
  const [orgName, setOrgName] = useState<string | null>(null)
  const [isSyncing, setIsSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)

  // Track organization ID for dependency array
  const clerkOrgId = organization?.id

  const syncOrg = useCallback(async () => {
    if (!isSignedIn || !clerkOrgId) {
      setOrgId(null)
      setOrgName(null)
      return
    }

    setIsSyncing(true)
    setSyncError(null)

    try {
      const token = await getToken()
      const response = await fetch('/api/orgs/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.message || 'Failed to sync organization')
      }

      const data = await response.json()
      setOrgId(data.organization.id)
      setOrgName(data.organization.name)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to sync organization'
      setSyncError(message)
      console.error('Failed to sync organization:', error)
    } finally {
      setIsSyncing(false)
    }
  }, [isSignedIn, clerkOrgId, getToken])

  // Sync organization when it changes
  useEffect(() => {
    if (isOrgLoaded && isSignedIn) {
      if (clerkOrgId) {
        void syncOrg()
      } else {
        // Clear org state when no org is selected
        setOrgId(null)
        setOrgName(null)
      }
    }
  }, [isOrgLoaded, isSignedIn, clerkOrgId, syncOrg])

  const value: OrgContextValue = {
    orgId,
    orgName,
    hasOrg: orgId !== null,
    isSyncing,
    syncError,
    syncOrg,
  }

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>
}
