/**
 * API Key service
 * Handles creation, validation, and management of API keys with secure hashing
 */

import { randomBytes, createHash, timingSafeEqual } from 'crypto';
import { eq, and, desc, count } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  apiKeys,
  auditLogs,
  type APIKey,
  type NewAPIKey,
} from '../db/schema/index.js';

/**
 * API key prefix for easy identification
 * Format: otto_<random>
 */
const API_KEY_PREFIX = 'otto_';

/**
 * Length of random bytes for key generation (32 bytes = 256 bits)
 */
const KEY_BYTES_LENGTH = 32;

/**
 * Options for listing API keys with pagination
 */
export interface ListApiKeysOptions {
  userId: string;
  orgId: string;
  limit?: number;
  offset?: number;
}

/**
 * Result of listing API keys with pagination info
 */
export interface ListApiKeysResult {
  apiKeys: MaskedApiKey[];
  total: number;
  limit: number;
  offset: number;
}

/**
 * Masked API key for listing (never shows full key)
 */
export interface MaskedApiKey {
  id: string;
  userId: string;
  orgId: string;
  name: string;
  maskedKey: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
}

/**
 * Data for creating a new API key
 */
export interface CreateApiKeyData {
  userId: string;
  orgId: string;
  name: string;
  expiresAt?: Date | null;
}

/**
 * Result of creating a new API key
 * Contains the full key (shown only once) and the stored record
 */
export interface CreateApiKeyResult {
  /** The full API key - must be shown to user immediately (only time it's visible) */
  key: string;
  /** The stored API key record (without the actual key, only hash) */
  apiKey: APIKey;
}

/**
 * Result of validating an API key
 */
export interface ValidateApiKeyResult {
  valid: boolean;
  apiKey?: APIKey;
  userId?: string;
  orgId?: string;
  error?: string;
}

/**
 * Audit log context for recording mutations
 */
export interface AuditContext {
  userId: string;
  orgId: string;
  ipAddress?: string;
}

/**
 * Generate a secure random API key
 * Format: otto_<64-character-hex-string>
 *
 * @returns Full API key string
 */
export function generateApiKey(): string {
  const randomPart = randomBytes(KEY_BYTES_LENGTH).toString('hex');
  return `${API_KEY_PREFIX}${randomPart}`;
}

/**
 * Hash an API key using SHA-256
 * The hash is what gets stored in the database
 *
 * @param key - The full API key
 * @returns SHA-256 hash of the key
 */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/**
 * Verify an API key against a stored hash using timing-safe comparison
 *
 * @param key - The API key to verify
 * @param storedHash - The stored hash to compare against
 * @returns true if the key matches the hash
 */
export function verifyApiKeyHash(key: string, storedHash: string): boolean {
  const keyHash = hashApiKey(key);

  // Use timing-safe comparison to prevent timing attacks
  if (keyHash.length !== storedHash.length) {
    return false;
  }

  try {
    return timingSafeEqual(Buffer.from(keyHash), Buffer.from(storedHash));
  } catch {
    return false;
  }
}

/**
 * Mask an API key for display
 * Shows only the prefix and last 4 characters
 *
 * @param key - The full API key (or use the key prefix)
 * @returns Masked key like "otto_****...****abcd"
 */
export function maskApiKey(key: string): string {
  if (key.length <= API_KEY_PREFIX.length + 4) {
    return `${API_KEY_PREFIX}****`;
  }
  const lastFour = key.slice(-4);
  return `${API_KEY_PREFIX}****...****${lastFour}`;
}

/**
 * Log an audit event for API key mutations
 */
async function logAuditEvent(
  context: AuditContext,
  action: string,
  resourceId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const db = getDb();
  await db.insert(auditLogs).values({
    orgId: context.orgId,
    userId: context.userId,
    action,
    resourceType: 'api_key',
    resourceId,
    metadata,
    ipAddress: context.ipAddress,
  });
}

/**
 * Create a new API key
 * Returns the full key exactly once - it cannot be retrieved later
 *
 * @param data - API key data
 * @param context - Audit context for logging
 * @returns Created API key with the full key (shown only once)
 */
export async function createApiKey(
  data: CreateApiKeyData,
  context: AuditContext
): Promise<CreateApiKeyResult> {
  const db = getDb();

  // Generate secure key and compute hash
  const fullKey = generateApiKey();
  const keyHash = hashApiKey(fullKey);

  const newApiKey: NewAPIKey = {
    userId: data.userId,
    orgId: data.orgId,
    name: data.name,
    keyHash,
    expiresAt: data.expiresAt ?? null,
  };

  const inserted = await db.insert(apiKeys).values(newApiKey).returning();

  const apiKey = inserted[0];
  if (!apiKey) {
    throw new Error('Failed to create API key');
  }

  // Log audit event
  await logAuditEvent(context, 'api_key.create', apiKey.id, {
    name: data.name,
    expiresAt: data.expiresAt?.toISOString(),
  });

  return {
    key: fullKey,
    apiKey,
  };
}

/**
 * List API keys for a user in an organization
 * Returns masked keys (never the full key)
 *
 * @param options - Listing options
 * @returns Paginated list of masked API keys
 */
export async function listApiKeys(
  options: ListApiKeysOptions
): Promise<ListApiKeysResult> {
  const db = getDb();
  const { userId, orgId, limit = 20, offset = 0 } = options;

  const keysList = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.orgId, orgId)))
    .orderBy(desc(apiKeys.createdAt))
    .limit(limit)
    .offset(offset);

  const countResult = await db
    .select({ value: count() })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.orgId, orgId)));

  const total = countResult[0]?.value ?? 0;

  // Convert to masked API keys
  const maskedKeys: MaskedApiKey[] = keysList.map((k) => ({
    id: k.id,
    userId: k.userId,
    orgId: k.orgId,
    name: k.name,
    maskedKey: `${API_KEY_PREFIX}****...****`, // We don't have the original key, so show generic mask
    lastUsedAt: k.lastUsedAt,
    expiresAt: k.expiresAt,
    createdAt: k.createdAt,
  }));

  return {
    apiKeys: maskedKeys,
    total,
    limit,
    offset,
  };
}

/**
 * Get an API key by ID
 *
 * @param id - API key ID
 * @returns API key or null if not found
 */
export async function getApiKeyById(id: string): Promise<APIKey | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.id, id))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Get an API key by ID for a specific user
 *
 * @param id - API key ID
 * @param userId - User ID
 * @returns API key or null if not found or doesn't belong to user
 */
export async function getApiKeyByIdForUser(
  id: string,
  userId: string
): Promise<APIKey | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Validate an API key and return the associated user/org info
 * Also updates lastUsedAt timestamp if valid
 *
 * @param key - The full API key to validate
 * @returns Validation result with user/org info if valid
 */
export async function validateApiKey(key: string): Promise<ValidateApiKeyResult> {
  const db = getDb();

  // Check key format
  if (!key || typeof key !== 'string' || !key.startsWith(API_KEY_PREFIX)) {
    return {
      valid: false,
      error: 'Invalid API key format',
    };
  }

  // Compute hash of provided key
  const keyHash = hashApiKey(key);

  // Look up by hash
  const result = await db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.keyHash, keyHash))
    .limit(1);

  const apiKey = result[0];

  if (!apiKey) {
    return {
      valid: false,
      error: 'API key not found',
    };
  }

  // Check if expired
  if (apiKey.expiresAt && apiKey.expiresAt < new Date()) {
    return {
      valid: false,
      error: 'API key has expired',
    };
  }

  // Update lastUsedAt
  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, apiKey.id));

  return {
    valid: true,
    apiKey,
    userId: apiKey.userId,
    orgId: apiKey.orgId,
  };
}

/**
 * Delete (revoke) an API key
 *
 * @param id - API key ID
 * @param userId - User ID (for validation)
 * @param context - Audit context for logging
 * @returns true if deleted, false if not found
 */
export async function deleteApiKey(
  id: string,
  userId: string,
  context: AuditContext
): Promise<boolean> {
  const db = getDb();

  // Verify key exists and belongs to user
  const existing = await getApiKeyByIdForUser(id, userId);
  if (!existing) {
    return false;
  }

  await db.delete(apiKeys).where(eq(apiKeys.id, id));

  // Log audit event
  await logAuditEvent(context, 'api_key.delete', id, {
    name: existing.name,
  });

  return true;
}
