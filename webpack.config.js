const fs = require('fs')
const path = require('path')
const webpack = require('webpack')
const CopyPlugin = require('copy-webpack-plugin')
const firefoxConfig = require('./webpack.config.ff')

const baseAlias = {
    react: 'preact/compat',
    'react-dom/test-utils': 'preact/test-utils',
    'react-dom': 'preact/compat', // Must be below test-utils
    'react/jsx-runtime': 'preact/jsx-runtime'
}

const jsRule = {
    test: /\.jsx?$/,
    use: 'babel-loader',
    exclude: /node_modules/
}

class WebAssetsPlugin {
    apply (compiler) {
        compiler.hooks.thisCompilation.tap('WebAssetsPlugin', (compilation) => {
            compilation.hooks.processAssets.tap(
                {
                    name: 'WebAssetsPlugin',
                    stage: webpack.Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE
                },
                (assets) => {
                    const indexEntry = compilation.entrypoints.get('index')
                    const indexFile = indexEntry?.getFiles().find((f) => f.endsWith('.js')) || 'index.js'

                    const templatePath = path.resolve(compiler.context, 'static/web/index.html')
                    const template = fs.readFileSync(templatePath, 'utf8')
                    const html = template
                        .replace(/href="\/?index\.css"/, 'href="/index.css"')
                        .replace(/src="\/?index\.js"/, `src="/${indexFile}"`)
                    if (assets['index.html']) {
                        compilation.updateAsset('index.html', () => new webpack.sources.RawSource(html))
                    }
                    else {
                        compilation.emitAsset('index.html', new webpack.sources.RawSource(html))
                    }

                    const jsAssets = Object.keys(assets)
                        .filter((name) => name.endsWith('.js') && name !== 'sw.js' && name !== 'stats.js')
                        .sort()
                        .map((name) => `/${name}`)
                    const precacheUrls = [
                        '/',
                        '/index.css',
                        ...jsAssets,
                        '/icons/manga-32-half.png',
                        '/fonts/Montserrat-Regular.woff2',
                        '/fonts/Montserrat-Medium.woff2',
                        '/fonts/Montserrat-SemiBold.woff2',
                        '/fonts/Montserrat-Italic.woff2'
                    ]

                    if (assets['sw.js']) {
                        compilation.updateAsset('sw.js', (old) => {
                            const updated = old.source().toString().replace(/__PRECACHE_URLS__/g, JSON.stringify(precacheUrls))
                            return new webpack.sources.RawSource(updated)
                        })
                    }
                }
            )
        })
    }
}

const webConfig = {
    name: 'web',
    mode: 'development',
    devtool: 'inline-source-map',
    resolve: {
        alias: {
            ...baseAlias,
            localforage: path.resolve(__dirname, 'src/web/utils/localforage.js')
        },
        extensions: ['.js', '.jsx', '.ts', '...']
    },
    entry: {
        index: {
            import: './src/web/index.js',
            filename: 'index.[contenthash:8].js'
        },
        sw: {
            import: './src/web/sw/sw.js',
            filename: 'sw.js'
        },
        stats: {
            import: './src/web/stats/stats.js',
            filename: 'stats.js'
        }
    },
    output: {
        path: path.resolve(__dirname, 'dist', 'web'),
        chunkFilename: '[name].[contenthash:8].js',
        publicPath: '/'
    },
    module: {
        rules: [jsRule]
    },
    plugins: [
        new CopyPlugin({
            patterns: [
                {
                    from: './static/web/*',
                    to: '[name][ext]',
                    globOptions: {
                        ignore: ['**/index.html']
                    }
                },
                {
                    from: './static/web/fonts/*',
                    to: 'fonts/[name][ext]'
                },
                {
                    from: './static/web/icons/*',
                    to: 'icons/[name][ext]'
                }
            ]
        }),
        new webpack.DefinePlugin({
            __SWVERSION__: JSON.stringify(`version_${Date.now()}`)
        }),
        new WebAssetsPlugin()
    ]
}

const chromeConfig = {
    name: 'chrome',
    mode: 'development',
    devtool: 'inline-source-map',
    resolve: {
        alias: baseAlias,
        extensions: ['.js', '.jsx', '.ts', '...']
    },
    entry: {
        'test-bookmark': './src/extension/test-bookmark.js',
        'content-script': './src/extension/content-script.js',
        popup: './src/extension/popup.js',
        sw: './src/extension/service-worker/sw.js'
    },
    output: {
        path: path.resolve(__dirname, 'dist', 'extension_chrome'),
        filename: '[name].js',
        chunkFilename: '[name].js',
        publicPath: '/'
    },
    module: {
        rules: [jsRule]
    },
    plugins: [
        new CopyPlugin({
            patterns: [
                {
                    context: './static/extension/',
                    from: '**/*',
                    to: '.'
                },
                {
                    context: './static/extension_chrome/',
                    from: '**/*',
                    to: '.'
                }
            ]
        })
    ]
}

module.exports = [webConfig, chromeConfig, firefoxConfig]
