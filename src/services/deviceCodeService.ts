/**
 * Device code service for CLI authentication
 * Implements OAuth 2.0 Device Authorization Grant (RFC 8628)
 */

import { randomBytes } from 'crypto';
import { eq, lt } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import {
  deviceCodes,
  type DeviceCode,
  type NewDeviceCode,
} from '../db/schema/index.js';
import { generateApiKey } from './apiKeyService.js';

/**
 * Device code expiration time (5 minutes)
 */
const DEVICE_CODE_EXPIRY_MS = 5 * 60 * 1000;

/**
 * Polling interval (5 seconds)
 */
const POLLING_INTERVAL_SEC = 5;

/**
 * Result of creating a device code
 */
export interface CreateDeviceCodeResult {
  /** Device code - used for polling */
  deviceCode: string;
  /** User code - displayed to user */
  userCode: string;
  /** Full verification URI */
  verificationUri: string;
  /** Complete verification URI (includes code) */
  verificationUriComplete: string;
  /** Time in seconds until code expires */
  expiresIn: number;
  /** Recommended polling interval in seconds */
  interval: number;
}

/**
 * Result of polling for token
 */
export interface PollTokenResult {
  /** Status of the poll */
  status: 'pending' | 'authorized' | 'expired' | 'invalid';
  /** API key (only if authorized) */
  apiKey?: string;
  /** User ID (only if authorized) */
  userId?: string;
  /** Organization ID (only if authorized) */
  orgId?: string;
  /** Error message (if applicable) */
  error?: string;
  /** Error description (if applicable) */
  errorDescription?: string;
}

/**
 * Generate a random device code (32 bytes = 64 hex chars)
 */
function generateDeviceCode(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Generate a human-readable user code (XXXX-XXXX format)
 */
function generateUserCode(): string {
  // Use only uppercase letters and digits that are unambiguous
  // Avoiding: 0, O, 1, I, L to reduce confusion
  const charset = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const part1 = Array.from({ length: 4 }, () =>
    charset[Math.floor(Math.random() * charset.length)]
  ).join('');
  const part2 = Array.from({ length: 4 }, () =>
    charset[Math.floor(Math.random() * charset.length)]
  ).join('');
  return `${part1}-${part2}`;
}

/**
 * Get the base URL for the frontend
 */
function getFrontendUrl(): string {
  return process.env['FRONTEND_URL'] ?? 'https://cloud.otto.dev';
}

/**
 * Create a new device code for CLI authentication
 *
 * @returns Device code information for CLI to display
 */
export async function createDeviceCode(): Promise<CreateDeviceCodeResult> {
  const db = getDb();

  const deviceCode = generateDeviceCode();
  const userCode = generateUserCode();
  const frontendUrl = getFrontendUrl();
  const verificationUri = `${frontendUrl}/device`;
  const verificationUriComplete = `${frontendUrl}/device?code=${userCode}`;

  const expiresAt = new Date(Date.now() + DEVICE_CODE_EXPIRY_MS);

  const newCode: NewDeviceCode = {
    deviceCode,
    userCode,
    verificationUri: verificationUriComplete,
    expiresAt,
  };

  await db.insert(deviceCodes).values(newCode);

  return {
    deviceCode,
    userCode,
    verificationUri,
    verificationUriComplete,
    expiresIn: Math.floor(DEVICE_CODE_EXPIRY_MS / 1000),
    interval: POLLING_INTERVAL_SEC,
  };
}

/**
 * Get a device code by its user code
 *
 * @param userCode - The user code to look up
 * @returns Device code record or null
 */
export async function getDeviceCodeByUserCode(
  userCode: string
): Promise<DeviceCode | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(deviceCodes)
    .where(eq(deviceCodes.userCode, userCode.toUpperCase().replace(/-/g, '')))
    .limit(1);

  // Also try with the exact format
  if (!result[0]) {
    const resultExact = await db
      .select()
      .from(deviceCodes)
      .where(eq(deviceCodes.userCode, userCode.toUpperCase()))
      .limit(1);
    return resultExact[0] ?? null;
  }

  return result[0] ?? null;
}

/**
 * Get a device code by its device code string
 *
 * @param deviceCode - The device code to look up
 * @returns Device code record or null
 */
export async function getDeviceCodeByCode(
  deviceCode: string
): Promise<DeviceCode | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(deviceCodes)
    .where(eq(deviceCodes.deviceCode, deviceCode))
    .limit(1);

  return result[0] ?? null;
}

/**
 * Verify a device code (called when user authorizes in browser)
 *
 * @param userCode - The user code to verify
 * @param userId - The user ID authorizing the code
 * @param orgId - The organization ID to associate
 * @returns true if verified, false if invalid/expired
 */
export async function verifyDeviceCode(
  userCode: string,
  userId: string,
  orgId: string
): Promise<boolean> {
  const db = getDb();

  // Look up the code
  const code = await getDeviceCodeByUserCode(userCode);

  if (!code) {
    return false;
  }

  // Check if expired
  if (code.expiresAt < new Date()) {
    return false;
  }

  // Check if already verified
  if (code.verified) {
    return false;
  }

  // Generate an API key for the CLI
  const apiKey = generateApiKey();

  // Update the code as verified
  await db
    .update(deviceCodes)
    .set({
      verified: true,
      userId,
      orgId,
      apiKey,
    })
    .where(eq(deviceCodes.id, code.id));

  return true;
}

/**
 * Poll for token using device code
 * Called by CLI during login flow
 *
 * @param deviceCode - The device code to poll with
 * @returns Poll result with token if authorized
 */
export async function pollForToken(deviceCode: string): Promise<PollTokenResult> {
  const code = await getDeviceCodeByCode(deviceCode);

  if (!code) {
    return {
      status: 'invalid',
      error: 'invalid_grant',
      errorDescription: 'Device code not found',
    };
  }

  // Check if expired
  if (code.expiresAt < new Date()) {
    return {
      status: 'expired',
      error: 'expired_token',
      errorDescription: 'The device code has expired. Please restart the login process.',
    };
  }

  // Check if verified
  if (!code.verified || !code.apiKey || !code.userId || !code.orgId) {
    return {
      status: 'pending',
      error: 'authorization_pending',
      errorDescription: 'The user has not yet completed the authorization.',
    };
  }

  // Authorization complete - return the API key
  return {
    status: 'authorized',
    apiKey: code.apiKey,
    userId: code.userId,
    orgId: code.orgId,
  };
}

/**
 * Clean up expired device codes
 * Should be run periodically
 */
export async function cleanupExpiredCodes(): Promise<number> {
  const db = getDb();

  const result = await db
    .delete(deviceCodes)
    .where(lt(deviceCodes.expiresAt, new Date()))
    .returning({ id: deviceCodes.id });

  return result.length;
}
