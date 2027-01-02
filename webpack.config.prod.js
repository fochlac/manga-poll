process.env.NODE_ENV = 'production'

const baseconfig = require('./webpack.config')
const toProd = (cfg) => ({
    ...cfg,
    mode: 'production',
    devtool: false
})

module.exports = Array.isArray(baseconfig) ? baseconfig.map(toProd) : toProd(baseconfig)
