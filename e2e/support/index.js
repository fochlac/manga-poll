// Entry point for all specs: const { test, expect } = require('../support')
const fs = require('fs')
const path = require('path')
const { test: base, expect } = require('@playwright/test')
const { createApi } = require('./api')
const { openBrowser } = require('./browser')
const data = require('./data')
const { createGateway, APP_HOST } = require('./gateway')
const paths = require('./paths')
const { createServer } = require('./server')
const { createSites } = require('./sites')

let testCount = 0
const hasFailed = ({ status, expectedStatus }) => status !== expectedStatus

const test = base.extend({
    // --- once per worker ---
    gateway: [async ({}, use) => use(await createGateway()), { scope: 'worker' }], // eslint-disable-line no-empty-pattern

    serverProcess: [async ({ gateway }, use, { workerIndex }) => {
        const server = createServer({ folder: path.join(paths.workers, String(workerIndex)), gateway })
        await use(server)
        await server.kill()
    }, { scope: 'worker' }],

    // --- once per test ---
    // the rate limit is counted per ip, so each test has its own
    clientIp: async ({}, use, { workerIndex }) => use(`e2e-${workerIndex}-${++testCount}`), // eslint-disable-line no-empty-pattern

    sites: [async ({ gateway, clientIp }, use) => {
        const sites = createSites()
        gateway.reset({ sites, clientIp: `${clientIp}-browser` })
        await use(sites)
        expect(gateway.blocked, 'requests to unknown hosts').toEqual([])
    }, { auto: true }],

    server: [async ({ serverProcess, sites }, use, testInfo) => { // eslint-disable-line no-unused-vars
        await serverProcess.reset()
        await use(serverProcess)
        const { log } = serverProcess
        await serverProcess.kill()
        if (hasFailed(testInfo)) {
            fs.writeFileSync(testInfo.outputPath('server.log'), log)
        }
        expect(log.match(/^\[e2e-blocked\].*/gm) || [], 'blocked connections of the server').toEqual([])
    }, { auto: true }],

    api: async ({ server, clientIp }, use) => use(createApi({ server, clientIp })),

    openBrowser: async ({ server, gateway }, use, testInfo) => { // eslint-disable-line no-unused-vars
        const browsers = []
        await use(async (options) => {
            const browser = await openBrowser({ gateway, ...options })
            browsers.push(browser)
            return browser
        })
        if (hasFailed(testInfo)) {
            const pages = browsers.flatMap(({ context }) => context.pages())
            await Promise.all(pages.map((page, index) => page.screenshot({ path: testInfo.outputPath(`page-${index}.png`), timeout: 3000 }).catch(() => null)))
        }
        await Promise.all(browsers.map(({ context }) => context.close()))
        browsers.forEach(({ profile }) => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
        expect(browsers.flatMap(({ errors }) => errors), 'uncaught errors in the browser').toEqual([])
    },

    // one browser with the extension, use openBrowser() for more
    browser1: async ({ openBrowser }, use) => use(await openBrowser())
})

module.exports = { ...data, APP_HOST, test, expect }
