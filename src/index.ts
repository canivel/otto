import express, { Request, Response } from 'express';

const app = express();
const PORT = process.env['PORT'] ?? 3000;

app.use(express.json());

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/', (_req: Request, res: Response) => {
  res.json({ message: 'Otto Cloud API' });
});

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
