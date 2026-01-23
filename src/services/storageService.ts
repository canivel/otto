/**
 * Storage service for S3-compatible artifact storage
 * Handles upload, download (presigned URLs), and deletion of artifacts
 */

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { eq, and } from 'drizzle-orm';
import { getDb } from '../db/index.js';
import { artifacts, projects, type NewArtifact, type Artifact } from '../db/schema/index.js';
import { config } from '../config/index.js';

/**
 * S3 client singleton
 * Lazily initialized to support testing without credentials
 */
let s3Client: S3Client | null = null;

/**
 * Get S3 client instance
 * Creates a new client if one doesn't exist
 */
function getS3Client(): S3Client {
  if (!s3Client) {
    const clientConfig: ConstructorParameters<typeof S3Client>[0] = {
      region: config.s3.region,
    };

    // Only add credentials if provided (allows IAM role usage in production)
    if (config.s3.accessKeyId && config.s3.secretAccessKey) {
      clientConfig.credentials = {
        accessKeyId: config.s3.accessKeyId,
        secretAccessKey: config.s3.secretAccessKey,
      };
    }

    s3Client = new S3Client(clientConfig);
  }
  return s3Client;
}

/**
 * Generate S3 key for an artifact
 * Organizes artifacts by org/project/run path for easy management
 *
 * @param orgId - Organization ID
 * @param projectId - Project ID
 * @param runId - Run ID
 * @param path - File path (relative to project root)
 * @returns S3 object key
 */
function generateS3Key(orgId: string, projectId: string, runId: string, path: string): string {
  // Sanitize path to prevent directory traversal
  const sanitizedPath = path.replace(/^\/+/, '').replace(/\.\.+/g, '');
  return `${orgId}/${projectId}/${runId}/${sanitizedPath}`;
}

/**
 * Options for uploading an artifact
 */
export interface UploadArtifactOptions {
  runId: string;
  projectId: string;
  orgId: string;
  path: string;
  content: Buffer | Uint8Array | string;
  contentType: string;
}

/**
 * Upload an artifact to S3 and store metadata in the database
 *
 * @param options - Upload options
 * @returns Created artifact record
 */
export async function uploadArtifact(options: UploadArtifactOptions): Promise<Artifact> {
  const { runId, projectId, orgId, path, content, contentType } = options;

  const s3Key = generateS3Key(orgId, projectId, runId, path);
  const bucket = config.s3.bucket;

  // Calculate size
  const size = typeof content === 'string' ? Buffer.byteLength(content) : content.length;

  // Upload to S3
  const client = getS3Client();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: s3Key,
      Body: content,
      ContentType: contentType,
    })
  );

  // Store metadata in database
  const db = getDb();
  const newArtifact: NewArtifact = {
    runId,
    projectId,
    path,
    contentType,
    size,
    storageUrl: `s3://${bucket}/${s3Key}`,
  };

  const [artifact] = await db.insert(artifacts).values(newArtifact).returning();

  if (!artifact) {
    throw new Error('Failed to create artifact record');
  }

  return artifact;
}

/**
 * Get a presigned URL for downloading an artifact
 *
 * @param artifactId - Artifact ID
 * @param orgId - Organization ID (for access control)
 * @param expiresIn - URL expiration time in seconds (default: 3600 = 1 hour)
 * @returns Presigned URL for downloading the artifact
 */
export async function getArtifactUrl(
  artifactId: string,
  orgId: string,
  expiresIn = 3600
): Promise<string> {
  const db = getDb();

  // Get artifact with project info for org validation
  const [artifact] = await db
    .select({
      artifact: artifacts,
      projectOrgId: projects.orgId,
    })
    .from(artifacts)
    .innerJoin(projects, eq(artifacts.projectId, projects.id))
    .where(eq(artifacts.id, artifactId))
    .limit(1);

  if (!artifact) {
    const error = new Error('Artifact not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Validate org access
  if (artifact.projectOrgId !== orgId) {
    const error = new Error('Access denied: artifact belongs to a different organization');
    (error as Error & { code: string }).code = 'FORBIDDEN';
    throw error;
  }

  // Parse S3 URL to get bucket and key
  const storageUrl = artifact.artifact.storageUrl;
  const s3Match = storageUrl.match(/^s3:\/\/([^/]+)\/(.+)$/);

  if (!s3Match) {
    throw new Error('Invalid storage URL format');
  }

  const [, bucket, key] = s3Match;

  // Generate presigned URL
  const client = getS3Client();
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });

  const url = await getSignedUrl(client, command, { expiresIn });
  return url;
}

/**
 * Delete an artifact from S3 and the database
 *
 * @param artifactId - Artifact ID
 * @param orgId - Organization ID (for access control)
 */
export async function deleteArtifact(artifactId: string, orgId: string): Promise<void> {
  const db = getDb();

  // Get artifact with project info for org validation
  const [artifact] = await db
    .select({
      artifact: artifacts,
      projectOrgId: projects.orgId,
    })
    .from(artifacts)
    .innerJoin(projects, eq(artifacts.projectId, projects.id))
    .where(eq(artifacts.id, artifactId))
    .limit(1);

  if (!artifact) {
    const error = new Error('Artifact not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Validate org access
  if (artifact.projectOrgId !== orgId) {
    const error = new Error('Access denied: artifact belongs to a different organization');
    (error as Error & { code: string }).code = 'FORBIDDEN';
    throw error;
  }

  // Parse S3 URL to get bucket and key
  const storageUrl = artifact.artifact.storageUrl;
  const s3Match = storageUrl.match(/^s3:\/\/([^/]+)\/(.+)$/);

  if (s3Match) {
    const [, bucket, key] = s3Match;

    // Delete from S3
    const client = getS3Client();
    await client.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
  }

  // Delete from database
  await db.delete(artifacts).where(eq(artifacts.id, artifactId));
}

/**
 * Get artifacts for a project
 *
 * @param projectId - Project ID
 * @param orgId - Organization ID (for access control)
 * @param options - Pagination options
 * @returns List of artifacts with pagination info
 */
export async function getProjectArtifacts(
  projectId: string,
  orgId: string,
  options: { limit?: number; offset?: number; runId?: string } = {}
): Promise<{ artifacts: Artifact[]; total: number }> {
  const { limit = 50, offset = 0, runId } = options;

  const db = getDb();

  // Verify project belongs to org
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.orgId, orgId)))
    .limit(1);

  if (!project) {
    const error = new Error('Project not found');
    (error as Error & { code: string }).code = 'NOT_FOUND';
    throw error;
  }

  // Build query conditions
  const conditions = [eq(artifacts.projectId, projectId)];
  if (runId) {
    conditions.push(eq(artifacts.runId, runId));
  }

  // Get artifacts
  const result = await db
    .select()
    .from(artifacts)
    .where(and(...conditions))
    .orderBy(artifacts.createdAt)
    .limit(limit)
    .offset(offset);

  // Get total count by counting all matching rows
  const totalQuery = await db
    .select({ id: artifacts.id })
    .from(artifacts)
    .where(and(...conditions));
  const total = totalQuery.length;

  return { artifacts: result, total };
}

/**
 * Upload multiple artifacts for a run
 * Useful for batch uploading files after run completion
 *
 * @param runId - Run ID
 * @param projectId - Project ID
 * @param orgId - Organization ID
 * @param files - Array of files to upload
 * @returns Created artifact records
 */
export async function uploadRunArtifacts(
  runId: string,
  projectId: string,
  orgId: string,
  files: Array<{
    path: string;
    content: Buffer | Uint8Array | string;
    contentType: string;
  }>
): Promise<Artifact[]> {
  const results: Artifact[] = [];

  for (const file of files) {
    const artifact = await uploadArtifact({
      runId,
      projectId,
      orgId,
      path: file.path,
      content: file.content,
      contentType: file.contentType,
    });
    results.push(artifact);
  }

  return results;
}

/**
 * Check if an artifact exists in S3
 *
 * @param artifactId - Artifact ID
 * @param orgId - Organization ID (for access control)
 * @returns true if the artifact exists in S3
 */
export async function checkArtifactExists(artifactId: string, orgId: string): Promise<boolean> {
  const db = getDb();

  // Get artifact with project info for org validation
  const [artifact] = await db
    .select({
      artifact: artifacts,
      projectOrgId: projects.orgId,
    })
    .from(artifacts)
    .innerJoin(projects, eq(artifacts.projectId, projects.id))
    .where(eq(artifacts.id, artifactId))
    .limit(1);

  if (!artifact) {
    return false;
  }

  // Validate org access
  if (artifact.projectOrgId !== orgId) {
    return false;
  }

  // Parse S3 URL
  const storageUrl = artifact.artifact.storageUrl;
  const s3Match = storageUrl.match(/^s3:\/\/([^/]+)\/(.+)$/);

  if (!s3Match) {
    return false;
  }

  const [, bucket, key] = s3Match;

  try {
    const client = getS3Client();
    await client.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Reset S3 client (useful for testing)
 */
export function resetS3Client(): void {
  s3Client = null;
}
