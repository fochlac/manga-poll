const { transpileModule } = require('typescript')
const { compilerOptions } = require('./tsconfig.json')

module.exports = {
    process: (source, fileName) => transpileModule(source, { compilerOptions: { ...compilerOptions, module: 'commonjs' }, fileName }).outputText
}
