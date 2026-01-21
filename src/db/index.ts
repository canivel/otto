/**
 * Database connection and health check
 * Uses PostgreSQL via pg with Drizzle ORM
 */

import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

const { Pool } = pg;

export interface DatabaseConfig {
  connectionString: string;
  maxConnections?: number;
  idleTimeoutMs?: number;
  connectionTimeoutMs?: number;
}

export interface HealthCheckResult {
  healthy: boolean;
  version: string | null;
  error: string | null;
  responseTimeMs: number;
}

/**
 * Custom error class for database connection errors
 */
export class DatabaseConnectionError extends Error {
  constructor(
    message: string,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'DatabaseConnectionError';
  }
}

/**
 * Get database URL from environment with validation
 */
function getDatabaseUrl(): string {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    throw new DatabaseConnectionError(
      'DATABASE_URL environment variable is not set. Please configure your database connection.'
    );
  }
  return url;
}

/**
 * Create a new PostgreSQL connection pool
 */
function createPool(config?: Partial<DatabaseConfig>): pg.Pool {
  const connectionString = config?.connectionString ?? getDatabaseUrl();

  return new Pool({
    connectionString,
    max: config?.maxConnections ?? 10,
    idleTimeoutMillis: config?.idleTimeoutMs ?? 30000,
    connectionTimeoutMillis: config?.connectionTimeoutMs ?? 5000,
  });
}

// Default pool instance (lazy initialization)
let defaultPool: pg.Pool | null = null;

/**
 * Get or create the default database pool
 */
export function getPool(): pg.Pool {
  if (!defaultPool) {
    defaultPool = createPool();
  }
  return defaultPool;
}

/**
 * Get the Drizzle database instance
 */
export function getDb(): ReturnType<typeof drizzle<Record<string, never>>> {
  return drizzle(getPool());
}

/**
 * Perform a health check on the database connection
 * Returns the database server version on success
 */
export async function healthCheck(): Promise<HealthCheckResult> {
  const startTime = Date.now();
  const pool = getPool();

  try {
    const result = await pool.query<{ version: string }>('SELECT version()');
    const version = result.rows[0]?.version ?? null;

    return {
      healthy: true,
      version,
      error: null,
      responseTimeMs: Date.now() - startTime,
    };
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    return {
      healthy: false,
      version: null,
      error: error.message,
      responseTimeMs: Date.now() - startTime,
    };
  }
}

/**
 * Close the database connection pool
 */
export async function closePool(): Promise<void> {
  if (defaultPool) {
    await defaultPool.end();
    defaultPool = null;
  }
}

/**
 * Create a custom pool with specific configuration
 * Useful for testing or custom connection needs
 */
export function createCustomPool(config: DatabaseConfig): pg.Pool {
  return createPool(config);
}
