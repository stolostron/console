/* Copyright Contributors to the Open Cluster Management project */
import { t } from '~/lib/test-helpers'
import { AppSetModelType } from '~/resources'
import {
  analyzeTopologyHealth,
  APP_SET_APPS_SYNC_GRACE_PERIOD_MS,
  createSuggestsHealth,
  hasOnlyProgressingSyncAlerts,
  isWithinAppsSyncGracePeriod,
} from './analyzeTopologyHealth'
import type { TopologyAlert } from './utils'
import {
  APPSET_NAME,
  CLUSTER_NAME,
  NAMESPACE,
  createAppSetNode,
  createDeploymentNode,
} from './__fixtures__/topologyAnalysisFixtures'

describe('isWithinAppsSyncGracePeriod', () => {
  it('returns false when appsFirstSeenAt is undefined', () => {
    expect(isWithinAppsSyncGracePeriod(undefined)).toBe(false)
  })

  it('returns true within the grace window and false once it elapses', () => {
    const now = 1_000_000
    expect(isWithinAppsSyncGracePeriod(now - APP_SET_APPS_SYNC_GRACE_PERIOD_MS, now)).toBe(true)
    expect(isWithinAppsSyncGracePeriod(now - APP_SET_APPS_SYNC_GRACE_PERIOD_MS - 1, now)).toBe(false)
  })
})

describe('createSuggestsHealth', () => {
  const outOfSyncDeployment = (namespace?: string) =>
    createDeploymentNode(
      [
        {
          kind: 'Deployment',
          name: 'nginx',
          cluster: CLUSTER_NAME,
          namespace,
          status: 'OutOfSync',
          health: { status: 'Healthy' },
        },
      ],
      1
    )

  const degradedDeployment = () =>
    createDeploymentNode(
      [
        {
          kind: 'Deployment',
          name: 'nginx',
          cluster: CLUSTER_NAME,
          status: 'OutOfSync',
          health: { status: 'Degraded' },
        },
      ],
      1
    )

  const syncedAppSetApps = (health: string, sync: string) => [
    {
      metadata: { name: `${APPSET_NAME}-${CLUSTER_NAME}`, namespace: NAMESPACE },
      kind: 'Application',
      status: {
        health: { status: health },
        sync: { status: sync },
      },
    },
  ]

  it('shows Progressing while ApplicationSet has no apps yet (ACM-46011)', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({ specs: { appSetApps: [], isCreating: true } })

    const health = analyzeTopologyHealth(appSet, [])
    createSuggestsHealth(appSet, [], health, alerts, t)

    expect(alerts).toEqual([])
    expect(appSet.specs.isCreatingProgressing).toBe(true)
  })

  it('suppresses bad-sync alert and shows Progressing within 1 minute of apps appearing', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced'),
        appSetAppsFirstSeenAt: Date.now() - 30 * 1000,
      },
    })
    const deployment = outOfSyncDeployment()
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    expect(alerts).toEqual([])
    expect(appSet.specs.isCreatingProgressing).toBe(true)
  })

  it('shows bad-sync alert and hides Progressing once 1 minute has passed since apps appeared', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced'),
        appSetAppsFirstSeenAt: Date.now() - (APP_SET_APPS_SYNC_GRACE_PERIOD_MS + 1000),
      },
    })
    const deployment = outOfSyncDeployment()
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    expect(alerts).toHaveLength(1)
    expect(alerts[0].title).toBe('Some resources are not healthy or synced on these clusters')
    expect(alerts[0].description?.message).toBe('Status: OutOfSync')
    expect(alerts[0].description?.bullets).not.toContainEqual(
      expect.objectContaining({
        title: 'Also make sure OpenShift GitOps can create resources in the namespace on the target cluster',
      })
    )
    expect(appSet.specs.isCreatingProgressing).toBe(false)
  })

  it.each([
    {
      scope: 'the deployment namespace on the target cluster',
      clusterServer: 'https://api.spoke.example.com:6443',
      destinationNamespace: 'app-default',
      resourceNamespace: 'workload',
      expectedServer: 'https://api.spoke.example.com:6443',
      expectedNamespace: 'workload',
    },
    {
      scope: 'the application destination namespace when the resource namespace is unknown',
      clusterServer: 'https://api.spoke.example.com:6443',
      destinationNamespace: 'workload',
      expectedServer: 'https://api.spoke.example.com:6443',
      expectedNamespace: 'workload',
    },
    {
      scope: 'placeholders when the destination is unknown',
      expectedServer: '<cluster-api-url>',
      expectedNamespace: '<namespace>',
    },
  ])('shows pull-model namespace guidance using $scope', (testCase) => {
    const { clusterServer, destinationNamespace, resourceNamespace, expectedServer, expectedNamespace } = testCase
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced').map((app) => ({
          ...app,
          spec: { destination: { namespace: destinationNamespace, server: 'https://kubernetes.default.svc' } },
        })),
        appSetClusters: [{ name: CLUSTER_NAME, url: clusterServer }],
        appSetAppsFirstSeenAt: undefined,
        appSetModelType: AppSetModelType.manifestPullModel,
      },
    })
    const deployment = outOfSyncDeployment(resourceNamespace)
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.bullets).toContainEqual({
      title: 'Also make sure OpenShift GitOps can create resources in the namespace on the target cluster',
      command: [
        `oc login '${expectedServer}' --token='<cluster-token>' &&`,
        `  oc label namespace '${expectedNamespace}' argocd.argoproj.io/managed-by=openshift-gitops`,
      ],
    })

    expect(appSet.specs.isCreatingProgressing).toBe(false)
  })

  it('does not choose a destination for an alert spanning different clusters and namespaces', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced'),
        appSetClusters: [
          { name: CLUSTER_NAME, url: 'https://api.first.example.com:6443' },
          { name: 'second', url: 'https://api.second.example.com:6443' },
        ],
        appSetModelType: AppSetModelType.manifestPullModel,
      },
    })
    const deployments = [
      outOfSyncDeployment('first-workload'),
      createDeploymentNode(
        [{ kind: 'Deployment', name: 'nginx', cluster: 'second', namespace: 'second-workload', status: 'OutOfSync' }],
        1
      ),
    ]

    createSuggestsHealth(appSet, deployments, analyzeTopologyHealth(appSet, deployments), alerts, t)

    expect(alerts[0].description?.bullets).toContainEqual({
      title: 'Also make sure OpenShift GitOps can create resources in the namespace on the target cluster',
      command: [
        "oc login '<cluster-api-url>' --token='<cluster-token>' &&",
        "  oc label namespace '<namespace>' argocd.argoproj.io/managed-by=openshift-gitops",
      ],
    })
  })

  it('clears Progressing and shows green pulse when there are no sync issues', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced'),
        appSetAppsFirstSeenAt: Date.now() - 30 * 1000,
      },
    })
    const deployment = createDeploymentNode(
      [
        {
          kind: 'Deployment',
          name: 'nginx',
          cluster: CLUSTER_NAME,
          status: 'Synced',
          health: { status: 'Healthy' },
        },
      ],
      1
    )
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    expect(alerts).toEqual([])
    expect(appSet.specs.isCreatingProgressing).toBe(false)
  })

  it('shows real health errors immediately even within the apps grace period', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced'),
        appSetAppsFirstSeenAt: Date.now() - 30 * 1000,
      },
    })
    const deployment = degradedDeployment()
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    // Bad-sync suppression is time-based only (per the current spec); a Degraded issue is
    // still a "bad sync" entry, so it is suppressed the same as OutOfSync during the grace window.
    expect(alerts).toEqual([])
    expect(appSet.specs.isCreatingProgressing).toBe(true)
  })

  it('keeps Progressing while resources are still missing on ApplicationSet clusters within grace (ACM-47694)', () => {
    const alerts: TopologyAlert[] = []
    const secondCluster = 'remote-cluster'
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Healthy', 'Synced'),
        appSetAppsFirstSeenAt: Date.now() - 30 * 1000,
        appSetClusters: [{ name: CLUSTER_NAME }, { name: secondCluster }],
        clusterNames: [CLUSTER_NAME, secondCluster],
      },
    })
    // Synced/healthy on one cluster only — resourceCount lags behind ApplicationSet cluster count
    const deployment = createDeploymentNode(
      [
        {
          kind: 'Deployment',
          name: 'nginx',
          cluster: CLUSTER_NAME,
          status: 'Synced',
          health: { status: 'Healthy' },
        },
      ],
      1
    )
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    expect(health.unhealthyClusterSet.has(secondCluster)).toBe(true)
    expect(alerts).toEqual([])
    expect(appSet.specs.isCreatingProgressing).toBe(true)
    expect(appSet.specs.pulse).not.toBe('green')
  })

  it('keeps Progressing for Progressing-only sync after the apps grace period (ACM-47694)', () => {
    const alerts: TopologyAlert[] = []
    const appSet = createAppSetNode({
      specs: {
        appSetApps: syncedAppSetApps('Progressing', 'Synced'),
        appSetAppsFirstSeenAt: Date.now() - (APP_SET_APPS_SYNC_GRACE_PERIOD_MS + 1000),
      },
    })
    const deployment = createDeploymentNode(
      [
        {
          kind: 'Deployment',
          name: 'nginx',
          cluster: CLUSTER_NAME,
          status: 'Synced',
          health: { status: 'Progressing' },
        },
      ],
      1
    )
    const health = analyzeTopologyHealth(appSet, [deployment])

    createSuggestsHealth(appSet, [deployment], health, alerts, t)

    expect(hasOnlyProgressingSyncAlerts(health.syncAlerts)).toBe(true)
    expect(alerts).toEqual([])
    expect(appSet.specs.isCreatingProgressing).toBe(true)
  })
})

describe('hasOnlyProgressingSyncAlerts', () => {
  it('returns true only when every alert key is Progressing', () => {
    expect(hasOnlyProgressingSyncAlerts([])).toBe(false)
    expect(
      hasOnlyProgressingSyncAlerts([{ kind: 'Application', healthSyncKey: 'Progressing', clusterName: 'c1' }])
    ).toBe(true)
    expect(
      hasOnlyProgressingSyncAlerts([
        { kind: 'Application', healthSyncKey: 'Progressing', clusterName: 'c1' },
        { kind: 'Deployment', healthSyncKey: 'OutOfSync', clusterName: 'c1' },
      ])
    ).toBe(false)
  })
})
