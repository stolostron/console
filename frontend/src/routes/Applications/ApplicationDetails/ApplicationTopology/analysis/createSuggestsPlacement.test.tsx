/* Copyright Contributors to the Open Cluster Management project */
import type { GitOpsCluster } from '~/resources'
import { t } from '~/lib/test-helpers'
import { createSuggestsGitOpsCluster } from './createSuggestsPlacement'
import { TopologyAlertActionType, type TopologyAlert } from './utils'
import { createAppSetNode, createFilteredError, NAMESPACE } from './__fixtures__/topologyAnalysisFixtures'

const gitOpsCluster: GitOpsCluster = {
  apiVersion: 'apps.open-cluster-management.io/v1beta1',
  kind: 'GitOpsCluster',
  metadata: { name: 'gitops', namespace: NAMESPACE },
  spec: {
    argoServer: { argoNamespace: NAMESPACE },
    placementRef: {
      apiVersion: 'cluster.open-cluster-management.io/v1beta1',
      kind: 'Placement',
      name: 'gitops-placement',
    },
  },
}

describe('createSuggestsGitOpsCluster', () => {
  it('suggests removing Agent Application Set secrets for existing non-ACM ArgoCD cluster secrets', () => {
    const alerts: TopologyAlert[] = []
    const appSetNode = createAppSetNode()

    createSuggestsGitOpsCluster(
      gitOpsCluster,
      appSetNode,
      createFilteredError(
        'Failed to register managed clusters with ArgoCD. Please verify the managed cluster credentials and network connectivity: found existing non-ACM ArgoCD clusters secrets for cluster: weekly-managed',
        { kind: 'GitOpsCluster', reason: 'RegistrationFailed' }
      ),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    const bullets = alerts[0].description?.bullets
    expect(bullets).toHaveLength(4)
    expect(bullets?.[0].title).toMatchObject({
      props: {
        i18nKey:
          'Agent Application Sets <bold>cannot</bold> exist in the same environment as Manifest Application Sets. If you would like to use the Manifest  model, you will need to delete the Agent Application Set secrets',
      },
    })
    expect(bullets?.[1].title).toBe(
      'To list the conflicting cluster secrets for weekly-managed, login to your hub cluster and run this command:'
    )
    expect(bullets?.[1].command).toEqual([
      `oc get secrets -n openshift-gitops -l argocd.argoproj.io/secret-type=cluster -o json |
  jq -r --arg clusterName 'weekly-managed' '.items[] | select(.metadata.labels["argocd.argoproj.io/secret-type"] == "cluster" and (.data.name // "" | @base64d) == $clusterName)' | jq -r '.metadata.name'`,
    ])
    expect(bullets?.[2].title).toBe(
      'You will need to delete the Application Sets that use these secrets. Then delete the secrets by logining into your hub cluster and running this command, then resynchronize the Application Set:'
    )
    expect(bullets?.[2].command).toEqual([
      `oc get secrets -n openshift-gitops -l argocd.argoproj.io/secret-type=cluster -o json |
  jq -r --arg clusterName 'weekly-managed' '.items[] | select(.metadata.labels["argocd.argoproj.io/secret-type"] == "cluster" and (.data.name // "" | @base64d) == $clusterName)' | jq -r '.metadata.name' |
  while IFS= read -r secret; do
    [ -n "$secret" ] && oc delete secret "$secret" -n openshift-gitops
  done`,
    ])
    expect(bullets?.[3].title).toBe('Manifest Pull Application Sets should continue to work.')
    expect(alerts[0].actions).toEqual([
      { label: 'Sync resources', type: TopologyAlertActionType.syncResources, node: appSetNode },
    ])
  })

  it('keeps the generic GitOpsCluster suggestions for other errors', () => {
    const alerts: TopologyAlert[] = []

    createSuggestsGitOpsCluster(
      gitOpsCluster,
      createAppSetNode(),
      createFilteredError('unexpected GitOpsCluster failure', { kind: 'GitOpsCluster' }),
      alerts,
      t
    )

    expect(alerts[0].description?.bullets?.map((bullet) => bullet.title)).toEqual([
      'Verify the Argo CD namespace and referenced Placement are valid.',
      'Current GitOpsCluster specification',
    ])
    expect(alerts[0].actions?.[0].label).toBe('View GitOpsClusters')
  })
})
