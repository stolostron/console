/* Copyright Contributors to the Open Cluster Management project */
import type { TFunction } from 'i18next'
import jsYaml from 'js-yaml'
import stringSimilarity from 'string-similarity'
import { createElement } from 'react'
import { Trans } from '~/lib/acm-i18next'
import type { ApplicationSet } from '~/resources'
import type { TopologyNode } from '../types'
import type { IFilteredConditionError, TopologyAlert } from './analyzeTopology'
import { createTopologyErrorAlert, TopologyAlertActionType } from './utils'

const APPLICATION_GENERATION_FROM_PARAMS_REASON = 'ApplicationGenerationFromParamsError'
const APPLICATION_VALIDATION_REASON = 'ApplicationValidationError'
const NO_CLUSTER_DECISION_RESOURCES_MESSAGE = 'no clusterDecisionResources found'
const DUPLICATE_CLUSTER_NAMES_MESSAGE =
  'application destination spec is invalid: there are clusters with the same name:'
const SIMILARITY_THRESHOLD = 0.7

const isNoClusterDecisionResourcesError = (reason: string, message: string): boolean =>
  reason === APPLICATION_GENERATION_FROM_PARAMS_REASON &&
  stringSimilarity.compareTwoStrings(message, NO_CLUSTER_DECISION_RESOURCES_MESSAGE) > SIMILARITY_THRESHOLD

const isDuplicateClusterNamesError = (reason: string, message: string): boolean => {
  const normalizedMessage = message
    .replace(/there are \d+ clusters with the same name/i, 'there are clusters with the same name')
    .replace(/\s*\[.*$/, '')
    .toLowerCase()

  return (
    reason === APPLICATION_VALIDATION_REASON &&
    stringSimilarity.compareTwoStrings(normalizedMessage, DUPLICATE_CLUSTER_NAMES_MESSAGE) > SIMILARITY_THRESHOLD
  )
}

export const createSuggestsAppset = (
  node: TopologyNode,
  filteredError: IFilteredConditionError,
  alerts: TopologyAlert[],
  t: TFunction
): void => {
  const applicationSet = node.specs.raw as ApplicationSet

  filteredError.errors.forEach((error) => {
    const { message, reason } = error.firstError
    const singleError = { ...filteredError, errors: [error] }

    if (isNoClusterDecisionResourcesError(reason, message)) {
      const currentYaml = jsYaml.dump(applicationSet.spec.generators ?? {}, { indent: 2 }).split('\n')
      const suggestions = [
        {
          title: t(
            'Make sure the placement referenced in the ApplicationSet generator exists and has cluster decisions'
          ),
        },
        { title: t('Current generators'), content: currentYaml },
      ]
      createTopologyErrorAlert(
        suggestions,
        [
          {
            label: t('Edit application'),
            type: TopologyAlertActionType.editAppSet,
            node,
          },
          {
            label: t('Edit YAML'),
            type: TopologyAlertActionType.editYaml,
            node,
            highlightEditorPath: 'ApplicationSet.spec.generators',
          },
        ],
        alerts,
        singleError,
        t
      )
    } else if (isDuplicateClusterNamesError(reason, message)) {
      const suggestions = [
        {
          title: createElement(Trans, {
            i18nKey:
              'Manifest Push Application Sets <bold>cannot</bold> exist in the same environment as Agent Pull Application Sets. If you would like to use the new Agent Pull model, you will need to delete the Push Application Set secrets',
            components: { bold: createElement('strong') },
          }),
          content: [],
        },
        {
          title: t('To list these secrets, login to your hub cluster and run this command:'),
          command: ["oc get secrets -n openshift-gitops -o name | grep 'application-manager-cluster-secret$'"],
        },
        {
          title: t(
            'You will need to delete the Push Application Sets that use these secrets. Then delete the secrets by logining into your hub cluster and running this command, then resynchronize the Application Set:'
          ),
          command: [
            'oc get secrets -n openshift-gitops -o name | grep \'application-manager-cluster-secret$\' | while IFS= read -r secret; do oc delete -n openshift-gitops "$secret"; done',
          ],
        },
        {
          title: t('Manifest Pull Application Sets should continue to work.'),
        },
      ]

      createTopologyErrorAlert(suggestions, [], alerts, singleError, t)
    } else {
      const currentYaml = jsYaml.dump(applicationSet.spec.template?.spec?.destination ?? {}, { indent: 2 }).split('\n')
      const suggestions = [{ title: t('Current destinations'), content: currentYaml }]
      createTopologyErrorAlert(
        suggestions,
        [
          {
            label: t('Edit application'),
            type: TopologyAlertActionType.editAppSet,
            node,
          },
          {
            label: t('Edit YAML'),
            type: TopologyAlertActionType.editYaml,
            node,
            highlightEditorPath: 'ApplicationSet.spec.template.spec.destination',
          },
        ],
        alerts,
        singleError,
        t
      )
    }
  })
}
