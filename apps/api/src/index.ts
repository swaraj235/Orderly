import { createServer } from 'node:http'
import { createApp } from './app.js'
import { env } from './lib/env.js'
import { logger } from './lib/logger.js'

const app = createApp()
const httpServer = createServer(app)

httpServer.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, '🚀  Orderly API started')
})

// Graceful shutdown
const shutdown = (signal: string) => {
  logger.info({ signal }, 'Shutdown signal received')
  httpServer.close(() => {
    logger.info('HTTP server closed')
    process.exit(0)
  })

  // Force exit after 10 seconds
  setTimeout(() => {
    logger.error('Forced shutdown after timeout')
    process.exit(1)
  }, 10_000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
