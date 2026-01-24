/**
 * PRD Generation Service
 * Spawns the Otto CLI to generate PRDs using AI
 */

import { spawn } from 'child_process';
import { join } from 'path';
import { existsSync, mkdirSync, readFileSync, unlinkSync } from 'fs';
import { randomUUID } from 'crypto';
import logger from '../utils/logger.js';

export interface PrdGenerationOptions {
  /** Project description or request */
  description: string;
  /** Project directory path (where the repo is cloned) */
  projectPath: string;
  /** Optional callback for streaming output */
  onOutput?: (data: string) => void;
  /** Optional callback when generation completes */
  onComplete?: (prdContent: unknown) => void;
  /** Optional callback on error */
  onError?: (error: Error) => void;
}

export interface PrdGenerationResult {
  success: boolean;
  prdContent?: unknown;
  error?: string;
  logs: string[];
}

/**
 * Generate a PRD using the Otto CLI
 * This spawns `otto prd "description"` which uses Claude to generate a PRD
 */
export async function generatePrd(options: PrdGenerationOptions): Promise<PrdGenerationResult> {
  const { description, projectPath, onOutput, onComplete, onError } = options;
  const logs: string[] = [];

  return new Promise((resolve) => {
    // Create a temporary output file for the PRD
    const tempDir = join(projectPath, '.otto', '.tmp');
    if (!existsSync(tempDir)) {
      mkdirSync(tempDir, { recursive: true });
    }
    const outputPath = join(tempDir, `prd-${randomUUID()}.json`);

    // Build the otto prd command
    // otto prd "description" --out path
    const ottoBin = join(projectPath, 'bin', 'otto.cjs');

    // Check if otto CLI exists in the project
    if (!existsSync(ottoBin)) {
      const error = new Error('Otto CLI not found in project. Run `otto install` first.');
      logger.error('PRD generation failed: Otto CLI not found', { projectPath });
      onError?.(error);
      resolve({
        success: false,
        error: error.message,
        logs,
      });
      return;
    }

    logger.info('Starting PRD generation', { projectPath, description: description.substring(0, 100) });

    // Spawn the otto prd command
    const child = spawn('node', [ottoBin, 'prd', description, '--out', outputPath], {
      cwd: projectPath,
      env: {
        ...process.env,
        // Ensure non-interactive mode
        CI: 'true',
        FORCE_COLOR: '0',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout?.on('data', (data: Buffer) => {
      const text = data.toString();
      stdout += text;
      logs.push(text);
      onOutput?.(text);
    });

    child.stderr?.on('data', (data: Buffer) => {
      const text = data.toString();
      stderr += text;
      logs.push(`[stderr] ${text}`);
      onOutput?.(text);
    });

    child.on('error', (error) => {
      logger.error('PRD generation process error', { error: error.message });
      onError?.(error);
      resolve({
        success: false,
        error: error.message,
        logs,
      });
    });

    child.on('close', (code) => {
      logger.info('PRD generation process completed', { code });

      if (code !== 0) {
        const error = new Error(`PRD generation failed with exit code ${code}`);
        onError?.(error);
        resolve({
          success: false,
          error: `Process exited with code ${code}. ${stderr}`,
          logs,
        });
        return;
      }

      // Try to read the generated PRD
      try {
        if (existsSync(outputPath)) {
          const prdContent = JSON.parse(readFileSync(outputPath, 'utf-8'));

          // Clean up temp file
          unlinkSync(outputPath);

          onComplete?.(prdContent);
          resolve({
            success: true,
            prdContent,
            logs,
          });
        } else {
          // PRD might be in the default location
          const defaultPrdPath = join(projectPath, '.agents', 'tasks', 'prd.json');
          if (existsSync(defaultPrdPath)) {
            const prdContent = JSON.parse(readFileSync(defaultPrdPath, 'utf-8'));
            onComplete?.(prdContent);
            resolve({
              success: true,
              prdContent,
              logs,
            });
          } else {
            const error = new Error('PRD file not found after generation');
            onError?.(error);
            resolve({
              success: false,
              error: error.message,
              logs,
            });
          }
        }
      } catch (parseError) {
        const error = parseError instanceof Error ? parseError : new Error('Failed to parse PRD');
        logger.error('Failed to parse generated PRD', { error: error.message });
        onError?.(error);
        resolve({
          success: false,
          error: error.message,
          logs,
        });
      }
    });

    // Set a timeout (PRD generation can take a while with AI)
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      const error = new Error('PRD generation timed out after 5 minutes');
      onError?.(error);
      resolve({
        success: false,
        error: error.message,
        logs,
      });
    }, 5 * 60 * 1000); // 5 minute timeout

    child.on('close', () => {
      clearTimeout(timeout);
    });
  });
}

/**
 * Generate a simple PRD structure without using the Otto CLI
 * This is a fallback for when Otto CLI is not available or for quick PRD creation
 */
export function generateSimplePrd(description: string, projectName: string): unknown {
  return {
    version: 1,
    project: projectName,
    overview: description,
    goals: [],
    nonGoals: [],
    successMetrics: [],
    openQuestions: [],
    stack: {},
    routes: [],
    uiNotes: [],
    dataModel: [],
    rules: [],
    qualityGates: ['npm run typecheck', 'npm run build', 'npm run test'],
    stories: [],
  };
}
