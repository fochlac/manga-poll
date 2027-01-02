const CopyPlugin = require('copy-webpack-plugin')
const path = require('path')

const config = {
    name: 'firefox',
    mode: 'development',
    devtool: 'inline-source-map',
    resolve: {
        alias: {
            react: 'preact/compat',
            'react-dom/test-utils': 'preact/test-utils',
            'react-dom': 'preact/compat', // Must be below test-utils
            'react/jsx-runtime': 'preact/jsx-runtime'
        },
        extensions: ['.js', '.jsx', '.ts', '...']
    },
    entry: {
        'test-bookmark': './src/extension/test-bookmark.js',
        'content-script': './src/extension/content-script.js',
        popup: './src/extension/popup.js',
        sw: './src/extension/service-worker/sw.js'
    },
    output: {
        path: path.resolve(__dirname, 'dist', 'extension_firefox'),
        filename: '[name].js',
        chunkFilename: '[name].js',
        publicPath: '/'
    },
    module: {
        rules: [
            {
                test: /\.jsx?$/,
                use: 'babel-loader',
                exclude: /node_modules/
            }
        ]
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
                    context: './static/extension_firefox/',
                    from: '**/*',
                    to: '.'
                }
            ]
        })
    ]
}

module.exports = config
