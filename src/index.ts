import express, { Request, Response } from 'express';
import { authMiddleware } from './middleware/auth.js';
import { authRouter } from './routes/auth.js';
import { organizationsRouter } from './routes/organizations.js';
import { projectsRouter } from './routes/projects.js';
import { prdsRouter } from './routes/prds.js';
import { storiesRouter } from './routes/stories.js';
import { githubRouter } from './routes/github.js';
import { runsRouter } from './routes/runs.js';

const app = express();
const PORT = process.env['PORT'] ?? 3000;

app.use(express.json());

// Clerk authentication middleware
app.use(authMiddleware);

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/', (_req: Request, res: Response) => {
  res.json({ message: 'Otto Cloud API' });
});

// Auth routes
app.use('/api/auth', authRouter);

// Organization routes
app.use('/api/orgs', organizationsRouter);

// Project routes
app.use('/api/projects', projectsRouter);

// PRD routes (nested under projects)
app.use('/api/projects/:projectId/prd', prdsRouter);

// Story routes (nested under projects)
app.use('/api/projects/:projectId/stories', storiesRouter);

// GitHub routes
app.use('/api/github', githubRouter);

// Run routes (nested under projects)
app.use('/api/projects/:projectId/runs', runsRouter);

export function startServer(): void {
  app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`Server running on port ${PORT}`);
  });
}

export { app };

// Start server if running directly
if (import.meta.url === `file://${process.argv[1]}`) {
  startServer();
}
