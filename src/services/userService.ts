/**
 * User service
 * Handles user synchronization from Clerk and user management
 */

import { eq } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { users, type User, type NewUser } from '../db/schema/index.js';

/**
 * Clerk user data for syncing
 */
export interface ClerkUserData {
  clerkUserId: string;
  email: string;
  name?: string | null;
  avatarUrl?: string | null;
}

/**
 * Result of syncing a user from Clerk
 */
export interface SyncUserResult {
  user: User;
  created: boolean;
}

/**
 * Sync a user from Clerk data to the local database
 * Creates a new user if they don't exist, updates if they do
 *
 * @param clerkData - User data from Clerk
 * @returns The synced user and whether it was created or updated
 */
export async function syncUserFromClerk(
  clerkData: ClerkUserData
): Promise<SyncUserResult> {
  const db = getDb();

  // Check if user already exists
  const existingUsers = await db
    .select()
    .from(users)
    .where(eq(users.clerkUserId, clerkData.clerkUserId))
    .limit(1);

  const existingUser = existingUsers[0];

  if (existingUser) {
    // Update existing user
    const updatedUsers = await db
      .update(users)
      .set({
        email: clerkData.email,
        name: clerkData.name ?? existingUser.name,
        avatarUrl: clerkData.avatarUrl ?? existingUser.avatarUrl,
        updatedAt: new Date(),
      })
      .where(eq(users.clerkUserId, clerkData.clerkUserId))
      .returning();

    const updatedUser = updatedUsers[0];
    if (!updatedUser) {
      throw new Error('Failed to update user');
    }

    return {
      user: updatedUser,
      created: false,
    };
  }

  // Create new user
  const newUser: NewUser = {
    clerkUserId: clerkData.clerkUserId,
    email: clerkData.email,
    name: clerkData.name ?? null,
    avatarUrl: clerkData.avatarUrl ?? null,
  };

  const insertedUsers = await db.insert(users).values(newUser).returning();

  const insertedUser = insertedUsers[0];
  if (!insertedUser) {
    throw new Error('Failed to create user');
  }

  return {
    user: insertedUser,
    created: true,
  };
}

/**
 * Get a user by their Clerk user ID
 *
 * @param clerkUserId - The Clerk user ID
 * @returns The user or null if not found
 */
export async function getUserByClerkId(
  clerkUserId: string
): Promise<User | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(users)
    .where(eq(users.clerkUserId, clerkUserId))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get a user by their local database ID
 *
 * @param id - The local user ID (UUID)
 * @returns The user or null if not found
 */
export async function getUserById(id: string): Promise<User | null> {
  const db = getDb();

  const result = await db.select().from(users).where(eq(users.id, id)).limit(1);

  return result[0] ?? null;
}
