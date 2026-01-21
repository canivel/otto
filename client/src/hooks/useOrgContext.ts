/**
 * Hook to access organization context
 */

import { useContext } from 'react'
import { OrgContext, type OrgContextValue } from '../contexts/OrgContextTypes'

export function useOrgContext(): OrgContextValue {
  const context = useContext(OrgContext)
  if (!context) {
    throw new Error('useOrgContext must be used within an OrgProvider')
  }
  return context
}
