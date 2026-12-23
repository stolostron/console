/* Copyright Contributors to the Open Cluster Management project */

import { IResource, ProviderConnection } from '../../../../../resources'
import { stampClusterSecretLabels, USER_DEFINED_PULL_SECRET_ANNOTATION } from './stampClusterSecretLabels'

const connection = {
  metadata: { namespace: 'clusters', name: 'kubevirt-cred' },
} as ProviderConnection

const secret = (name: string, annotations?: Record<string, string>): IResource => ({
  apiVersion: 'v1',
  kind: 'Secret',
  metadata: { name, namespace: 'demo', ...(annotations ? { annotations } : {}) },
})

describe('stampClusterSecretLabels', () => {
  it('labels a copied secret with the selected credential', () => {
    const resource = secret('pull-secret')
    stampClusterSecretLabels(resource, connection)
    expect(resource.metadata?.labels).toEqual({
      'cluster.open-cluster-management.io/backup': 'cluster',
      'cluster.open-cluster-management.io/copiedFromNamespace': 'clusters',
      'cluster.open-cluster-management.io/copiedFromSecretName': 'kubevirt-cred',
    })
  })

  it('does not attribute a user-entered pull secret to the infrastructure credential', () => {
    const resource = secret('cluster-pull', {
      [USER_DEFINED_PULL_SECRET_ANNOTATION]: 'true',
      note: 'keep',
    })
    stampClusterSecretLabels(resource, connection)
    expect(resource.metadata?.labels).toEqual({
      'cluster.open-cluster-management.io/backup': 'cluster',
    })
    expect(resource.metadata?.annotations).toEqual({
      [USER_DEFINED_PULL_SECRET_ANNOTATION]: 'true',
      note: 'keep',
    })
  })

  it('keeps the user-defined annotation so a clone can still classify the secret', () => {
    const resource = secret('cluster-pull', { [USER_DEFINED_PULL_SECRET_ANNOTATION]: 'true' })
    stampClusterSecretLabels(resource, connection)
    expect(resource.metadata?.annotations).toEqual({ [USER_DEFINED_PULL_SECRET_ANNOTATION]: 'true' })
    expect(resource.metadata?.labels?.['cluster.open-cluster-management.io/copiedFromSecretName']).toBeUndefined()
  })

  it('leaves install-config and toweraccess secrets without copiedFrom labels', () => {
    const installConfig = secret('demo-install-config')
    const tower = secret('toweraccess-ans')
    stampClusterSecretLabels(installConfig, connection)
    stampClusterSecretLabels(tower, connection)
    expect(installConfig.metadata?.labels).toEqual({ 'cluster.open-cluster-management.io/backup': 'cluster' })
    expect(tower.metadata?.labels).toEqual({ 'cluster.open-cluster-management.io/backup': 'cluster' })
  })

  it('keeps the user-defined annotation when the name matches an exclusion', () => {
    const resource = secret('demo-install-config', { [USER_DEFINED_PULL_SECRET_ANNOTATION]: 'true' })
    stampClusterSecretLabels(resource, connection)
    expect(resource.metadata?.annotations).toEqual({ [USER_DEFINED_PULL_SECRET_ANNOTATION]: 'true' })
    expect(resource.metadata?.labels).toEqual({
      'cluster.open-cluster-management.io/backup': 'cluster',
    })
  })

  it('ignores resources that are not secrets', () => {
    const resource: IResource = { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'demo' } }
    stampClusterSecretLabels(resource, connection)
    expect(resource.metadata?.labels).toBeUndefined()
  })
})
