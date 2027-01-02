#!/usr/bin/env node

import express from 'express'
import compression from 'compression'
import { extname, resolve } from 'path'
import cors from 'cors'
import { sourceController } from './source-controller'
import { urlController } from './url-controller'
import { init } from './scheduler'
import { linksController } from './link-controller'
import { rateLimiter } from './utils/rate-limiter'
import { createStatsEndpoints } from './stats'
import { initImages } from './utils/images'
import { findAndCleanDuplicates } from './duplicates'
import { flushWrites } from './utils/db'

const webFolder = resolve(__dirname, '../../dist/web')
const port = Number(process.env.PORT) || 43214

const app = express()
app.use(cors(), compression({ level: 4 }), express.json({ limit: '2mb' }), express.static(webFolder))
initImages(app)
app.use(rateLimiter)

createStatsEndpoints(app)
sourceController(app)
urlController(app)
linksController(app)

app.get('/api/*', (_req, res) => {
    res.status(404).json({
        valid: false,
        message: 'Unknown Endpoint.'
    })
})

app.get('/*', (req, res) => {
    // the start page instead of a missing script would be stored by the service worker of the web app
    extname(req.path) ? res.sendStatus(404) : res.sendFile(resolve(webFolder, 'index.html'))
})

findAndCleanDuplicates()
setInterval(findAndCleanDuplicates, 24 * 60 * 60 * 1000)

;['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => {
    // clients already got the confirmation for those changes
    flushWrites()
    process.exit(0)
}))
// the server stops afterwards, as without this listener
process.on('uncaughtExceptionMonitor', flushWrites)

app.listen(port, '0.0.0.0', () => {
    console.log(`listening to http://localhost:${port}/`)
    init()
})
