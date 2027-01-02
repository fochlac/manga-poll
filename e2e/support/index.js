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
const { createTraffic } = require('./traffic')
const { waitFor } = require('./wait')

let testCount = 0

// stored in e2e/.tmp/results
async function attach (testInfo, name, content) {
    const file = testInfo.outputPath(name)
    fs.writeFileSync(file, content)
    await testInfo.attach(name, { path: file })
}

const test = base.extend({
    // --- once per worker ---
    workerFolder: [async ({}, use, { workerIndex }) => { // eslint-disable-line no-empty-pattern
        const folder = path.join(paths.workers, String(workerIndex))
        fs.mkdirSync(folder, { recursive: true })
        await use(folder)
    }, { scope: 'worker' }],

    gateway: [async ({ workerFolder }, use) => {
        const gateway = await createGateway(workerFolder)
        await use(gateway)
        await gateway.close()
    }, { scope: 'worker' }],

    serverProcess: [async ({ workerFolder, gateway }, use) => {
        const server = createServer({ folder: workerFolder, gateway })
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
        if (testInfo.status !== testInfo.expectedStatus) {
            await attach(testInfo, 'server.log', log)
        }
        expect(log.match(/^\[e2e-blocked\].*/gm) || [], 'blocked connections of the server').toEqual([])
    }, { auto: true }],

    // records and changes the requests of the browsers, see traffic.js
    traffic: async ({ gateway }, use) => {
        const traffic = await createTraffic(gateway)
        await use(traffic)
        await traffic.close()
    },

    api: async ({ server, clientIp }, use) => use(createApi({ server, clientIp })),

    openBrowser: async ({ server, gateway, workerFolder }, use, testInfo) => { // eslint-disable-line no-unused-vars
        const browsers = []
        await use(async (options = {}) => {
            const browser = await openBrowser({ gateway, folder: workerFolder, name: `browser ${browsers.length + 1}`, ...options })
            browsers.push(browser)
            return browser
        })
        if (testInfo.status !== testInfo.expectedStatus) {
            for (const { name, context, isOpen } of browsers) {
                for (const page of isOpen ? context.pages().filter((page) => page.url() !== 'about:blank') : []) {
                    const body = await page.screenshot({ timeout: 3000 }).catch(() => null)
                    if (body) await attach(testInfo, `${name} page ${context.pages().indexOf(page)}.png`, body)
                }
            }
        }
        await Promise.all(browsers.map((browser) => browser.close()))
        new Set(browsers.map(({ profile }) => profile)).forEach((profile) => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
        expect(browsers.flatMap(({ errors }) => errors), 'uncaught errors in the browser').toEqual([])
    },

    // one browser with the extension, use openBrowser() for more
    browser1: async ({ openBrowser }, use) => use(await openBrowser())
})

module.exports = { ...data, APP_HOST, test, expect, waitFor }
