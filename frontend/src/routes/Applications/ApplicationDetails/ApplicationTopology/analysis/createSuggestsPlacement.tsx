/* Copyright Contributors to the Open Cluster Management project */
import type { TFunction } from 'i18next'
import jsYaml from 'js-yaml'
import stringSimilarity from 'string-similarity'
import { createElement } from 'react'
import { Trans } from '~/lib/acm-i18next'
import { NavigationPath } from '~/NavigationPath'
import type { GitOpsCluster, Placement } from '~/resources'
import type { TopologyNode } from '../types'
import type { IFilteredConditionError, TopologyAlert, TopologyAlertAction } from './analyzeTopology'
import {
  type IBulletDescription,
  createTopologyAlert,
  createTopologyErrorAlert,
  getPlacementMatchLabelHighlightPath,
  TopologyAlertActionType,
} from './utils'

const BAD_PREDICATE_MESSAGE = 'No ManagedCluster matches any of the cluster predicate'
const UNBOUND_CLUSTER_SETS_MESSAGE = 'None of ManagedClusterSets [] is bound to placement namespace'
const OLD_GITOPS_CLUSTER_SECRET_MESSAGE = 'found existing non-ACM ArgoCD clusters secrets for cluster'
const SIMILARITY_THRESHOLD = 0.7

const hasOldGitopsClusterSecret = (message: string): boolean =>
  message.toLowerCase().includes(OLD_GITOPS_CLUSTER_SECRET_MESSAGE.toLowerCase())

const addAlert = (alerts: TopologyAlert[], alert: TopologyAlert): void => {
  if (!alerts.some((existingAlert) => existingAlert.id === alert.id)) {
    alerts.push(alert)
  }
}

export const missingGitOpsClusterAlert = (alerts: TopologyAlert[], t: TFunction): void => {
  addAlert(
    alerts,
    createTopologyAlert(
      t('GitOpsCluster Missing'),
      'red',
      {
        message: t('A GitOpsCluster resource is required to configure GitOps placement.'),
        bullets: [
          { title: t('Create a GitOpsCluster and configure its Argo CD namespace and placement reference.') },
          {
            title: (
              <Trans
                i18nKey="Choosing <bold>Argo CD ManifestWork pull</bold> will require a GitOps operator on each remote cluster."
                components={{ bold: <strong /> }}
              />
            ),
          },
          {
            title: (
              <Trans
                i18nKey="Choosing <bold>Argo CD Agent pull</bold> will have an agent deploy applications to remote clusters."
                components={{ bold: <strong /> }}
              />
            ),
          },
          {
            title: (
              <Trans
                i18nKey="If you choose <bold>Argo CD Agent pull</bold> and would also like to push applications, also select the <bold>Enable Push model with Argo CD Agent</bold> checkbox at the bottom of the form."
                components={{ bold: <strong /> }}
              />
            ),
          },
          { title: t('Verify the GitOps operator is installed before creating the GitOpsCluster.') },
        ],
      },
      [
        {
          label: t('Create GitOpsCluster'),
          type: TopologyAlertActionType.openUrl,
          action: { url: NavigationPath.gitOps },
        },
      ]
    )
  )
}

export const createSuggestsGitOpsCluster = (
  gitOpsCluster: GitOpsCluster,
  appSetNode: TopologyNode,
  filteredError: IFilteredConditionError,
  alerts: TopologyAlert[],
  t: TFunction
): void => {
  const currentSpec = jsYaml.dump(gitOpsCluster.spec ?? {}, { indent: 2 }).split('\n')
  filteredError.errors.forEach((error) => {
    const { message } = error.firstError
    const singleError = { ...filteredError, errors: [error] }

    if (hasOldGitopsClusterSecret(message)) {
      const clusterName = message
        .slice(
          message.toLowerCase().indexOf(OLD_GITOPS_CLUSTER_SECRET_MESSAGE.toLowerCase()) +
            OLD_GITOPS_CLUSTER_SECRET_MESSAGE.length
        )
        .replace(/^\s*:\s*/, '')
        .trim()
      const shellQuote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`
      const jqClusterFilter =
        '.items[] | select(.metadata.labels["argocd.argoproj.io/secret-type"] == "cluster" and (.data.name // "" | @base64d) == $clusterName)'
      const targetSecrets = clusterName
        ? `oc get secrets -n openshift-gitops -l argocd.argoproj.io/secret-type=cluster -o json |\n  jq -r --arg clusterName ${shellQuote(clusterName)} '${jqClusterFilter}'`
        : ''
      const suggestions = [
        {
          title: createElement(Trans, {
            i18nKey:
              'Agent Application Sets <bold>cannot</bold> exist in the same environment as Manifest Application Sets. If you would like to use the Manifest  model, you will need to delete the Agent Application Set secrets',
            components: { bold: createElement('strong') },
          }),
          content: [],
        },
        {
          title: t(
            'To list the conflicting cluster secrets for {{clusterName}}, login to your hub cluster and run this command:',
            {
              clusterName,
            }
          ),
          command: targetSecrets ? [`${targetSecrets} | jq -r '.metadata.name'`] : [],
        },
        {
          title: t(
            'You will need to delete the Application Sets that use these secrets. Then delete the secrets by logining into your hub cluster and running this command, then resynchronize the Application Set:'
          ),
          command: targetSecrets
            ? [
                `${targetSecrets} | jq -r '.metadata.name' |
  while IFS= read -r secret; do
    [ -n "$secret" ] && oc delete secret "$secret" -n openshift-gitops
  done`,
              ]
            : [],
        },
        {
          title: t('Manifest Pull Application Sets should continue to work.'),
        },
      ]

      createTopologyErrorAlert(
        suggestions,
        [
          {
            label: t('Sync resources'),
            type: TopologyAlertActionType.syncResources,
            node: appSetNode,
          },
        ],
        alerts,
        singleError,
        t
      )
    } else {
      createTopologyErrorAlert(
        [
          { title: t('Verify the Argo CD namespace and referenced Placement are valid.') },
          { title: t('Current GitOpsCluster specification'), content: currentSpec },
        ],
        [
          {
            label: t('View GitOpsClusters'),
            type: TopologyAlertActionType.openUrl,
            action: { url: NavigationPath.gitOps },
          },
        ],
        alerts,
        singleError,
        t
      )
    }
  })
}

export const missingGitOpsClusterPlacementAlert = (
  gitOpsCluster: GitOpsCluster,
  placementName: string,
  argoNamespace: string,
  clusterName: string,
  alerts: TopologyAlert[],
  t: TFunction
): void => {
  addAlert(
    alerts,
    createTopologyAlert(
      t('GitOpsCluster Placement Missing'),
      'red',
      {
        message: t(
          "Cannot find placement '{{placement}}' in namespace '{{namespace}}' referenced by GitOpsCluster '{{name}}' on {{clusterName}}",
          {
            placement: placementName,
            namespace: argoNamespace,
            name: gitOpsCluster.metadata.name,
            clusterName,
          }
        ),
        bullets: [
          { title: t('Recreate the GitOpsCluster with a placement that exists in its Argo CD namespace.') },
          { title: t('Alternatively, create the missing Placement in the referenced namespace.') },
        ],
      },
      [
        {
          label: t('Edit GitOpsCluster'),
          type: TopologyAlertActionType.openUrl,
          action: { url: NavigationPath.gitOps },
        },
        {
          label: t('Create Placement'),
          type: TopologyAlertActionType.openUrl,
          action: { url: NavigationPath.placements },
        },
      ]
    )
  )
}

export const createSuggestsGitOpsClusterPlacement = (
  placement: Placement,
  filteredError: IFilteredConditionError,
  alerts: TopologyAlert[],
  t: TFunction
): void => {
  createPlacementErrorAlerts(
    filteredError,
    alerts,
    t,
    (message) => getPlacementErrorSuggestions(placement, message, t),
    () => [
      {
        label: t('View Placements'),
        type: TopologyAlertActionType.openUrl,
        action: { url: NavigationPath.placements },
      },
    ]
  )
}

const createPlacementErrorAlerts = (
  filteredError: IFilteredConditionError,
  alerts: TopologyAlert[],
  t: TFunction,
  getSuggestions: (message: string) => IBulletDescription[],
  getActions: () => TopologyAlertAction[]
): void => {
  filteredError.errors.forEach((error) => {
    createTopologyErrorAlert(
      getSuggestions(error.firstError.message),
      getActions(),
      alerts,
      { ...filteredError, errors: [error] },
      t
    )
  })
}

const getPlacementErrorSuggestions = (placement: Placement, message: string, t: TFunction): IBulletDescription[] => {
  if (stringSimilarity.compareTwoStrings(message, BAD_PREDICATE_MESSAGE) > SIMILARITY_THRESHOLD) {
    const currentYaml = jsYaml.dump(placement.spec.predicates ?? {}, { indent: 2 }).split('\n')
    return [
      { title: t('Review the required cluster selector and confirm that it matches available ManagedClusters.') },
      { title: t('Current predicates'), content: currentYaml },
    ]
  }

  if (stringSimilarity.compareTwoStrings(message, UNBOUND_CLUSTER_SETS_MESSAGE) > SIMILARITY_THRESHOLD) {
    const currentYaml = jsYaml.dump(placement.spec.clusterSets ?? {}, { indent: 2 }).split('\n')
    return [
      { title: t('Bind the specified ClusterSet to the GitOps operator placement namespace.') },
      { title: t('Remove ClusterSets if the Placement should target all clusters.') },
      { title: t('Current ClusterSets'), content: currentYaml },
    ]
  }

  const currentYaml = jsYaml.dump(placement.spec, { indent: 2 }).split('\n')
  return [
    { title: t('Check the Placement selectors and ClusterSet bindings for the cause of this condition.') },
    { title: t('Current Placement specification'), content: currentYaml },
  ]
}

export const missingAppSetPlacementAlert = (
  appSet: TopologyNode,
  placementName: string,
  generatorPath: string,
  clusterName: string,
  alerts: TopologyAlert[],
  t: TFunction
): void => {
  const alert = createTopologyAlert(
    t('ApplicationSet Placement Missing'),
    'red',
    {
      message: t("Cannot find placement '{{placement}}' in namespace '{{namespace}}' on {{clusterName}}", {
        placement: placementName,
        namespace: appSet.namespace,
        clusterName,
      }),
      bullets: [
        {
          title: t(
            'Create the referenced Placement in the ApplicationSet namespace, or update the generator reference.'
          ),
        },
      ],
    },
    [
      { label: t('Edit application'), type: TopologyAlertActionType.editAppSet, node: appSet },
      {
        label: t('Edit YAML'),
        type: TopologyAlertActionType.editYaml,
        node: appSet,
        highlightEditorPath: getPlacementMatchLabelHighlightPath(generatorPath),
      },
      {
        label: t('Create Placement'),
        type: TopologyAlertActionType.openUrl,
        action: { url: NavigationPath.placements },
      },
    ]
  )
  addAlert(alerts, alert)
  appSet.specs.pulse = 'red'
}

export const createSuggestsAppSetPlacement = (
  appSet: TopologyNode,
  placement: Placement,
  placementNode: TopologyNode,
  filteredError: IFilteredConditionError,
  alerts: TopologyAlert[],
  t: TFunction
): void => {
  createPlacementErrorAlerts(
    filteredError,
    alerts,
    t,
    (message) => [
      {
        title: t('Confirm the ApplicationSet generator references the intended Placement in the correct namespace.'),
      },
      ...getPlacementErrorSuggestions(placement, message, t),
    ],
    () => [
      { label: t('Edit application'), type: TopologyAlertActionType.editAppSet, node: appSet },
      {
        label: t('Edit YAML'),
        type: TopologyAlertActionType.editYaml,
        node: placementNode,
        highlightEditorPath: 'Placement.spec',
      },
    ]
  )
}
