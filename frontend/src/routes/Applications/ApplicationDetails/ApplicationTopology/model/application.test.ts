// Copyright Contributors to the Open Cluster Management project

import { ApplicationSetApiVersion, ApplicationSetKind } from '../../../../../resources'
import { nockAggegateRequest, nockGet, nockIgnoreApiPaths } from '../../../../../lib/nock-util'
import { waitForNocks } from '../../../../../lib/test-util'
import { getApplication } from './application'

describe('getApplication', () => {
  const backendUrl = process.env.JEST_DEFAULT_HOST as string
  const clusters = [
    {
      name: 'local-cluster',
      namespace: 'local-cluster',
      kubeApiServer: 'https://kubernetes.default.svc',
      status: 'ready',
    },
  ]

  it('returns an Argo application model', async () => {
    nockIgnoreApiPaths()
    const argoApp = {
      apiVersion: 'argoproj.io/v1alpha1',
      kind: 'Application',
      metadata: { name: 'argo-app', namespace: 'openshift-gitops' },
      status: { cluster: 'local-cluster' },
    }
    const nocks = [nockGet(argoApp)]

    const model = await getApplication(
      'openshift-gitops',
      'argo-app',
      backendUrl,
      undefined,
      'application.argoproj.io',
      clusters
    )

    await waitForNocks(nocks)
    expect(model).toMatchObject({
      name: 'argo-app',
      namespace: 'openshift-gitops',
      app: argoApp,
      metadata: argoApp.metadata,
      isArgoApp: true,
      isAppSet: false,
      clusterList: ['local-cluster'],
    })
  })

  it('returns an ApplicationSet model from aggregate data', async () => {
    nockIgnoreApiPaths()
    const appSetRequest = {
      apiVersion: ApplicationSetApiVersion,
      kind: ApplicationSetKind,
      metadata: { name: 'appset', namespace: 'openshift-gitops' },
    }
    const appSetData = {
      appset: appSetRequest,
      clusterList: ['local-cluster'],
      appSetApps: [],
      appStatusByNameMap: {},
    }
    const nocks = [nockAggegateRequest('appSetData', appSetRequest, appSetData)]

    const model = await getApplication(
      'openshift-gitops',
      'appset',
      backendUrl,
      undefined,
      'applicationset.argoproj.io',
      clusters
    )

    await waitForNocks(nocks)
    expect(model).toMatchObject({
      app: appSetRequest,
      isAppSet: true,
      appSetClusters: [{ name: 'local-cluster', namespace: 'local-cluster' }],
    })
  })

  it('returns undefined for an unsupported application version', async () => {
    const model = await getApplication('default', 'legacy-app', backendUrl, undefined, 'unsupported', [])
    expect(model).toBeUndefined()
  })
})
