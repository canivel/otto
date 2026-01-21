/**
 * Organization service
 * Handles organization synchronization from Clerk and organization management
 */

import { eq, and } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  organizations,
  orgMemberships,
  users,
  type Organization,
  type NewOrganization,
  type OrgMembership,
  type NewOrgMembership,
} from '../db/schema/index.js';
import { createCustomer } from './stripeService.js';
import { config } from '../config/index.js';

/**
 * Clerk organization data for syncing
 */
export interface ClerkOrgData {
  clerkOrgId: string;
  name: string;
  slug: string;
}

/**
 * Clerk membership data for syncing
 */
export interface ClerkMembershipData {
  clerkOrgId: string;
  clerkUserId: string;
  role: 'owner' | 'admin' | 'member';
}

/**
 * Result of syncing an organization from Clerk
 */
export interface SyncOrgResult {
  organization: Organization;
  created: boolean;
}

/**
 * Result of syncing a membership from Clerk
 */
export interface SyncMembershipResult {
  membership: OrgMembership;
  created: boolean;
}

/**
 * Sync an organization from Clerk data to the local database
 * Creates a new organization if it doesn't exist, updates if it does
 *
 * @param clerkData - Organization data from Clerk
 * @returns The synced organization and whether it was created or updated
 */
export async function syncOrgFromClerk(
  clerkData: ClerkOrgData
): Promise<SyncOrgResult> {
  const db = getDb();

  // Check if organization already exists
  const existingOrgs = await db
    .select()
    .from(organizations)
    .where(eq(organizations.clerkOrgId, clerkData.clerkOrgId))
    .limit(1);

  const existingOrg = existingOrgs[0];

  if (existingOrg) {
    // Update existing organization
    const updatedOrgs = await db
      .update(organizations)
      .set({
        name: clerkData.name,
        slug: clerkData.slug,
        updatedAt: new Date(),
      })
      .where(eq(organizations.clerkOrgId, clerkData.clerkOrgId))
      .returning();

    const updatedOrg = updatedOrgs[0];
    if (!updatedOrg) {
      throw new Error('Failed to update organization');
    }

    return {
      organization: updatedOrg,
      created: false,
    };
  }

  // Create new organization
  const newOrg: NewOrganization = {
    clerkOrgId: clerkData.clerkOrgId,
    name: clerkData.name,
    slug: clerkData.slug,
  };

  const insertedOrgs = await db.insert(organizations).values(newOrg).returning();

  const insertedOrg = insertedOrgs[0];
  if (!insertedOrg) {
    throw new Error('Failed to create organization');
  }

  // Create Stripe customer for the new organization (if Stripe is configured)
  if (config.stripe.secretKey) {
    try {
      await createCustomer(insertedOrg.id, insertedOrg.name);
      // Refetch the org to get the updated stripeCustomerId
      const updatedOrgs = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, insertedOrg.id))
        .limit(1);
      if (updatedOrgs[0]) {
        return {
          organization: updatedOrgs[0],
          created: true,
        };
      }
    } catch {
      // Stripe customer creation failed - don't fail org creation
      // The customer can be created later when needed via getOrCreateCustomer
    }
  }

  return {
    organization: insertedOrg,
    created: true,
  };
}

/**
 * Sync a membership from Clerk data to the local database
 * Creates a new membership if it doesn't exist, updates if it does
 * Requires both the organization and user to exist in the local database
 *
 * @param clerkData - Membership data from Clerk
 * @returns The synced membership and whether it was created or updated
 * @throws Error if organization or user not found
 */
export async function syncMembershipFromClerk(
  clerkData: ClerkMembershipData
): Promise<SyncMembershipResult> {
  const db = getDb();

  // Find the local organization by Clerk org ID
  const orgs = await db
    .select()
    .from(organizations)
    .where(eq(organizations.clerkOrgId, clerkData.clerkOrgId))
    .limit(1);

  const org = orgs[0];
  if (!org) {
    throw new Error(`Organization not found for Clerk org ID: ${clerkData.clerkOrgId}`);
  }

  // Find the local user by Clerk user ID
  const foundUsers = await db
    .select()
    .from(users)
    .where(eq(users.clerkUserId, clerkData.clerkUserId))
    .limit(1);

  const user = foundUsers[0];
  if (!user) {
    throw new Error(`User not found for Clerk user ID: ${clerkData.clerkUserId}`);
  }

  // Check if membership already exists
  const existingMemberships = await db
    .select()
    .from(orgMemberships)
    .where(
      and(
        eq(orgMemberships.orgId, org.id),
        eq(orgMemberships.userId, user.id)
      )
    )
    .limit(1);

  const existingMembership = existingMemberships[0];

  if (existingMembership) {
    // Update existing membership role
    const updatedMemberships = await db
      .update(orgMemberships)
      .set({
        role: clerkData.role,
      })
      .where(eq(orgMemberships.id, existingMembership.id))
      .returning();

    const updatedMembership = updatedMemberships[0];
    if (!updatedMembership) {
      throw new Error('Failed to update membership');
    }

    return {
      membership: updatedMembership,
      created: false,
    };
  }

  // Create new membership
  const newMembership: NewOrgMembership = {
    orgId: org.id,
    userId: user.id,
    role: clerkData.role,
  };

  const insertedMemberships = await db
    .insert(orgMemberships)
    .values(newMembership)
    .returning();

  const insertedMembership = insertedMemberships[0];
  if (!insertedMembership) {
    throw new Error('Failed to create membership');
  }

  return {
    membership: insertedMembership,
    created: true,
  };
}

/**
 * Get an organization by its Clerk org ID
 *
 * @param clerkOrgId - The Clerk organization ID
 * @returns The organization or null if not found
 */
export async function getOrgByClerkId(
  clerkOrgId: string
): Promise<Organization | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(organizations)
    .where(eq(organizations.clerkOrgId, clerkOrgId))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get an organization by its local database ID
 *
 * @param id - The local organization ID (UUID)
 * @returns The organization or null if not found
 */
export async function getOrgById(id: string): Promise<Organization | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get all organizations a user is a member of
 *
 * @param userId - The local user ID (UUID)
 * @returns Array of organizations the user belongs to
 */
export async function getOrgsForUser(userId: string): Promise<Organization[]> {
  const db = getDb();

  const result = await db
    .select({
      id: organizations.id,
      name: organizations.name,
      slug: organizations.slug,
      clerkOrgId: organizations.clerkOrgId,
      stripeCustomerId: organizations.stripeCustomerId,
      plan: organizations.plan,
      createdAt: organizations.createdAt,
      updatedAt: organizations.updatedAt,
    })
    .from(organizations)
    .innerJoin(orgMemberships, eq(organizations.id, orgMemberships.orgId))
    .where(eq(orgMemberships.userId, userId));

  return result;
}

/**
 * Check if a user is a member of an organization
 *
 * @param userId - The local user ID (UUID)
 * @param orgId - The local organization ID (UUID)
 * @returns The membership or null if not a member
 */
export async function getMembership(
  userId: string,
  orgId: string
): Promise<OrgMembership | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(orgMemberships)
    .where(
      and(
        eq(orgMemberships.userId, userId),
        eq(orgMemberships.orgId, orgId)
      )
    )
    .limit(1);

  return result[0] ?? null;
}
