/* Copyright Contributors to the Open Cluster Management project */
import type { Channel, HelmRelease, Subscription } from '~/resources'
import type { SearchResultItemsAndRelatedItemsQuery } from '~/routes/Search/search-sdk/search-sdk'

export interface ISourceType {
  type: string //ex: 'Policy' | 'Git' | 'Multiple'
  parentNs: string
  parentName: string
}

export interface DiscoveredPolicyItem {
  _uid: string
  _hubClusterResource: boolean
  kind: string
  apigroup: string
  apiversion: string
  cluster: string
  compliant?: string
  responseAction: string
  severity?: string
  _isExternal?: boolean
  annotation?: string
  created: string
  label?: string
  kind_plural: string
  // This is undefined on Gatekeeper constraints
  namespace?: string
  name: string
  disabled?: boolean
  // These are only for Operator policy
  deploymentAvailable?: boolean
  upgradeAvailable?: boolean
  // This is only for Gatekeeper constraints
  totalViolations?: number
  // Not from search-collector. Attached in grouping function
  source?: ISourceType
  // ValidatingAdmissionPolicyBinding
  policyName?: string
  _ownedByGatekeeper?: boolean
  validationActions?: string
  // Kyverno resources: ClusterPolicy, Policy (kyverno.io) and ValidatingPolicy, MutatingPolicy, etc. (policies.kyverno.io)
  validationFailureAction?: string
  _missingResources?: string
  _nonCompliantResources?: string
}

export interface DiscoveredPolicyTableItem {
  id: string
  name: string
  severity: string
  apigroup: string
  kind: string
  responseAction: string
  policies: DiscoveredPolicyItem[]
  source?: ISourceType
}

export interface DiscoveredPoliciesWorkerPayload {
  data: SearchResultItemsAndRelatedItemsQuery
  helmReleases: HelmRelease[]
  channels: Channel[]
  subscriptions: Subscription[]
}

export interface DiscoveredPoliciesResult {
  policyItems: DiscoveredPolicyTableItem[]
  relatedResources: unknown[]
  kyvernoPolicyReports: unknown[]
}
