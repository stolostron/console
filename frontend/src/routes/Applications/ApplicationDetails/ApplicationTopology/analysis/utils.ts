/* Copyright Contributors to the Open Cluster Management project */
import type { TFunction } from 'i18next'
import { createElement, type ReactElement } from 'react'
import { Trans } from '~/lib/acm-i18next'
import type { AppSetGenerator } from '~/resources'
import type { IResource } from '../../../../../resources'
import type { PulseColor, TopologyNode } from '../types'

export enum TopologyAlertActionType {
  editAppSet = 'editAppSet',
  editYaml = 'editYaml',
  showLog = 'showLog',
  viewYaml = 'viewYaml',
  launchArgo = 'launchArgo',
  openUrl = 'openUrl',
  syncResources = 'syncResources',
}

export interface TopologyAlertAction {
  label: string
  type: TopologyAlertActionType
  action?: { url?: string; func?: () => void }
  node?: TopologyNode
  highlightEditorPath?: string
}

export interface IBulletDescription {
  title: string | ReactElement
  content?: string[]
  command?: string[]
  link?: { label: string } & ({ url: string } | { syncNode: TopologyNode })
}

const quoteShellArgument = (value: string): string => `'${value.replace(/'/g, "'\\''")}'`

// In-cluster and proxy destinations are not external login endpoints.
export const isLoginEndpoint = (server?: string): server is string =>
  !!server &&
  /^https?:\/\/(?:[\w.-]+|\[[\da-f:]+\])(?::\d+)?\/?$/i.test(server) &&
  !/\.svc(?:\.cluster\.local)?(?=[:/]|$)/i.test(server)

export const getGitOpsNamespaceLabelCommand = (server = '<cluster-api-url>', namespace = '<namespace>'): string[] => [
  `oc login ${quoteShellArgument(server)} --token='<cluster-token>' &&`,
  `  oc label namespace ${quoteShellArgument(namespace)} argocd.argoproj.io/managed-by=openshift-gitops`,
]

const APPLICATION_VALIDATION_REASON = 'ApplicationValidationError'
const INVALID_SPEC_REASON = 'InvalidSpecError'
const DUPLICATE_CLUSTER_NAMES_PATTERN =
  /^(?:application destination spec is invalid:\s*)?there are \d+ clusters with the same name:/i

export const isDuplicateClusterNamesError = (reason: string, message: string): boolean =>
  (reason === APPLICATION_VALIDATION_REASON || reason === INVALID_SPEC_REASON) &&
  DUPLICATE_CLUSTER_NAMES_PATTERN.test(message.trim())

export const getDuplicateClusterNamesSuggestions = (
  t: TFunction,
  argoNamespace = 'openshift-gitops'
): IBulletDescription[] => [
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
    command: [
      `oc get secrets -n ${quoteShellArgument(argoNamespace)} -o name | grep 'application-manager-cluster-secret$'`,
    ],
  },
  {
    title: t(
      'You will need to delete the Push Application Sets that use these secrets. Then delete the secrets by logining into your hub cluster and running this command, then resynchronize the Application Set:'
    ),
    command: [
      `oc get secrets -n ${quoteShellArgument(argoNamespace)} -o name | grep 'application-manager-cluster-secret$' | while IFS= read -r secret; do oc delete -n ${quoteShellArgument(argoNamespace)} "$secret"; done`,
    ],
  },
  { title: t('Manifest Pull Application Sets should continue to work.') },
]

export interface TopologyAlertDescription {
  message: string
  bullets?: IBulletDescription[]
}

export interface IResourcesWithStatus extends IResource {
  status?: {
    conditions?: {
      message: string
      reason: string
      status: 'True' | 'False'
      type: string
    }[]
  }
}

export interface TopologyAlert {
  id: string
  status: PulseColor
  title: string
  description?: TopologyAlertDescription
  actions?: TopologyAlertAction[]
  isMajor?: boolean
}

export interface IConditionError {
  type: string
  reason: string
  message: string
}

export interface IConditionWithErrors {
  name?: string
  namespace?: string
  kind: string
  resource: IResourcesWithStatus
  errors: IConditionError[]
}

export interface IFilteredError {
  firstError: IConditionError
  otherErrors: IConditionError[]
}

export interface IFilteredConditionError {
  name?: string
  namespace?: string
  kind: string
  resource: IResourcesWithStatus
  errors: IFilteredError[]
}

interface IErrorCondition {
  name: string
  namespace: string
  kind: string
  resource: IResourcesWithStatus
  type: string
  reason: string
}

export interface IResourceCondition {
  type: string
  reason?: string
  message: string
  status?: 'True' | 'False'
}

export const PLACEMENT_MATCH_LABEL = 'cluster.open-cluster-management.io/placement'

/** @param generatorPath Path from spec to the generator entry, e.g. `generators.0` or `generators.0.matrix.generators.0` */
export const getPlacementMatchLabelHighlightPath = (generatorPath: string): string =>
  `ApplicationSet.spec.${generatorPath}.clusterDecisionResource.labelSelector.matchLabels.cluster.open-cluster-management.io/placement`

export const collectReferencedPlacements = (
  generators: AppSetGenerator[] | undefined
): { placementName: string; generatorPath: string }[] => {
  const referenced: { placementName: string; generatorPath: string }[] = []
  const seen = new Set<string>()

  const collectFrom = (items: AppSetGenerator[] | undefined, pathPrefix: string): void => {
    items?.forEach((item, index) => {
      const generatorPath = `${pathPrefix}.${index}`
      const placementName = item.clusterDecisionResource?.labelSelector?.matchLabels?.[PLACEMENT_MATCH_LABEL]
      if (placementName && !seen.has(placementName)) {
        seen.add(placementName)
        referenced.push({ placementName, generatorPath })
      }
      collectFrom(item.matrix?.generators, `${generatorPath}.matrix.generators`)
      collectFrom(item.merge?.generators, `${generatorPath}.merge.generators`)
    })
  }

  collectFrom(generators, 'generators')
  return referenced
}

/** Determines whether a resource status condition represents an error state. */
export const isErrorCondition = (condition: IResourceCondition): boolean => {
  const typeLower = condition.type.toLowerCase()
  const reasonLower = condition.reason?.toLowerCase()
  const errorKeywords = ['error', 'failed']
  // Negative types (e.g. ErrorOccurred): True = error, False = healthy success message
  const typeIsNegative = errorKeywords.some((keyword) => typeLower.includes(keyword))
  if (typeIsNegative) {
    return condition.status !== 'False'
  }
  const reasonIndicatesError = errorKeywords.some((keyword) => reasonLower?.includes(keyword))
  const positiveStatusTypes = ['satisfied', 'uptodate', 'generated']
  const typeHasPositiveStatus = positiveStatusTypes.some((keyword) => typeLower.includes(keyword))
  return reasonIndicatesError || (condition.status === 'False' && typeHasPositiveStatus)
}

/** Sets pulse color on all nodes matching the given types. */
export const setNodePulseForTypes = (nodes: TopologyNode[], types: string[], pulse: string): void => {
  nodes.forEach((node) => {
    if (types.includes(node.type)) {
      node.specs.pulse = pulse
    }
  })
}

/**
 * Extracts condition errors from resources with status conditions.
 */
export const extractConditionsErrors = (resources: IResourcesWithStatus[], t: TFunction): IFilteredConditionError[] => {
  const errorMap: Record<string, IErrorCondition[]> = {}

  resources.forEach((resource) => {
    const conditions = resource.status?.conditions ?? []
    conditions.forEach((condition) => {
      if (!isErrorCondition(condition)) {
        return
      }

      if (!errorMap[condition.message]) {
        errorMap[condition.message] = []
      }

      errorMap[condition.message].push({
        kind: resource.kind,
        name: resource.metadata?.name ?? '',
        namespace: resource.metadata?.namespace ?? '',
        resource: resource,
        type: condition.type,
        reason: condition.reason,
      })
    })
  })

  const conditionErrors: IConditionWithErrors[] = []

  Object.keys(errorMap).forEach((key) => {
    const errorConditions = errorMap[key]

    if (resources.length === 1 || resources.length === errorConditions.length) {
      const firstItem = errorConditions.shift()
      if (firstItem) {
        conditionErrors.push({
          name: firstItem.name,
          namespace: firstItem.namespace,
          kind: firstItem.kind,
          resource: firstItem.resource,
          errors: [
            {
              message: key,
              reason: firstItem.reason,
              type: firstItem.type,
            },
          ],
        })
      }
    } else {
      errorConditions.forEach((item) => {
        conditionErrors.push({
          name: item.name,
          namespace: item.namespace,
          kind: item.kind,
          resource: item.resource,
          errors: [
            {
              message: key,
              reason: item.reason,
              type: item.type,
            },
          ],
        })
      })
    }
  })

  const consolidatedConditionErrors = consolidateConditionErrors(conditionErrors)
  return consolidatedConditionErrors
    .map((conditionError) => filteredConditionErrors(conditionError, t))
    .filter((conditionError): conditionError is IFilteredConditionError => conditionError !== undefined)
}

/** Merges condition errors that share the same name, namespace, and kind. */
const consolidateConditionErrors = (conditionErrors: IConditionWithErrors[]): IConditionWithErrors[] => {
  const consolidated: IConditionWithErrors[] = []
  const byResourceKey = new Map<string, IConditionWithErrors>()

  conditionErrors.forEach((item) => {
    const key = `${item.name ?? ''}|${item.namespace ?? ''}|${item.kind}`
    const existing = byResourceKey.get(key)

    if (existing) {
      existing.errors.push(...item.errors)
      return
    }

    const merged: IConditionWithErrors = {
      name: item.name,
      namespace: item.namespace,
      kind: item.kind,
      resource: item.resource,
      errors: [...item.errors],
    }
    byResourceKey.set(key, merged)
    consolidated.push(merged)
  })

  return consolidated
}

const filterErrors = (errors: IConditionError[], t: TFunction): IFilteredError => {
  const otherErrors: IConditionError[] = []
  const remainingErrors = errors.filter((error) => {
    if (error.reason?.toLowerCase().includes('succeed') ?? false) {
      otherErrors.push({
        ...error,
        message: t('{{message}} failed', { message: error.message }),
      })
      return false
    }
    return true
  })

  let firstError: IConditionError
  if (remainingErrors.length > 1) {
    firstError = remainingErrors.shift()!
    otherErrors.push(...remainingErrors)
  } else if (remainingErrors.length === 1) {
    firstError = remainingErrors[0]
  } else {
    firstError = otherErrors.shift()!
  }

  return {
    firstError,
    otherErrors,
  }
}

export const filteredConditionErrors = (
  conditionError: IConditionWithErrors,
  t: TFunction
): IFilteredConditionError | undefined => {
  if (conditionError.errors.length === 0) {
    return
  }

  return {
    name: conditionError.name,
    namespace: conditionError.namespace,
    kind: conditionError.kind,
    resource: conditionError.resource,
    errors: conditionError.errors.map((error) => filterErrors([error], t)),
  }
}
/**
 * Creates a stable alert id from title and description for deduplication.
 */
const getTopologyAlertId = (title: string, description: TopologyAlertDescription): string => {
  return `${title}::${description.message}`
}

const formatErrorMessage = (message: string): string =>
  message.replace(/\[(https?:\/\/[^,\s\]]+(?:[,\s]+https?:\/\/[^,\s\]]+)+)\]/g, (_, list: string) => {
    return `[${list.split(/[\s,]+/)[0]}...]`
  })

/**
 * Creates and pushes a topology alert from a resource condition error.
 */
export const createTopologyErrorAlert = (
  suggestions: IBulletDescription[],
  actions: TopologyAlertAction[],
  alerts: TopologyAlert[],
  filteredError: IFilteredConditionError,
  t: TFunction,
  options?: {
    status?: PulseColor
    isMajor?: boolean
    isUnique?: boolean
  }
): void => {
  const { status = 'red', isMajor = true, isUnique } = options ?? {}

  if (filteredError.errors.length === 0) {
    return
  }

  const { firstError } = filteredError.errors[0]
  const otherErrors = filteredError.errors.flatMap((filtered, index) =>
    index === 0 ? filtered.otherErrors : [filtered.firstError, ...filtered.otherErrors]
  )

  const bullets: IBulletDescription[] = otherErrors.map((error) => ({
    title: formatErrorMessage(error.message),
    content: [],
  }))
  bullets.push(...suggestions)

  const description: TopologyAlertDescription = {
    message: formatErrorMessage(firstError.message),
    bullets: bullets.length > 0 ? bullets : undefined,
  }

  let title = filteredError.kind
  const reasonOrType = firstError.reason || firstError.type
  if (reasonOrType) {
    const formattedReason = /succeed/i.test(reasonOrType)
      ? reasonOrType.replace(/succeed/gi, t('Failed'))
      : reasonOrType
    title += ` ${formattedReason}`
  }
  if (isUnique && filteredError.namespace && filteredError.name) {
    title += ` ${filteredError.namespace}/${filteredError.name}`
  }

  const id = getTopologyAlertId(title, description)
  if (alerts.some((alert) => alert.id === id)) {
    return
  }

  alerts.push({
    id,
    status,
    title,
    description,
    actions,
    isMajor,
  })
}

/**
 * Creates a topology alert from the given title, status, description, and actions.
 */
export const createTopologyAlert = (
  title: string,
  status: PulseColor,
  description: TopologyAlertDescription,
  actions?: TopologyAlertAction[]
): TopologyAlert => {
  return {
    id: getTopologyAlertId(title, description),
    status,
    title,
    description,
    actions,
  }
}

export const dedupErrorConditions = (
  errors: IFilteredConditionError[],
  options: { consolidateByReason: boolean }
): IFilteredConditionError[] => {
  if (!options.consolidateByReason) {
    const seenReasons = new Set<string>()

    return errors.filter((filteredError) => {
      const reasons = filteredError.errors.flatMap((filtered) => [
        filtered.firstError.reason,
        ...filtered.otherErrors.map((error) => error.reason),
      ])

      if (reasons.some((reason) => seenReasons.has(reason))) {
        return false
      }

      reasons.forEach((reason) => seenReasons.add(reason))
      return true
    })
  }

  const errorsByReason = new Map<
    string,
    {
      filteredError: IFilteredConditionError
      firstError: IConditionError
    }
  >()

  errors.forEach((filteredError) => {
    filteredError.errors.forEach(({ firstError, otherErrors }) => {
      const conditionErrors = [firstError, ...otherErrors]
      conditionErrors.forEach((conditionError) => {
        const existing = errorsByReason.get(conditionError.reason)
        if (existing) {
          if (conditionError.message.length > existing.firstError.message.length) {
            existing.firstError = conditionError
            existing.filteredError = filteredError
          }
          return
        }

        errorsByReason.set(conditionError.reason, {
          filteredError,
          firstError: conditionError,
        })
      })
    })
  })

  return [...errorsByReason.values()].map(({ filteredError, firstError }) => ({
    ...filteredError,
    errors: [
      {
        firstError,
        otherErrors: [],
      },
    ],
  }))
}
