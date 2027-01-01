const fs = require('fs')
const paths = require('./paths')

module.exports = () => {
    if (!fs.existsSync(paths.buildStamp)) {
        throw new Error('The test build is missing, use "npm run test:e2e" without --no-build.')
    }
    // databases and profiles of an interrupted run
    fs.rmSync(paths.workers, { recursive: true, force: true })
    fs.rmSync(paths.results, { recursive: true, force: true })
}
