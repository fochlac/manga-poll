// Replaces the package "esm" with the normal require, see server-hook.js.
module.exports = (parent) => parent.require.bind(parent)
