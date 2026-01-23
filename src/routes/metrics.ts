/**
 * Metrics endpoint for Prometheus scraping
 */

import { Router, Request, Response } from 'express';
import { getMetrics, getMetricsContentType } from '../services/metricsService.js';
import { logger } from '../utils/logger.js';

const router = Router();

/**
 * GET /metrics
 * Returns Prometheus-formatted metrics
 */
router.get('/', (_req: Request, res: Response): void => {
  void (async (): Promise<void> => {
    try {
      const metrics = await getMetrics();
      res.set('Content-Type', getMetricsContentType());
      res.send(metrics);
    } catch (error) {
      logger.error('Failed to collect metrics', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      res.status(500).json({
        error: 'MetricsError',
        message: 'Failed to collect metrics',
      });
    }
  })();
});

export { router as metricsRouter };
