/**
 * Organization context types and context object
 */

import { createContext } from 'react'

export interface OrgContextValue {
  /** Local database organization ID (UUID) */
  orgId: string | null
  /** Organization name for display */
  orgName: string | null
  /** Whether an organization is selected */
  hasOrg: boolean
  /** Whether org sync is in progress */
  isSyncing: boolean
  /** Error from last sync attempt */
  syncError: string | null
  /** Manually trigger org sync */
  syncOrg: () => Promise<void>
}

export const OrgContext = createContext<OrgContextValue | null>(null)
