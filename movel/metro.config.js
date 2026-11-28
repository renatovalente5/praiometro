// A app usa o modelo e a lista de praias do SITE (../assets/js/modelo.js, ../data/praias.json),
// sem cópias: o Metro tem de ver essas duas pastas.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../assets/js'), path.resolve(__dirname, '../data')];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
module.exports = config;
