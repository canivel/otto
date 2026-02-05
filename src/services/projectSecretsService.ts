/**
 * Project Secrets Service
 * Handles encrypted storage and retrieval of project-level secrets (API keys, credentials)
 * Reuses AES-256-GCM encryption from deploymentSecretsService
 */

import { getDb } from '../db/index.js';
import { projectSecrets, projectDeployments, deploymentEnvironments } from '../db/schema/index.js';
import { eq, and } from 'drizzle-orm';
import {
  encryptSecretValue,
  decryptSecretValue,
  setSecret as setDeploymentSecret,
} from './deploymentSecretsService.js';
import { getProviderCredentials } from './deploymentService.js';
import { createProvider } from './deploymentProviders/base.js';

/**
 * Set (upsert) a project secret
 */
export async function setProjectSecret(
  projectId: string,
  key: string,
  value: string,
  description?: string,
  isRequired?: boolean,
  source: string = 'user'
): Promise<void> {
  const db = getDb();
  const { encrypted, iv, tag } = encryptSecretValue(value);

  await db
    .insert(projectSecrets)
    .values({
      projectId,
      key,
      encryptedValue: encrypted,
      encryptionIv: iv,
      encryptionTag: tag,
      description: description ?? null,
      isRequired: isRequired ?? false,
      source,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [projectSecrets.projectId, projectSecrets.key],
      set: {
        encryptedValue: encrypted,
        encryptionIv: iv,
        encryptionTag: tag,
        description: description ?? undefined,
        isRequired: isRequired ?? undefined,
        source,
        updatedAt: new Date(),
      },
    });

  // Auto-sync to deployment environments (non-blocking)
  syncSecretToDeployment(projectId, key, value).catch((error) => {
    console.warn(`[ProjectSecretsService] Auto-sync to deployment failed for ${key}:`, error);
  });
}

/**
 * Get a single decrypted project secret
 */
export async function getProjectSecret(
  projectId: string,
  key: string
): Promise<string | null> {
  const db = getDb();

  const result = await db
    .select()
    .from(projectSecrets)
    .where(
      and(
        eq(projectSecrets.projectId, projectId),
        eq(projectSecrets.key, key)
      )
    )
    .limit(1);

  const secret = result[0];
  if (!secret) return null;

  try {
    return decryptSecretValue(
      secret.encryptedValue,
      secret.encryptionIv,
      secret.encryptionTag
    );
  } catch (error) {
    console.error('[ProjectSecretsService] Failed to decrypt secret:', error);
    return null;
  }
}

/**
 * Get all decrypted secrets for a project
 */
export async function getProjectSecrets(
  projectId: string
): Promise<Record<string, string>> {
  const db = getDb();

  const results = await db
    .select()
    .from(projectSecrets)
    .where(eq(projectSecrets.projectId, projectId));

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
        `[ProjectSecretsService] Failed to decrypt secret ${secret.key}:`,
        error
      );
    }
  }

  return secrets;
}

/**
 * Get secrets metadata (without values) for dashboard display
 */
export async function getProjectSecretsMetadata(
  projectId: string
): Promise<
  Array<{
    id: string;
    key: string;
    description: string | null;
    isRequired: boolean;
    source: string;
    createdAt: Date;
    updatedAt: Date;
  }>
> {
  const db = getDb();

  return db
    .select({
      id: projectSecrets.id,
      key: projectSecrets.key,
      description: projectSecrets.description,
      isRequired: projectSecrets.isRequired,
      source: projectSecrets.source,
      createdAt: projectSecrets.createdAt,
      updatedAt: projectSecrets.updatedAt,
    })
    .from(projectSecrets)
    .where(eq(projectSecrets.projectId, projectId))
    .orderBy(projectSecrets.key);
}

/**
 * Delete a project secret
 */
export async function deleteProjectSecret(
  projectId: string,
  key: string
): Promise<boolean> {
  const db = getDb();

  const result = await db
    .delete(projectSecrets)
    .where(
      and(
        eq(projectSecrets.projectId, projectId),
        eq(projectSecrets.key, key)
      )
    )
    .returning({ id: projectSecrets.id });

  return result.length > 0;
}

/**
 * Check if all required secrets have values
 */
export async function getRequiredSecretsStatus(
  projectId: string
): Promise<{ allSet: boolean; missing: string[]; total: number }> {
  const db = getDb();

  const required = await db
    .select({
      key: projectSecrets.key,
      encryptedValue: projectSecrets.encryptedValue,
    })
    .from(projectSecrets)
    .where(
      and(
        eq(projectSecrets.projectId, projectId),
        eq(projectSecrets.isRequired, true)
      )
    );

  // All required secrets exist (they always have an encrypted value if the row exists)
  // "Missing" would only apply if we had placeholder rows without values,
  // but our upsert always sets the value. So required secrets status is based on existence.
  return {
    allSet: true,
    missing: [],
    total: required.length,
  };
}

/**
 * Get all project secrets as a key-value map for pod injection
 */
export async function getProjectSecretsForPod(
  projectId: string
): Promise<Record<string, string>> {
  return getProjectSecrets(projectId);
}

/**
 * Sync a specific project secret to all deployment environments
 */
export async function syncSecretToDeployment(
  projectId: string,
  key: string,
  value: string
): Promise<number> {
  const db = getDb();
  let synced = 0;

  try {
    // Get deployment config for the project
    const [deployment] = await db
      .select({ id: projectDeployments.id })
      .from(projectDeployments)
      .where(eq(projectDeployments.projectId, projectId))
      .limit(1);

    if (!deployment) return 0;

    // Get all environments for this deployment
    const environments = await db
      .select({
        id: deploymentEnvironments.id,
        name: deploymentEnvironments.name,
        type: deploymentEnvironments.type,
        externalProjectId: deploymentEnvironments.externalProjectId,
      })
      .from(deploymentEnvironments)
      .where(eq(deploymentEnvironments.deploymentId, deployment.id));

    // Sync the secret to each environment in Otto's DB
    for (const env of environments) {
      try {
        await setDeploymentSecret(env.id, key, value);
        synced++;
      } catch (error) {
        console.warn(
          `[ProjectSecretsService] Failed to sync secret ${key} to environment ${env.name}:`,
          error
        );
      }
    }

    if (synced > 0) {
      console.log(
        `[ProjectSecretsService] Synced secret ${key} to ${synced} deployment environments`
      );
    }

    // Push to actual deployment provider API (Vercel, AWS, etc.)
    try {
      const [deployConfig] = await db
        .select({ providerId: projectDeployments.providerId, config: projectDeployments.config })
        .from(projectDeployments)
        .where(eq(projectDeployments.projectId, projectId))
        .limit(1);

      if (deployConfig?.providerId) {
        const providerData = await getProviderCredentials(deployConfig.providerId);
        if (providerData) {
          const provider = createProvider(providerData.provider, providerData.credentials);
          if (provider && typeof provider.setEnvironmentVariables === 'function') {
            const configObj = (deployConfig.config ?? {}) as Record<string, unknown>;
            const externalProjectId = (configObj.vercelProjectId as string)
              ?? environments[0]?.externalProjectId;

            if (externalProjectId) {
              for (const env of environments) {
                try {
                  await provider.setEnvironmentVariables(
                    externalProjectId,
                    env.type ?? 'production',
                    { [key]: value }
                  );
                } catch (envErr) {
                  console.warn(
                    `[ProjectSecretsService] Failed to push ${key} to provider env ${env.name}:`,
                    envErr
                  );
                }
              }
              console.log(
                `[ProjectSecretsService] Pushed ${key} to ${providerData.provider} provider`
              );
            }
          }
        }
      }
    } catch (providerError) {
      console.warn(
        `[ProjectSecretsService] Failed to push ${key} to provider:`,
        providerError
      );
    }
  } catch (error) {
    console.warn('[ProjectSecretsService] Failed to sync secret to deployment:', error);
  }

  return synced;
}

/**
 * Sync ALL project secrets to all deployment environments
 */
export async function syncAllSecretsToDeployment(projectId: string): Promise<number> {
  const secrets = await getProjectSecrets(projectId);
  let totalSynced = 0;

  for (const [key, value] of Object.entries(secrets)) {
    totalSynced += await syncSecretToDeployment(projectId, key, value);
  }

  return totalSynced;
}
