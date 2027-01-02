const { defineConfig } = require('@playwright/test')
const paths = require('./support/paths')

// inherited by the tested server, the gateway has the same certificate for all hosts
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

module.exports = defineConfig({
    testDir: './specs',
    outputDir: paths.results,
    // every worker needs about 1 GB of memory for the server, its scraper and up to two browsers
    workers: Number(process.env.E2E_WORKERS) || 3,
    fullyParallel: true,
    timeout: 40 * 1000,
    expect: { timeout: 10 * 1000 },
    reporter: 'list'
})
