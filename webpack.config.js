// Production build. "npm run watch" changes the mode and adds source maps.
const path = require('path')
const webpack = require('webpack')
const CopyPlugin = require('copy-webpack-plugin')

const createConfig = (name, entry, staticFolders) => ({
    name,
    entry,
    mode: 'production',
    resolve: {
        alias: {
            react: 'preact/compat',
            'react-dom': 'preact/compat'
        },
        extensions: ['.js', '.jsx']
    },
    output: {
        path: path.resolve(__dirname, 'dist', name),
        publicPath: '/',
        clean: true
    },
    module: {
        rules: [{ test: /\.jsx?$/, use: 'babel-loader', exclude: /node_modules/ }]
    },
    plugins: [
        new CopyPlugin({ patterns: staticFolders.map((folder) => `./static/${folder}`) }),
        // only used by the service worker of the web app
        new webpack.DefinePlugin({ __SWVERSION__: JSON.stringify(`version_${Date.now()}`) })
    ]
})

const createExtensionConfig = (name) => createConfig(name, {
    'test-bookmark': './src/extension/test-bookmark.js',
    'content-script': './src/extension/content-script.js',
    popup: './src/extension/popup.js',
    sw: './src/extension/service-worker/sw.js'
}, ['extension', name])

module.exports = [
    createConfig('web', {
        index: './src/web/index.js',
        sw: './src/web/sw/sw.js',
        stats: './src/web/stats/stats.js'
    }, ['web']),
    createExtensionConfig('extension_chrome'),
    createExtensionConfig('extension_firefox')
]
