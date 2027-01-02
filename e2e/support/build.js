// Creates the production build of the extension, the web app and the server in e2e/.tmp/build.
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const paths = require('./paths')

function buildClients () {
    const webpack = require('webpack')
    // the config that is used for releases
    const rawConfig = require('../../webpack.config.package')
    const defaultDist = path.resolve(paths.root, 'dist')
    const withOutputPath = (cfg) => {
        const rel = cfg.output?.path ? path.relative(defaultDist, cfg.output.path) : ''
        return {
            ...cfg,
            context: paths.root,
            output: { ...cfg.output, path: rel ? path.resolve(paths.clients, rel) : paths.clients }
        }
    }
    const config = Array.isArray(rawConfig) ? rawConfig.map(withOutputPath) : withOutputPath(rawConfig)

    return new Promise((resolve, reject) => {
        webpack(config, (error, stats) => {
            if (error || stats.hasErrors()) {
                return reject(error || new Error(stats.toString({ all: false, errors: true })))
            }
            resolve()
        })
    })
}

// Same output as "tsc -p server/tsconfig.json". Type errors are only reported, tsc creates the files nevertheless.
function buildServer () {
    const ts = require(require.resolve('typescript', { paths: [paths.serverSource, paths.root] }))
    const { config } = ts.readConfigFile(path.join(paths.serverSource, 'tsconfig.json'), ts.sys.readFile)
    const { fileNames, options } = ts.parseJsonConfigFileContent(config, ts.sys, paths.serverSource)
    const program = ts.createProgram(fileNames, { ...options, outDir: path.join(paths.server, 'dist') })
    const { emitSkipped, diagnostics } = program.emit()
    const errors = ts.getPreEmitDiagnostics(program).concat(diagnostics).filter(({ category }) => category === ts.DiagnosticCategory.Error)
    if (emitSkipped) {
        throw new Error(ts.formatDiagnostics(errors, { getCanonicalFileName: (f) => f, getCurrentDirectory: () => paths.root, getNewLine: () => '\n' }))
    }
    if (errors.length) {
        console.log(`[e2e] The server has ${errors.length} type errors, run tsc in ./server to see them.`)
    }
}

function createServerFiles () {
    fs.copyFileSync(path.join(paths.serverSource, 'package.json'), path.join(paths.server, 'package.json'))
    // the server needs credentials to start, the key is random and has no access to anything
    const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' }
    })
    fs.writeFileSync(path.join(paths.server, 'firebase-credentials.json'), JSON.stringify({
        type: 'service_account',
        project_id: 'e2e-fake',
        private_key: privateKey,
        client_email: 'e2e@e2e-fake.iam.gserviceaccount.com'
    }))
}

async function build () {
    const start = Date.now()
    if (!fs.existsSync(path.join(paths.serverModules, 'express'))) {
        throw new Error('The dependencies of the server are missing, run "npm ci" in ./server.')
    }
    fs.rmSync(paths.build, { recursive: true, force: true })
    fs.mkdirSync(path.join(paths.server, 'dist'), { recursive: true })
    await buildClients()
    buildServer()
    createServerFiles()
    fs.writeFileSync(paths.buildStamp, JSON.stringify({ created: new Date().toISOString() }))
    console.log(`[e2e] Created the test build in ${((Date.now() - start) / 1000).toFixed(1)}s.`)
}

module.exports = { build }

if (require.main === module) {
    build().catch((error) => {
        console.error(error)
        process.exit(1)
    })
}
