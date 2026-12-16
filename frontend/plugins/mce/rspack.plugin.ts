/* Copyright Contributors to the Open Cluster Management project */
import { ConsoleRemotePlugin } from '@openshift-console/dynamic-plugin-sdk-webpack'
const rspackConfig = require('../rspack.plugin.base')
import { extensions } from './console-extensions'
import { pluginMetadata } from './console-plugin-metadata'

/**
 * @fileoverview MCE Plugin Rspack Configuration
 * Builds the Multicluster Engine plugin for dynamic loading in OpenShift Console.
 * Defines build output settings and integrates MCE-specific plugin metadata and extensions.
 * Creates standalone bundle that can be loaded by the OpenShift Console at runtime.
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
      // The OpenShift console shares only PatternFly CSS — plugins are required to
      // bundle their own PatternFly JavaScript (see the aliases in rspack.plugin.base.ts),
      // so consuming shared dynamic modules from the host console is not applicable.
      // Disable the dynamic-module resolution explicitly: an empty `packageSpecs`
      // yields the same empty dynamic-module maps as the failed probe, just without
      // the warnings.
      sharedDynamicModuleSettings: {
        packageSpecs: {},
      },
    })
  )

  return config
}
