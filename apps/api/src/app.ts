import express, { type Request, type Response, type NextFunction } from 'express'
import helmet from 'helmet'
import cors from 'cors'
import pinoHttp from 'pino-http'
import { env } from './lib/env.js'
import { logger } from './lib/logger.js'
import { AppError } from './lib/errors.js'
import { healthRouter } from './modules/health/health.router.js'

export function createApp() {
  const app = express()

  // ── Security headers ────────────────────────────────────────────────────────
  app.use(helmet())

  // ── CORS ────────────────────────────────────────────────────────────────────
  app.use(
    cors({
      origin: env.CORS_ORIGIN,
      credentials: true,
    }),
  )

  // ── Request logging ─────────────────────────────────────────────────────────
  app.use(pinoHttp({ logger }))

  // ── Body parsing ─────────────────────────────────────────────────────────────
  app.use(express.json())
  app.use(express.urlencoded({ extended: false }))

  // ── Routes ───────────────────────────────────────────────────────────────────
  app.use('/health', healthRouter)

  // ── 404 handler ──────────────────────────────────────────────────────────────
  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      type: 'https://orderly.menu/errors/not-found',
      title: 'Not Found',
      status: 404,
      detail: 'The requested resource does not exist',
    })
  })

  // ── Global error handler ─────────────────────────────────────────────────────
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        type: `https://orderly.menu/errors/${err.code.toLowerCase().replace(/_/g, '-')}`,
        title: err.code.replace(/_/g, ' '),
        status: err.statusCode,
        detail: err.detail,
      })
      return
    }

    logger.error(err, 'Unhandled error')
    res.status(500).json({
      type: 'https://orderly.menu/errors/internal-server-error',
      title: 'Internal Server Error',
      status: 500,
      detail: 'An unexpected error occurred',
    })
  })

  return app
}
