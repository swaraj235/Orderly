import { Router, type Request, type Response } from 'express'
import { sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import { logger } from '../../lib/logger.js'

export const healthRouter = Router()

// Liveness — is the process alive?
healthRouter.get('/', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// Readiness — is the process ready to serve traffic (DB reachable)?
healthRouter.get('/ready', async (_req: Request, res: Response) => {
  try {
    await db.execute(sql`SELECT 1`)
    res.json({ status: 'ready', db: 'connected', timestamp: new Date().toISOString() })
  } catch (err) {
    logger.error(err, 'Readiness check: DB not reachable')
    res.status(503).json({
      status: 'not ready',
      db: 'unreachable',
      timestamp: new Date().toISOString(),
    })
  }
})
