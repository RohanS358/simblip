import { register } from 'node:module'
register('./alias-loader.mjs', import.meta.url)

// Every test bundles with `npx esbuild`, and npx asks the registry first even for what it already has: on a slow connection each
// file waited 20-80 s. Use the local copy; the network is still there for a first install.
process.env.npm_config_prefer_offline ??= 'true'
