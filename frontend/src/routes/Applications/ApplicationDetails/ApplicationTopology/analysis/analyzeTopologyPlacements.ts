/* Copyright Contributors to the Open Cluster Management project */
import type { TFunction } from 'i18next'
import type { ApplicationSet, GitOpsCluster, Placement } from '~/resources'
import type { TopologyNode } from '../types'
import type { IFilteredConditionError, IResourcesWithStatus, TopologyAlert } from './analyzeTopology'
import {
  createSuggestsAppSetPlacement,
  createSuggestsGitOpsCluster,
  createSuggestsGitOpsClusterPlacement,
  missingAppSetPlacementAlert,
  missingGitOpsClusterAlert,
  missingGitOpsClusterPlacementAlert,
} from './createSuggestsPlacement'
import {
  collectReferencedPlacements,
  dedupErrorConditions,
  extractConditionsErrors,
  setNodePulseForTypes,
} from './utils'

/** Analyzes an ApplicationSet's Placement conditions and referenced Placement resources. */
export const analyzeTopologyPlacement = (
  appSet: TopologyNode,
  nodes: TopologyNode[],
  alerts: TopologyAlert[],
  t: TFunction,
  placements: Placement[] = [],
  hubClusterName = '',
  gitOpsClusters: GitOpsCluster[] = []
): boolean => {
  const placementNode = nodes.find((node) => node.type === 'placement')
  const clusterName = hubClusterName || 'local-cluster'
  const gitOpsCluster = gitOpsClusters[0]
  let gitOpsClusterPlacement: Placement | undefined
  const appSetPlacements: Placement[] = []
  const hasMissingGitOpsClusters = !gitOpsCluster
  let hasMissingGitOpsClusterPlacement = false
  let hasMissingAppSetPlacements = false

  /////////////////////////////////////////////
  // Analyzing GitopsCluster
  /////////////////////////////////////////////
  if (hasMissingGitOpsClusters) {
    missingGitOpsClusterAlert(alerts, t)
  }

  /////////////////////////////////////////////
  // Analyzing GitopsClusterPlacement
  /////////////////////////////////////////////
  if (!hasMissingGitOpsClusters && gitOpsCluster) {
    const placementName = gitOpsCluster.spec?.placementRef?.name ?? ''
    const argoNamespace = gitOpsCluster.spec?.argoServer?.argoNamespace ?? ''
    gitOpsClusterPlacement = placements.find(
      (placement) => placement.metadata?.name === placementName && placement.metadata?.namespace === argoNamespace
    )
    if (!gitOpsClusterPlacement) {
      missingGitOpsClusterPlacementAlert(gitOpsCluster, placementName, argoNamespace, clusterName, alerts, t)
      hasMissingGitOpsClusterPlacement = true
    }
  }

  /////////////////////////////////////////////
  // Analyzing AppSetPlacement
  /////////////////////////////////////////////
  if (!hasMissingGitOpsClusters && !hasMissingGitOpsClusterPlacement) {
    const appSetPlacementRefs = collectReferencedPlacements(
      (appSet.specs.raw as ApplicationSet | undefined)?.spec?.generators
    )
    appSetPlacementRefs.forEach(({ placementName, generatorPath }) => {
      const appSetPlacement = placements.find(
        (placement) =>
          placement.metadata?.name === placementName &&
          (!appSet.namespace || placement.metadata?.namespace === appSet.namespace)
      )
      if (!appSetPlacement) {
        missingAppSetPlacementAlert(appSet, placementName, generatorPath, clusterName, alerts, t)
        hasMissingAppSetPlacements = true
      } else {
        appSetPlacements.push(appSetPlacement)
      }
    })
  }

  let gitOpsClusterErrors: IFilteredConditionError[] = []
  let gitOpsClusterPlacementErrors: IFilteredConditionError[] = []
  let appSetPlacementErrors: IFilteredConditionError[] = []

  /////////////////////////////////////////////
  // Report Kube Condition Errors
  /////////////////////////////////////////////
  if (!hasMissingGitOpsClusters && !hasMissingGitOpsClusterPlacement && !hasMissingAppSetPlacements) {
    if (gitOpsCluster) {
      gitOpsClusterErrors = dedupErrorConditions(extractConditionsErrors([gitOpsCluster as IResourcesWithStatus], t), {
        consolidateByReason: true,
      })
      gitOpsClusterErrors.forEach((error) => createSuggestsGitOpsCluster(gitOpsCluster, appSet, error, alerts, t))
    }
    if (gitOpsClusterPlacement) {
      gitOpsClusterPlacementErrors = dedupErrorConditions(
        extractConditionsErrors([gitOpsClusterPlacement as IResourcesWithStatus], t),
        { consolidateByReason: true }
      )
      gitOpsClusterPlacementErrors.forEach((error) =>
        createSuggestsGitOpsClusterPlacement(gitOpsClusterPlacement, error, alerts, t)
      )
    }
    if (appSetPlacements.length > 0) {
      appSetPlacementErrors = extractConditionsErrors(appSetPlacements as IResourcesWithStatus[], t)
      appSetPlacementErrors.forEach((error) => {
        const placement = error.resource as Placement
        createSuggestsAppSetPlacement(appSet, placement, getPlacementNode(placement, nodes), error, alerts, t)
      })
    }
  }

  const hasConditionErrors =
    gitOpsClusterErrors.length > 0 || gitOpsClusterPlacementErrors.length > 0 || appSetPlacementErrors.length > 0
  const hasPlacementIssues =
    hasMissingGitOpsClusters || hasMissingGitOpsClusterPlacement || hasMissingAppSetPlacements || hasConditionErrors

  /////////////////////////////////////////////
  // If errors, hide all topology node icons except Placement
  // (No need to see other errors if placement isn't working)
  /////////////////////////////////////////////
  if (hasConditionErrors) {
    if (placementNode) {
      placementNode.specs.pulse = 'red'
    }
    setNodePulseForTypes(nodes, ['placementDecision', 'applicationset', 'cluster', 'git', 'chart'], 'none')
  } else if (hasPlacementIssues) {
    setNodePulseForTypes(nodes, ['placementDecision', 'cluster', 'git', 'chart'], 'none')
  }

  return hasPlacementIssues
}

const getPlacementNode = (placement: Placement, nodes: TopologyNode[]): TopologyNode => {
  const name = placement.metadata?.name ?? ''
  const namespace = placement.metadata?.namespace ?? ''
  return (
    nodes.find((node) => node.type === 'placement' && node.name === name && node.namespace === namespace) ?? {
      name,
      namespace,
      type: 'placement',
      specs: { isDesign: true, raw: placement },
      placement,
    }
  )
}
