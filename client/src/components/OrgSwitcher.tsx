/**
 * Organization switcher component
 * Uses Clerk's OrganizationSwitcher with custom styling
 */

import {
  OrganizationSwitcher,
  useOrganizationList,
} from '@clerk/clerk-react'
import { useOrgContext } from '../hooks/useOrgContext'

export function OrgSwitcher() {
  const { isSyncing } = useOrgContext()

  return (
    <div className="relative">
      <OrganizationSwitcher
        hidePersonal
        afterCreateOrganizationUrl="/dashboard"
        afterSelectOrganizationUrl="/dashboard"
        afterLeaveOrganizationUrl="/dashboard"
        appearance={{
          elements: {
            rootBox: 'flex items-center',
            organizationSwitcherTrigger:
              'flex items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground',
            organizationPreviewMainIdentifier: 'text-foreground font-medium',
            organizationSwitcherTriggerIcon: 'text-muted-foreground',
          },
        }}
      />
      {isSyncing && (
        <div className="absolute right-0 top-1/2 -translate-y-1/2 -mr-6">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent inline-block" />
        </div>
      )}
    </div>
  )
}

/**
 * Component to show when user has no organizations
 * Prompts them to create one
 */
export function NoOrgPrompt() {
  const { userMemberships, isLoaded } = useOrganizationList()

  if (!isLoaded) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
        Loading organizations...
      </div>
    )
  }

  const hasOrgs = userMemberships && userMemberships.data && userMemberships.data.length > 0

  if (hasOrgs) {
    return null
  }

  return (
    <div className="rounded-lg border border-dashed border-muted-foreground/50 p-6 text-center">
      <h3 className="text-lg font-semibold text-foreground">No Organization</h3>
      <p className="mt-2 text-sm text-muted-foreground">
        Create an organization to get started with Otto Agent.
      </p>
      <div className="mt-4">
        <OrganizationSwitcher
          hidePersonal
          afterCreateOrganizationUrl="/dashboard"
          afterSelectOrganizationUrl="/dashboard"
          appearance={{
            elements: {
              rootBox: 'flex justify-center',
              organizationSwitcherTrigger:
                'flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90',
            },
          }}
        />
      </div>
    </div>
  )
}
