/* Copyright Contributors to the Open Cluster Management project */

import type { Policy } from '~/resources'

export interface PolicyDependencyStatus {
  blockedClusterCount: number
  activeClusterCount: number
  unknownClusterCount: number
  totalClusterCount: number
  isEnforced: boolean
}

export function getLatestPolicyEvent<T extends { lastTimestamp: string }>(history: readonly T[] = []): T | undefined {
  // The controller sends newest first and truncates timestamps to seconds. Keep its order for ties.
  let latest = history[0]
  let latestTime = -Infinity
  for (const event of history) {
    const time = Date.parse(event.lastTimestamp)
    if (time > latestTime) {
      latest = event
      latestTime = time
    }
  }
  return latest
}

/**
 * Policy status has no structured dependency-failure reason. Only the latest controller
 * history entry can distinguish dependency blocking from other Pending states today.
 * Keep this separate from required-versus-observed dependency evaluation: a mismatch
 * observed by the console does not establish that the controller blocked a template.
 */
export function isDependencyFailureMessage(message: string): boolean {
  return /(?:^|;\s*)Dependencies were not (?:satisfied|met):/.test(message)
}

export function getPolicyDependencyStatus(
  policy: Policy,
  propagatedPolicies: Policy[],
  availableClusterNames: ReadonlySet<string>
): PolicyDependencyStatus {
  const clusters = new Map((policy.status?.status ?? []).map((status) => [status.clustername, status]))
  const summary: PolicyDependencyStatus = {
    blockedClusterCount: 0,
    activeClusterCount: 0,
    unknownClusterCount: clusters.size,
    totalClusterCount: clusters.size,
    isEnforced: false,
  }
  if (policy.spec.disabled) return summary

  const replicasByCluster = new Map<string, Policy[]>()
  for (const replica of propagatedPolicies) {
    const name = replica.metadata.labels?.['policy.open-cluster-management.io/cluster-name']
    const cluster = name ? clusters.get(name) : undefined
    if (
      !name ||
      !cluster ||
      !availableClusterNames.has(name) ||
      replica.metadata.name !== `${policy.metadata.namespace}.${policy.metadata.name}` ||
      replica.metadata.namespace !== cluster.clusternamespace
    ) {
      continue
    }
    const replicas = replicasByCluster.get(name) ?? []
    replicas.push(replica)
    replicasByCluster.set(name, replicas)
  }

  for (const replicas of replicasByCluster.values()) {
    // Ambiguous, missing, or inaccessible copies cannot establish a healthy cluster.
    if (replicas.length === 1) countClusterDependencyStatus(replicas[0], summary)
  }
  return summary
}

function countClusterDependencyStatus(replica: Policy, summary: PolicyDependencyStatus) {
  const templates = replica.spec['policy-templates'] ?? []
  if (replica.spec.disabled || templates.length === 0) return

  const details = replica.status?.details ?? []
  let blocked = false
  let active = true
  for (const template of templates) {
    const templateName = template.objectDefinition.metadata.name
    const matchingDetails = details.filter((detail) => detail.templateMeta.name === templateName)
    if (!templateName || matchingDetails.length !== 1) {
      active = false
      continue
    }
    const detail = matchingDetails[0]
    if (
      detail.compliant === 'Pending' &&
      isDependencyFailureMessage(getLatestPolicyEvent(detail.history)?.message ?? '')
    ) {
      blocked = true
      const remediationAction = replica.spec.remediationAction || template.objectDefinition.spec?.remediationAction
      summary.isEnforced ||= remediationAction?.toLowerCase() === 'enforce'
    }
    active &&= detail.compliant === 'Compliant' || detail.compliant === 'NonCompliant'
  }

  if (blocked) {
    summary.blockedClusterCount++
    summary.unknownClusterCount--
  } else if (active && (replica.status?.compliant === 'Compliant' || replica.status?.compliant === 'NonCompliant')) {
    summary.activeClusterCount++
    summary.unknownClusterCount--
  }
}
