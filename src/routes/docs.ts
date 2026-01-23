/**
 * API Documentation routes
 * Serves Swagger UI for interactive API exploration
 */

import { Router, Request, Response } from 'express';
import swaggerUi from 'swagger-ui-express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import YAML from 'yamljs';
import { logger } from '../utils/logger.js';

const router = Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load OpenAPI specification from YAML
const openapiPath = path.join(__dirname, '../docs/openapi.yaml');
let swaggerDocument: object = {};

try {
  if (fs.existsSync(openapiPath)) {
    swaggerDocument = YAML.load(openapiPath) as object;
  }
} catch (error) {
  logger.error('Failed to load OpenAPI specification:', error);
}

// Swagger UI options
const swaggerUiOptions: swaggerUi.SwaggerUiOptions = {
  customCss: `
    .swagger-ui .topbar { display: none; }
    .swagger-ui .info { margin-top: 20px; }
    .swagger-ui .info .title { color: #1f2937; }
  `,
  customSiteTitle: 'Otto Agent API Documentation',
  customfavIcon: '/favicon.ico',
};

// Serve Swagger UI
router.use('/', swaggerUi.serve);
router.get('/', swaggerUi.setup(swaggerDocument, swaggerUiOptions));

// Serve OpenAPI spec as JSON
router.get('/openapi.json', (_req: Request, res: Response) => {
  res.json(swaggerDocument);
});

// Serve OpenAPI spec as YAML
router.get('/openapi.yaml', (_req: Request, res: Response) => {
  res.type('text/yaml');
  try {
    const yamlContent = fs.readFileSync(openapiPath, 'utf8');
    res.send(yamlContent);
  } catch {
    res.status(500).send('Failed to read OpenAPI specification');
  }
});

export { router as docsRouter };
