/* Copyright Contributors to the Open Cluster Management project */
import type { TFunction } from 'i18next'
import type { GitOpsCluster, Placement } from '~/resources'
import type { TopologyNode } from '../types'
import { analyzeOpenshiftGitops } from './analyzeOpenshiftGitops'
import { analyzeTopologyApplications } from './analyzeTopologyApplications'
import { analyzeTopologyDeployments, DEPLOYMENT_NODE_EXCLUDED_TYPES } from './analyzeTopologyDeployments'
import { analyzeTopologyHealth, createSuggestsHealth } from './analyzeTopologyHealth'
import type { IFilteredConditionError, IResourcesWithStatus, TopologyAlert } from './analyzeTopology'
import { analyzeTopologyPlacement } from './analyzeTopologyPlacements'
import { createSuggestsAppset } from './createSuggestsAppset'
import { extractConditionsErrors } from './utils'

/**
 * Analyzes ApplicationSet topology nodes for placement and application errors.
 */
export const analyzeTopologyAppSet = async (
  appSet: TopologyNode,
  nodes: TopologyNode[],
  alerts: TopologyAlert[],
  t: TFunction,
  placements: Placement[] = [],
  hubClusterName = '',
  gitOpsClusters: GitOpsCluster[] = []
): Promise<void> => {
  let appsetErrors: IFilteredConditionError[] = []
  let appSetAppsErrors: IFilteredConditionError[] = []
  const deploymentNodes = nodes.filter((node) => !DEPLOYMENT_NODE_EXCLUDED_TYPES.has(node.type))

  /////////////////////////////////////////////
  // Analyzing GitopsCluster and Placement Policies
  /////////////////////////////////////////////
  const hasPlacementIssues = analyzeTopologyPlacement(
    appSet,
    nodes,
    alerts,
    t,
    placements,
    hubClusterName,
    gitOpsClusters
  )

  /////////////////////////////////////////////
  // Analyzing OpenShift GitOps
  /////////////////////////////////////////////
  let health: ReturnType<typeof analyzeTopologyHealth> | undefined
  let hasGitopsIssues = false
  if (!hasPlacementIssues) {
    health = analyzeTopologyHealth(appSet, deploymentNodes)
    hasGitopsIssues = await analyzeOpenshiftGitops(appSet, nodes, health, alerts, t)
  }
  /////////////////////////////////////////////
  // Analyzing Application Set Applications
  /////////////////////////////////////////////
  if (!hasPlacementIssues && !hasGitopsIssues && health) {
    appSetAppsErrors = await analyzeTopologyApplications(appSet, deploymentNodes, alerts, t, health)
    if (appSetAppsErrors.length === 0) {
      createSuggestsHealth(appSet, deploymentNodes, health, alerts, t)
    }
  }

  /////////////////////////////////////////////
  // Analyzing Application Set
  /////////////////////////////////////////////
  if (!hasPlacementIssues && !hasGitopsIssues && appSetAppsErrors.length === 0) {
    appsetErrors = extractConditionsErrors([appSet.specs.raw as IResourcesWithStatus], t)

    if (appsetErrors.length > 0) {
      appSet.specs.isCreatingProgressing = false
      appsetErrors.forEach((appsetError) => {
        createSuggestsAppset(appSet, appsetError, alerts, t)
      })

      appSet.specs.pulse = 'red'
    }
  }

  /////////////////////////////////////////////
  // Analyzing Deployments
  /////////////////////////////////////////////
  analyzeTopologyDeployments(appSet, deploymentNodes, alerts, t)
}
