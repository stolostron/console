/* Copyright Contributors to the Open Cluster Management project */
import { t } from '~/lib/test-helpers'
import { createSuggestsAppset } from './createSuggestsAppset'
import { TopologyAlertActionType, type TopologyAlert } from './utils'
import { createAppSetNode, createFilteredError } from './__fixtures__/topologyAnalysisFixtures'

describe('createSuggestsAppset', () => {
  it('suggests generator fixes for missing clusterDecisionResources', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode()

    createSuggestsAppset(
      node,
      createFilteredError('no clusterDecisionResources found', {
        kind: 'ApplicationSet',
        reason: 'ApplicationGenerationFromParamsError',
      }),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.bullets?.[0].title).toContain(
      'Make sure the placement referenced in the ApplicationSet generator exists'
    )
    expect(alerts[0].description?.bullets?.[1].title).toBe('Current generators')
    expect(alerts[0].actions?.map((action) => action.type)).toEqual([
      TopologyAlertActionType.editAppSet,
      TopologyAlertActionType.editYaml,
    ])
    expect(alerts[0].actions?.[1].highlightEditorPath).toBe('ApplicationSet.spec.generators')
  })

  it('suggests destination fixes for duplicate cluster names', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode()
    const message = [
      'application destination spec is invalid: there are 2 clusters with the same name: ',
      '[[https://openshift-gitops-agent-principal-resource-proxy.openshift-gitops.svc:9090?agentName=weekly-managed]',
      '(https://openshift-gitops-agent-principal-resource-proxy.openshift-gitops.svc:9090/?agentName=weekly-managed) ',
      '[https://cluster-proxy-addon-user.multicluster-engine.svc.cluster.local:9092/weekly-managed]]',
      '(https://cluster-proxy-addon-user.multicluster-engine.svc.cluster.local:9092/weekly-managed)',
    ].join('')

    createSuggestsAppset(
      node,
      createFilteredError(message, {
        kind: 'Application',
        reason: 'ApplicationValidationError',
      }),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    const bullets = alerts[0].description?.bullets
    expect(bullets).toHaveLength(4)
    expect(bullets?.[0].title).toMatchObject({
      props: {
        i18nKey:
          'Manifest Push Application Sets <bold>cannot</bold> exist in the same environment as Agent Pull Application Sets. If you would like to use the new Agent Pull model, you will need to delete the Push Application Set secrets',
      },
    })
    expect(bullets?.[1].title).toBe('To list these secrets, login to your hub cluster and run this command:')
  })

  it('suggests destination fixes for InvalidSpecError duplicate cluster names', () => {
    const alerts: TopologyAlert[] = []

    createSuggestsAppset(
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

  it('falls back to destination suggestions for unknown errors', () => {
    const alerts: TopologyAlert[] = []
    const node = createAppSetNode()

    createSuggestsAppset(
      node,
      createFilteredError('unexpected appset failure', {
        kind: 'ApplicationSet',
        reason: 'OtherError',
      }),
      alerts,
      t
    )

    expect(alerts).toHaveLength(1)
    expect(alerts[0].description?.bullets?.[0].title).toBe('Current destinations')
    expect(alerts[0].actions?.[1].highlightEditorPath).toBe('ApplicationSet.spec.template.spec.destination')
  })
})
