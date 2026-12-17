/* Copyright Contributors to the Open Cluster Management project */
import { t } from '~/lib/test-helpers'
import { AppSetModelType } from '~/resources'
import { createSuggestsApplication } from './createSuggestsApplication'
import { TopologyAlertActionType, type TopologyAlert } from './utils'
import { createAppSetNode, createFilteredError } from './__fixtures__/topologyAnalysisFixtures'

describe('createSuggestsApplication', () => {
  it('suggests repository path checks when app path does not exist', () => {
    const alerts: TopologyAlert[] = []
    createSuggestsApplication(
      createAppSetNode(),
      createFilteredError(
        'Failed to load target state: failed to generate manifest for source: app path does not exist',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.bullets?.map((bullet) => bullet.title)).toEqual([
      'Check that the repository path exists for each source',
      'Current sources',
    ])
  })

  it('rewrites namespace-not-found sync failures with concise messaging', () => {
    const alerts: TopologyAlert[] = []
    createSuggestsApplication(
      createAppSetNode(),
      createFilteredError(
        'Failed last sync attempt to [abc]: one or more synchronization tasks completed unsuccessfully, reason: namespaces "demo" not found (retried 5 times).',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.message).toBe('Sync failed: namespace demo not found')
    expect(alerts[0].actions?.map((action) => action.type)).toContain(TopologyAlertActionType.launchArgo)
  })

  it('rewrites objects-failed-to-apply namespace-not-found sync failures', () => {
    const alerts: TopologyAlert[] = []
    createSuggestsApplication(
      createAppSetNode(),
      createFilteredError(
        'Failed last sync attempt to [5e2f094b7e4e80195e91c8118813352dd4efd327]: one or more objects failed to apply, reason: namespaces "ansible" not found (retried 5 times).',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.message).toBe('Sync failed: namespace ansible not found')
    expect(alerts[0].actions?.map((action) => action.type)).toContain(TopologyAlertActionType.launchArgo)
  })

  it('suggests resolving duplicate cluster names for InvalidSpecError application errors', () => {
    const alerts: TopologyAlert[] = []
    createSuggestsApplication(
      createAppSetNode(),
      createFilteredError(
        'there are 2 clusters with the same name: [https://cluster-proxy-addon-user.multicluster-engine.svc.cluster.local:9092/weekly-managed.',
        { kind: 'Application', reason: 'InvalidSpecError' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.bullets).toHaveLength(4)
    expect(alerts[0].description?.bullets?.[1].title).toBe(
      'To list these secrets, login to your hub cluster and run this command:'
    )
  })

  it('shows namespace labeling guidance with a Sync resources action for push model', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode({ specs: { appSetModelType: AppSetModelType.manifestPushModel } })
    createSuggestsApplication(
      node,
      createFilteredError(
        'Failed last sync attempt to [abc]: one or more objects failed to apply, reason: secrets is forbidden: User "system:serviceaccount:openshift-gitops:argocd" cannot create resource "secrets" in API group "" in the namespace "demo" (retried 5 times).',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.message).toBe('Sync failed: insufficient permissions to create resources in demo')
    expect(alerts[0].description?.bullets?.[1]).toEqual({
      title: 'Log in to the target cluster and label the namespace for OpenShift GitOps, then Sync resources',
      command: [
        "oc login '<cluster-api-url>' --token='<cluster-token>' &&",
        "  oc label namespace 'demo' argocd.argoproj.io/managed-by=openshift-gitops",
      ],
    })
    expect(alerts[0].actions).toEqual([{ label: 'Sync resources', type: TopologyAlertActionType.syncResources, node }])
  })

  it('suggests labeling the denied namespace for OpenShift GitOps', () => {
    const alerts: TopologyAlert[] = []
    const error = createFilteredError(
      'one or more objects failed to apply, reason: deployments.apps is forbidden: User "system:serviceaccount:openshift-gitops:openshift-gitops-argocd-application-controller" cannot create resource "deployments" in API group "apps" in the namespace "edwardo-1",routes.route.openshift.io is forbidden: User "system:serviceaccount:openshift-gitops:openshift-gitops-argocd-application-controller" cannot create resource "routes" in API group "route.openshift.io" in the namespace "edwardo-1",services is forbidden',
      { kind: 'Application' }
    )
    const resource = { ...error.resource, spec: { destination: { server: 'https://api.spoke.example.com:6443' } } }
    createSuggestsApplication(createAppSetNode(), { ...error, resource }, alerts, t)

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.bullets?.[1]?.command).toEqual([
      "oc login 'https://api.spoke.example.com:6443' --token='<cluster-token>' &&",
      "  oc label namespace 'edwardo-1' argocd.argoproj.io/managed-by=openshift-gitops",
    ])
  })

  it('uses a namespace placeholder and the named cluster API for forbidden errors without a namespace', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode({
      specs: { appSetClusters: [{ name: 'spoke', url: 'https://api.spoke.example.com' }] },
    })
    const error = createFilteredError(
      'one or more objects failed to apply, reason: services is forbidden: User "system:serviceaccount:openshift-gitops:argocd" cannot create resource "services" in API group ""',
      { kind: 'Application' }
    )
    const resource = { ...error.resource, spec: { destination: { name: 'spoke' } } }
    createSuggestsApplication(node, { ...error, resource }, alerts, t)

    expect(alerts[0].description?.bullets?.[1]?.command).toEqual([
      "oc login 'https://api.spoke.example.com' --token='<cluster-token>' &&",
      "  oc label namespace '<namespace>' argocd.argoproj.io/managed-by=openshift-gitops",
    ])
  })

  it('adds Sync resources and View documentation actions for forbidden sync alerts on pull model', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode({ specs: { appSetModelType: AppSetModelType.manifestPullModel } })
    createSuggestsApplication(
      node,
      createFilteredError(
        'Failed last sync attempt to [abc]: one or more objects failed to apply, reason: secrets is forbidden: User "system:serviceaccount:openshift-gitops:argocd" cannot create resource "secrets" in API group "" in the namespace "demo" (retried 5 times).',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].actions).toEqual([
      { label: 'Sync resources', type: TopologyAlertActionType.syncResources, node },
      expect.objectContaining({ label: 'View documentation', type: TopologyAlertActionType.openUrl }),
    ])
  })

  it('suggests logging in to the spoke rather than the hub for a pull-model in-cluster destination', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode({
      specs: {
        appSetModelType: AppSetModelType.manifestPullModel,
        appSetClusters: [
          { name: 'local-cluster', url: 'https://api.hub.example.com' },
          { name: 'spoke', url: 'https://api.spoke.example.com' },
        ],
      },
    })
    const error = createFilteredError(
      'one or more objects failed to apply, reason: services is forbidden: User "system:serviceaccount:openshift-gitops:argocd" cannot create resource "services" in API group "" in the namespace "demo"',
      { kind: 'Application' }
    )
    const resource = {
      ...error.resource,
      metadata: { ...error.resource.metadata, name: 'demo-spoke' },
      spec: { destination: { server: 'https://kubernetes.default.svc' } },
    }
    createSuggestsApplication(node, { ...error, resource }, alerts, t)

    expect(alerts[0].description?.bullets?.[1]?.command).toEqual([
      "oc login 'https://api.spoke.example.com' --token='<cluster-token>' &&",
      "  oc label namespace 'demo' argocd.argoproj.io/managed-by=openshift-gitops",
    ])
  })

  it('rewrites manifest generation RPC unavailable errors', () => {
    const alerts: TopologyAlert[] = []
    createSuggestsApplication(
      createAppSetNode(),
      createFilteredError(
        'Failed to load target state: failed to generate manifest for source 1 of 1: rpc error: code = Unavailable desc = connection error: desc = "transport: Error while dialing: dial tcp 10.0.0.1:8080: connect: connection refused"',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.message).toBe('Failed to generate manifests: GitOps manifest service unavailable')
  })

  it('adds sync and argo actions for generic failed sync messages', () => {
    const alerts: TopologyAlert[] = []
    createSuggestsApplication(
      createAppSetNode(),
      createFilteredError(
        'Failed last sync attempt to [abc]: one or more synchronization tasks completed unsuccessfully,  (retried 5 times).',
        { kind: 'Application' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].actions?.map((action) => action.type)).toEqual([
      TopologyAlertActionType.editAppSet,
      TopologyAlertActionType.editYaml,
      TopologyAlertActionType.syncResources,
      TopologyAlertActionType.launchArgo,
    ])
  })

  it('adds show logs action for unknown pod errors', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode({ type: 'pod' })
    createSuggestsApplication(node, createFilteredError('unexpected failure', { kind: 'Pod' }), alerts, t)

    expect(alerts).toHaveLength(1)
    expect(alerts[0].actions?.map((action) => action.type)).toContain(TopologyAlertActionType.showLog)
  })
})
