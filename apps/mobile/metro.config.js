const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

/**
 * Metro, taught about the monorepo.
 *
 * Three things have to be said explicitly, and leaving any of them out
 * produces a confusing failure rather than a clear one:
 *
 *  1. **`watchFolders`** — the shared packages live outside `apps/mobile`, so
 *     Metro has to be told to watch them. Without this, editing
 *     `packages/core` does nothing until you restart the bundler.
 *
 *  2. **`nodeModulesPaths`** — dependencies are hoisted to the workspace root
 *     by npm. Metro only looks in the app's own `node_modules` by default and
 *     would report every dependency as missing.
 *
 *  3. **`disableHierarchicalLookup`** — this is the one that actually matters.
 *     With it off, Metro walks *up* the tree resolving modules, and can find
 *     two copies of React: one hoisted, one nested. Two Reacts in one bundle
 *     produces "Invalid hook call" at runtime with no useful stack trace, and
 *     it is the single most common way a React Native monorepo breaks.
 */
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

config.resolver.disableHierarchicalLookup = true;

/**
 * The shared packages ship TypeScript source, not a build artifact.
 *
 * Metro transpiles them like any other source file, so there is no build step
 * to run and no stale `dist` to forget about. It does mean `.ts` has to be a
 * recognised source extension for files outside the app, which it already is —
 * this line is here so the reason is written down rather than discovered.
 */
config.resolver.sourceExts = [...config.resolver.sourceExts, 'cjs', 'mjs'];

module.exports = config;
