/**
 * Claude Authentication Service
 * Handles encrypted storage and retrieval of Claude Code CLI OAuth credentials
 */

import crypto from 'crypto';
import { getDb } from '../db/index.js';
import { claudeCredentials } from '../db/schema/index.js';
import { eq } from 'drizzle-orm';

/**
 * Structure of Claude OAuth credentials
 */
export interface ClaudeOAuthCredentials {
  claudeAiOauth?: {
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
  };
}

/**
 * Status returned for UI display
 */
export interface ClaudeCredentialStatus {
  connected: boolean;
  expired?: boolean;
  expiresInDays?: number;
  connectedBy?: string;
  connectedAt?: Date;
  expiresAt?: Date;
  lastUsedAt?: Date;
}

/**
 * Get the encryption key from environment
 * Must be a 32-byte hex string (64 characters)
 */
function getEncryptionKey(): Buffer {
  const key = process.env.CLAUDE_CREDENTIAL_ENCRYPTION_KEY;
  if (!key) {
    throw new Error('CLAUDE_CREDENTIAL_ENCRYPTION_KEY environment variable is not set');
  }
  if (key.length !== 64) {
    throw new Error('CLAUDE_CREDENTIAL_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)');
  }
  return Buffer.from(key, 'hex');
}

/**
 * Encrypt credentials using AES-256-GCM
 */
export function encryptCredentials(credentials: ClaudeOAuthCredentials): {
  encrypted: string;
  iv: string;
  tag: string;
} {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const json = JSON.stringify(credentials);
  let encrypted = cipher.update(json, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  return {
    encrypted,
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
  };
}

/**
 * Decrypt credentials from storage
 */
export function decryptCredentials(
  encrypted: string,
  iv: string,
  tag: string
): ClaudeOAuthCredentials {
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tag, 'hex'));

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return JSON.parse(decrypted);
}

/**
 * Store Claude credentials for an organization
 * Replaces any existing credentials
 */
export async function storeClaudeCredentials(
  orgId: string,
  userId: string,
  credentials: ClaudeOAuthCredentials
): Promise<void> {
  const db = getDb();
  const { encrypted, iv, tag } = encryptCredentials(credentials);

  // Calculate expiration from OAuth token
  // The expiresAt from Claude CLI is already in milliseconds
  const expiresAt = credentials.claudeAiOauth?.expiresAt
    ? new Date(credentials.claudeAiOauth.expiresAt)
    : null;

  // Upsert: insert or update existing
  await db
    .insert(claudeCredentials)
    .values({
      orgId,
      userId,
      encryptedCredentials: encrypted,
      encryptionIv: iv,
      encryptionTag: tag,
      status: 'active',
      expiresAt,
      lastRefreshedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: claudeCredentials.orgId,
      set: {
        userId,
        encryptedCredentials: encrypted,
        encryptionIv: iv,
        encryptionTag: tag,
        status: 'active',
        expiresAt,
        lastRefreshedAt: new Date(),
        updatedAt: new Date(),
      },
    });
}

/**
 * Get decrypted Claude credentials for an organization
 * Returns null if no credentials exist or they are revoked
 */
export async function getClaudeCredentials(
  orgId: string
): Promise<ClaudeOAuthCredentials | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  const cred = result[0];
  if (!cred) {
    return null;
  }

  // Check if revoked
  if (cred.status === 'revoked') {
    return null;
  }

  try {
    return decryptCredentials(
      cred.encryptedCredentials,
      cred.encryptionIv,
      cred.encryptionTag
    );
  } catch (error) {
    console.error('[ClaudeAuthService] Failed to decrypt credentials:', error);
    return null;
  }
}

/**
 * Check if an organization has valid Claude credentials
 */
export async function hasValidClaudeCredentials(orgId: string): Promise<boolean> {
  const db = getDb();

  const result = await db
    .select({
      status: claudeCredentials.status,
      expiresAt: claudeCredentials.expiresAt,
      oauthToken: claudeCredentials.oauthToken,
    })
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  const cred = result[0];
  if (!cred) {
    return false;
  }

  // Check status
  if (cred.status !== 'active') {
    return false;
  }

  // OAuth token is long-lived and doesn't track expiration — if present, credentials are valid
  if (cred.oauthToken) {
    return true;
  }

  // Fall back to checking full credentials expiration (with 5 minute buffer)
  if (cred.expiresAt) {
    const now = new Date();
    const bufferMs = 5 * 60 * 1000; // 5 minutes
    if (cred.expiresAt.getTime() - bufferMs < now.getTime()) {
      return false;
    }
  }

  return true;
}

/**
 * Revoke Claude credentials for an organization
 */
export async function revokeClaudeCredentials(orgId: string): Promise<void> {
  const db = getDb();

  await db
    .update(claudeCredentials)
    .set({
      status: 'revoked',
      updatedAt: new Date(),
    })
    .where(eq(claudeCredentials.orgId, orgId));
}

/**
 * Mark credentials as used (updates last_used_at timestamp)
 */
export async function markCredentialsUsed(orgId: string): Promise<void> {
  const db = getDb();

  await db
    .update(claudeCredentials)
    .set({
      lastUsedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(claudeCredentials.orgId, orgId));
}

/**
 * Get credential status for UI display
 */
export async function getClaudeCredentialStatus(
  orgId: string
): Promise<ClaudeCredentialStatus> {
  const db = getDb();

  const result = await db
    .select({
      status: claudeCredentials.status,
      userId: claudeCredentials.userId,
      createdAt: claudeCredentials.createdAt,
      updatedAt: claudeCredentials.updatedAt,
      expiresAt: claudeCredentials.expiresAt,
      lastUsedAt: claudeCredentials.lastUsedAt,
      oauthToken: claudeCredentials.oauthToken,
    })
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  const cred = result[0];
  if (!cred) {
    return { connected: false };
  }

  // Check if OAuth token is configured (takes precedence over full credentials)
  const hasOauthToken = !!cred.oauthToken;

  const status: ClaudeCredentialStatus = {
    connected: cred.status === 'active',
    connectedBy: cred.userId,
    connectedAt: hasOauthToken ? cred.updatedAt : cred.createdAt,
  };

  // If OAuth token exists and status is active, it's connected (no expiration to check)
  if (hasOauthToken && cred.status === 'active') {
    status.connected = true;
    status.expired = false;
    // OAuth tokens don't have expiration tracking - they're long-lived
    if (cred.lastUsedAt) {
      status.lastUsedAt = cred.lastUsedAt;
    }
    return status;
  }

  // Fall back to checking full credentials expiration
  if (cred.expiresAt) {
    status.expiresAt = cred.expiresAt;

    // Check if expired
    const now = Date.now();
    const expiresMs = cred.expiresAt.getTime();
    status.expired = expiresMs < now;

    // Calculate days until expiration (negative if expired)
    const msPerDay = 24 * 60 * 60 * 1000;
    status.expiresInDays = Math.floor((expiresMs - now) / msPerDay);

    // If expired, mark as not connected
    if (status.expired) {
      status.connected = false;
    }
  }
  if (cred.lastUsedAt) {
    status.lastUsedAt = cred.lastUsedAt;
  }

  return status;
}

/**
 * Get the raw credentials JSON string for K8s secret creation
 * This is used when mounting credentials into agent pods
 */
export async function getClaudeCredentialsJson(orgId: string): Promise<string | null> {
  const credentials = await getClaudeCredentials(orgId);
  if (!credentials) {
    return null;
  }
  return JSON.stringify(credentials);
}

/**
 * Store OAuth token from `claude setup-token`
 * This is a simpler alternative to full credentials
 */
export async function storeOAuthToken(
  orgId: string,
  userId: string,
  token: string
): Promise<void> {
  const db = getDb();
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(token, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  const encryptedToken = encrypted;
  const tokenIv = iv.toString('hex');
  const tokenTag = cipher.getAuthTag().toString('hex');

  // Check if record exists
  const existing = await db
    .select({ id: claudeCredentials.id })
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  if (existing[0]) {
    // Update existing record with OAuth token
    await db
      .update(claudeCredentials)
      .set({
        oauthToken: encryptedToken,
        oauthTokenIv: tokenIv,
        oauthTokenTag: tokenTag,
        status: 'active',
        updatedAt: new Date(),
      })
      .where(eq(claudeCredentials.orgId, orgId));
  } else {
    // Create new record with OAuth token (and placeholder encrypted credentials)
    const placeholderCreds = encryptCredentials({});
    await db
      .insert(claudeCredentials)
      .values({
        orgId,
        userId,
        encryptedCredentials: placeholderCreds.encrypted,
        encryptionIv: placeholderCreds.iv,
        encryptionTag: placeholderCreds.tag,
        oauthToken: encryptedToken,
        oauthTokenIv: tokenIv,
        oauthTokenTag: tokenTag,
        status: 'active',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
  }
}

/**
 * Get decrypted OAuth token
 * Returns null if no token exists
 */
export async function getOAuthToken(orgId: string): Promise<string | null> {
  const db = getDb();

  const result = await db
    .select({
      oauthToken: claudeCredentials.oauthToken,
      oauthTokenIv: claudeCredentials.oauthTokenIv,
      oauthTokenTag: claudeCredentials.oauthTokenTag,
      status: claudeCredentials.status,
    })
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  const cred = result[0];
  if (!cred || !cred.oauthToken || !cred.oauthTokenIv || !cred.oauthTokenTag) {
    return null;
  }

  if (cred.status === 'revoked') {
    return null;
  }

  try {
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(cred.oauthTokenIv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(cred.oauthTokenTag, 'hex'));

    let decrypted = decipher.update(cred.oauthToken, 'hex', 'utf8');
    decrypted += decipher.final('utf8');

    return decrypted;
  } catch (error) {
    console.error('[ClaudeAuthService] Failed to decrypt OAuth token:', error);
    return null;
  }
}

/**
 * Check if OAuth token is configured
 */
export async function hasOAuthToken(orgId: string): Promise<boolean> {
  const db = getDb();

  const result = await db
    .select({
      oauthToken: claudeCredentials.oauthToken,
      status: claudeCredentials.status,
    })
    .from(claudeCredentials)
    .where(eq(claudeCredentials.orgId, orgId))
    .limit(1);

  const cred = result[0];
  return !!(cred && cred.oauthToken && cred.status === 'active');
}

