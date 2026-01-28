/**
 * Deployment Secrets Service
 * Handles encrypted storage and retrieval of environment variables per deployment environment
 */

import crypto from 'crypto';
import { getDb } from '../db/index.js';
import { deploymentSecrets, deploymentEnvironments, projectDeployments } from '../db/schema/index.js';
import { eq, and } from 'drizzle-orm';

/**
 * Get the encryption key from environment
 * Reuses the same key as Claude credentials for simplicity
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
 * Encrypt a secret value using AES-256-GCM
 */
export function encryptSecretValue(value: string): {
  encrypted: string;
  iv: string;
  tag: string;
} {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  let encrypted = cipher.update(value, 'utf8', 'hex');
  encrypted += cipher.final('hex');

  return {
    encrypted,
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
  };
}

/**
 * Decrypt a secret value from storage
 */
export function decryptSecretValue(
  encrypted: string,
  iv: string,
  tag: string
): string {
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tag, 'hex'));

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

/**
 * Set a secret for an environment
 * Creates or updates the secret
 */
export async function setSecret(
  environmentId: string,
  key: string,
  value: string
): Promise<void> {
  const db = getDb();
  const { encrypted, iv, tag } = encryptSecretValue(value);

  // Upsert: insert or update existing
  await db
    .insert(deploymentSecrets)
    .values({
      environmentId,
      key,
      encryptedValue: encrypted,
      encryptionIv: iv,
      encryptionTag: tag,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [deploymentSecrets.environmentId, deploymentSecrets.key],
      set: {
        encryptedValue: encrypted,
        encryptionIv: iv,
        encryptionTag: tag,
        updatedAt: new Date(),
      },
    });
}

/**
 * Set multiple secrets at once for an environment
 */
export async function setSecrets(
  environmentId: string,
  secrets: Record<string, string>
): Promise<void> {
  // Process each secret (could be optimized with batch insert)
  for (const [key, value] of Object.entries(secrets)) {
    await setSecret(environmentId, key, value);
  }
}

/**
 * Get a single secret value
 */
export async function getSecret(
  environmentId: string,
  key: string
): Promise<string | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(deploymentSecrets)
    .where(
      and(
        eq(deploymentSecrets.environmentId, environmentId),
        eq(deploymentSecrets.key, key)
      )
    )
    .limit(1);

  const secret = result[0];
  if (!secret) {
    return null;
  }

  try {
    return decryptSecretValue(
      secret.encryptedValue,
      secret.encryptionIv,
      secret.encryptionTag
    );
  } catch (error) {
    console.error('[DeploymentSecretsService] Failed to decrypt secret:', error);
    return null;
  }
}

/**
 * Get all secrets for an environment (decrypted)
 */
export async function getSecrets(
  environmentId: string
): Promise<Record<string, string>> {
  const db = getDb();

  const results = await db
    .select()
    .from(deploymentSecrets)
    .where(eq(deploymentSecrets.environmentId, environmentId));

  const secrets: Record<string, string> = {};

  for (const secret of results) {
    try {
      secrets[secret.key] = decryptSecretValue(
        secret.encryptedValue,
        secret.encryptionIv,
        secret.encryptionTag
      );
    } catch (error) {
      console.error(
        `[DeploymentSecretsService] Failed to decrypt secret ${secret.key}:`,
        error
      );
    }
  }

  return secrets;
}

/**
 * Get secret keys only (for listing without exposing values)
 */
export async function getSecretKeys(environmentId: string): Promise<string[]> {
  const db = getDb();

  const results = await db
    .select({ key: deploymentSecrets.key })
    .from(deploymentSecrets)
    .where(eq(deploymentSecrets.environmentId, environmentId));

  return results.map((r) => r.key);
}

/**
 * Get secrets list with metadata (excluding actual values)
 * Returns id, key, timestamps for UI display
 */
export async function getSecretsMetadata(
  environmentId: string
): Promise<Array<{
  id: string;
  environmentId: string;
  key: string;
  createdAt: Date;
  updatedAt: Date;
}>> {
  const db = getDb();

  return db
    .select({
      id: deploymentSecrets.id,
      environmentId: deploymentSecrets.environmentId,
      key: deploymentSecrets.key,
      createdAt: deploymentSecrets.createdAt,
      updatedAt: deploymentSecrets.updatedAt,
    })
    .from(deploymentSecrets)
    .where(eq(deploymentSecrets.environmentId, environmentId))
    .orderBy(deploymentSecrets.key);
}

/**
 * Delete a secret
 */
export async function deleteSecret(
  environmentId: string,
  key: string
): Promise<boolean> {
  const db = getDb();

  const result = await db
    .delete(deploymentSecrets)
    .where(
      and(
        eq(deploymentSecrets.environmentId, environmentId),
        eq(deploymentSecrets.key, key)
      )
    )
    .returning({ id: deploymentSecrets.id });

  return result.length > 0;
}

/**
 * Delete all secrets for an environment
 */
export async function deleteAllSecrets(environmentId: string): Promise<number> {
  const db = getDb();

  const result = await db
    .delete(deploymentSecrets)
    .where(eq(deploymentSecrets.environmentId, environmentId))
    .returning({ id: deploymentSecrets.id });

  return result.length;
}

/**
 * Copy secrets from one environment to another
 * Useful for promoting secrets from dev to staging, etc.
 */
export async function copySecrets(
  sourceEnvironmentId: string,
  targetEnvironmentId: string,
  overwrite: boolean = false
): Promise<number> {
  const sourceSecrets = await getSecrets(sourceEnvironmentId);
  let copied = 0;

  if (!overwrite) {
    const existingKeys = await getSecretKeys(targetEnvironmentId);
    for (const [key, value] of Object.entries(sourceSecrets)) {
      if (!existingKeys.includes(key)) {
        await setSecret(targetEnvironmentId, key, value);
        copied++;
      }
    }
  } else {
    for (const [key, value] of Object.entries(sourceSecrets)) {
      await setSecret(targetEnvironmentId, key, value);
      copied++;
    }
  }

  return copied;
}

/**
 * Verify access to secrets for a project
 * Checks that the environment belongs to the project
 */
export async function verifyEnvironmentAccess(
  projectId: string,
  environmentId: string
): Promise<boolean> {
  const db = getDb();

  const result = await db
    .select({ id: deploymentEnvironments.id })
    .from(deploymentEnvironments)
    .innerJoin(
      projectDeployments,
      eq(deploymentEnvironments.deploymentId, projectDeployments.id)
    )
    .where(
      and(
        eq(projectDeployments.projectId, projectId),
        eq(deploymentEnvironments.id, environmentId)
      )
    )
    .limit(1);

  return result.length > 0;
}

/**
 * Get secrets formatted for provider deployment
 * Returns key-value pairs suitable for deployment
 */
export async function getSecretsForDeployment(
  environmentId: string
): Promise<Array<{ key: string; value: string }>> {
  const secrets = await getSecrets(environmentId);
  return Object.entries(secrets).map(([key, value]) => ({ key, value }));
}
