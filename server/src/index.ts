#!/usr/bin/env node

import express from 'express'
import { createServer } from 'http'
import compression from 'compression'
import { resolve } from 'path'
import cors from 'cors'
import { sourceController } from './source-controller'
import { urlController } from './url-controller'
import { init } from './scheduler'
import { subscriptionsController } from './subscriptions-controller'
import { linksController } from './link-controller'
import { createRateLimiter } from './utils/rate-limiter'
import { createStatsEndpoints } from './stats'
import { initImages } from './utils/images'
import { findAndCleanDuplicates } from './duplicates'
import { flushWrites } from './utils/db'

// Clients ask for almost everything again, but they have a copy of it. Files with a hash in their name never change.
const HASHED_FILE = /\.[0-9a-f]{8,}\.\w+$/
const FILE = /\.(js|css|json|map|webmanifest|woff2?|ico|svg|png|jpe?g|gif|webp|avif)$/i
const REVALIDATE = 'no-cache'
const webFolder = resolve(__dirname, '../../dist/web')

const app = express()
const server = createServer(app)
app.use(cors(), compression({ level: 4 }), express.json({ limit: '2mb' }), express.static(webFolder, {
    setHeaders: (res, path) => {
        res.setHeader('Cache-Control', HASHED_FILE.test(path) ? 'public, max-age=31536000, immutable' : REVALIDATE)
    }
}))
initImages(app)

// far more than one client with popup, service worker and web app needs, because it waits for most of the answers
app.use(createRateLimiter({ slowDown: 50, block: 300, seconds: 30 }))

createStatsEndpoints(app)
sourceController(app)
urlController(app)
subscriptionsController(app)
linksController(app)

app.get('/api/*', (_req, res) => {
    res.status(404).json({
        valid: false,
        message: 'Unknown Endpoint.'
    })
})

app.get('/*', (req, res) => {
    res.set('Cache-Control', REVALIDATE)
    // the start page instead of a missing script would be stored by the service worker of the web app
    if (FILE.test(req.path)) {
        return res.sendStatus(404)
    }
    res.status(200).sendFile(resolve(webFolder, 'index.html'))
})

const port = Number(process.env.PORT) || 43214

findAndCleanDuplicates()

;['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => {
    // clients already got the confirmation for those changes
    flushWrites()
    process.exit(0)
}))
// the server stops afterwards, as without this listener
process.on('uncaughtExceptionMonitor', flushWrites)

server.listen(port, '0.0.0.0', () => {
    console.log(`listening to http://localhost:${port}/`)
    init()
    setInterval(() => {
        findAndCleanDuplicates()
    }, 1000 * 60 * 60 * 24) // every 24 hours
})
