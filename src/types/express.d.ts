/**
 * Express Request type extensions
 * Extends the Express Request interface to include user, org, and membership properties
 */

import type { User, Organization, OrgMembership } from '../db/schema/index.js';

declare global {
  namespace Express {
    interface Request {
      /**
       * The authenticated user's local database record
       * Populated by orgContext middleware after validating the user
       */
      user?: User;

      /**
       * The organization context for the request
       * Populated by orgContext middleware based on Clerk session or x-org-id header
       */
      org?: Organization;

      /**
       * The user's membership in the organization
       * Populated by orgContext middleware after validating membership
       */
      membership?: OrgMembership;
    }
  }
}

export {};
