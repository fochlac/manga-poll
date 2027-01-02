// The release build, but in e2e/.tmp and without the extension for Firefox
const path = require('path')
const configs = require('../webpack.config')
const paths = require('./support/paths')

module.exports = configs
    .filter(({ name }) => name !== 'extension_firefox')
    .map((config) => ({ ...config, output: { ...config.output, path: path.join(paths.clients, config.name) } }))
