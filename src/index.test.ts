import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from './index.js';

describe('Health Check', () => {
  it('should return ok status from /health endpoint', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('status', 'ok');
    expect(response.body).toHaveProperty('timestamp');
  });

  it('should return welcome message from root endpoint', async () => {
    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty('message', 'Otto Cloud API');
  });
});
