/**
 * CLI local project configuration utilities
 * Handles .otto-cloud.json file in the current directory
 */

import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

/**
 * Local project configuration file name
 */
const PROJECT_CONFIG_FILE = '.otto-cloud.json';

/**
 * Local project configuration
 */
export interface LocalProjectConfig {
  /** Linked project ID */
  projectId: string;
  /** Project name (for display) */
  projectName?: string;
  /** Organization ID */
  orgId?: string;
  /** Organization name (for display) */
  orgName?: string;
  /** When the link was created */
  linkedAt?: string;
}

/**
 * Get the path to the local project config file
 *
 * @param directory - Directory to check (defaults to cwd)
 * @returns Path to the config file
 */
export function getProjectConfigPath(directory?: string): string {
  return join(directory ?? process.cwd(), PROJECT_CONFIG_FILE);
}

/**
 * Load local project configuration
 *
 * @param directory - Directory to check (defaults to cwd)
 * @returns Project config or null if not found
 */
export function loadLocalProjectConfig(directory?: string): LocalProjectConfig | null {
  const configPath = getProjectConfigPath(directory);
  try {
    if (!existsSync(configPath)) {
      return null;
    }
    const content = readFileSync(configPath, 'utf-8');
    return JSON.parse(content) as LocalProjectConfig;
  } catch {
    return null;
  }
}

/**
 * Save local project configuration
 *
 * @param config - Project configuration to save
 * @param directory - Directory to save in (defaults to cwd)
 */
export function saveLocalProjectConfig(config: LocalProjectConfig, directory?: string): void {
  const configPath = getProjectConfigPath(directory);
  writeFileSync(configPath, JSON.stringify(config, null, 2));
}

/**
 * Check if the current directory is linked to a project
 *
 * @param directory - Directory to check (defaults to cwd)
 * @returns true if linked to a project
 */
export function isLinkedToProject(directory?: string): boolean {
  const config = loadLocalProjectConfig(directory);
  return config !== null && !!config.projectId;
}

/**
 * Get the linked project ID for the current directory
 *
 * @param directory - Directory to check (defaults to cwd)
 * @returns Project ID or null if not linked
 */
export function getLinkedProjectId(directory?: string): string | null {
  const config = loadLocalProjectConfig(directory);
  return config?.projectId ?? null;
}

/**
 * Clear the local project link
 *
 * @param directory - Directory to clear (defaults to cwd)
 * @returns true if successfully cleared
 */
export function clearLocalProjectLink(directory?: string): boolean {
  const configPath = getProjectConfigPath(directory);
  try {
    if (existsSync(configPath)) {
      const { unlinkSync } = require('fs');
      unlinkSync(configPath);
    }
    return true;
  } catch {
    return false;
  }
}
