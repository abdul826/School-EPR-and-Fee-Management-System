import { Router } from 'express';

export function healthRoutes({ platformConnection, redis }) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', uptimeSeconds: Math.round(process.uptime()) } });
  });

  router.get('/ready', async (_req, res) => {
    const checks = { mongo: 'down', redis: 'down' };
    try {
      await platformConnection.db.admin().ping();
      checks.mongo = 'up';
    } catch {
      /* reported below */
    }
    try {
      if ((await redis.ping()) === 'PONG') checks.redis = 'up';
    } catch {
      /* reported below */
    }
    const ready = Object.values(checks).every((v) => v === 'up');
    res.status(ready ? 200 : 503).json({ success: ready, data: { status: ready ? 'ready' : 'degraded', checks } });
  });

  return router;
}
