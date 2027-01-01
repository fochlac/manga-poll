const { defineConfig } = require('@playwright/test')
const paths = require('./support/paths')

module.exports = defineConfig({
    testDir: './specs',
    outputDir: paths.results,
    globalSetup: require.resolve('./support/global-setup'),
    // every worker needs about 1 GB of memory for the server, its scraper and up to two browsers
    workers: Number(process.env.E2E_WORKERS) || 3,
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    retries: 0,
    timeout: 40 * 1000,
    expect: { timeout: 10 * 1000 },
    reporter: [['list']]
})
