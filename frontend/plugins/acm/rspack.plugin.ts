/* Copyright Contributors to the Open Cluster Management project */
import { ConsoleRemotePlugin } from '@openshift-console/dynamic-plugin-sdk-webpack'
const rspackConfig = require('../rspack.plugin.base')
import { extensions } from './console-extensions'
import { pluginMetadata } from './console-plugin-metadata'

/**
 * @fileoverview ACM Plugin Rspack Configuration
 * Builds the ACM plugin as a dynamic module for OpenShift Console.
 * Configures output path, bundle naming, and registers the ConsoleRemotePlugin.
 * Packages ACM-specific extensions and metadata for runtime integration.
 */
module.exports = function (env: any, argv: { hot?: boolean; mode?: string }) {
  const config = rspackConfig(env, argv)

  config.plugins.push(
    new ConsoleRemotePlugin({
      pluginMetadata,
      extensions,
      validateSharedModules: false,
      validateExtensionIntegrity: false,
      // The plugin builds run from this directory, where `node_modules` is only a stub
      // (rspack cache + an SDK symlink), so the SDK's default probe of
      // `path.resolve(process.cwd(), 'node_modules')` cannot find the @patternfly/*
      // packages and logs "Cannot resolve base path for package ..." on every build.
      // PatternFly is bundled into the plugin (see the aliases in rspack.plugin.base.ts)
      // rather than consumed as shared dynamic modules from the host console, so disable
      // the dynamic-module resolution explicitly. An empty `packageSpecs` yields the same
      // empty dynamic-module maps as the failed probe, just without the warnings.
      sharedDynamicModuleSettings: {
        packageSpecs: {},
      },
    })
  )

  return config
}
