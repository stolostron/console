/* Copyright Contributors to the Open Cluster Management project */

import type { Policy, PolicyDependency, PolicySet } from '~/resources'
import type { SearchInput } from '../../Search/search-sdk/search-sdk'

const policyGroup = 'policy.open-cluster-management.io'
const policyVersion = 'v1'
const policySetVersion = 'v1beta1'
const searchableKinds = new Set(['ConfigurationPolicy', 'CertificatePolicy', 'OperatorPolicy'])
const maxSearchQueries = 50
const maxNamesPerQuery = 100

export interface DependencySummary {
  total: number
  met: number
  notMet: number
  unknown: number
  invalid: number
  notEvaluated: boolean
  unavailable: boolean
}

interface Requirement {
  scopeKey: string
  key: string
  resourceKey: string
  group: string
  version: string
  kind: string
  name: string
  namespace: string
  required: PolicyDependency['compliance']
  invalid: boolean
  unresolved: boolean
}

interface Observation {
  type: 'policy' | 'search' | 'unknown'
  key?: string
  cluster?: string
  required: PolicyDependency['compliance']
}

interface Condition {
  invalid: boolean
  observations: Observation[]
}

interface PolicyPlan {
  conditions: Map<string, Condition>
  notEvaluated: boolean
  unavailable: boolean
}

export interface DependencySummaryPlan {
  policies: Map<string, PolicyPlan>
  searchQueries: SearchInput[]
  searchTargets: Map<string, number>
}

export interface SearchObservation {
  apigroup?: string
  apiversion?: string
  kind?: string
  cluster?: string
  namespace?: string
  name?: string
  compliant?: string
}

type PolicyTemplate = NonNullable<Policy['spec']['policy-templates']>[number]

interface NormalizedRequirements {
  requirements: Requirement[]
  unresolved: boolean
  templateScopes: string[]
  scopeValid: boolean
}

interface RequirementScope {
  template?: PolicyTemplate
  scopeKey: string
  valid: boolean
}

interface ScopeRequirements {
  requirements: Requirement[]
  unresolved: boolean
}

interface DependencyExpansion {
  dependencies: PolicyDependency[]
  unresolved: boolean
}

interface SearchQueryGroup {
  group: string
  version: string
  kind: string
  cluster: string
  namespace: string
  names: Set<string>
}

interface DependencyPlanContext {
  policySets: Map<string, PolicySet>
  replicas: Map<string, Policy>
  hostedClusters: Map<string, { cluster: string; namespace: string }>
  searchGroups: Map<string, SearchQueryGroup>
}

interface SearchObservationIndex {
  byTarget: Map<string, string | null>
  incompleteQueryIndexes: Set<number>
}

type DependencyOutcome = 'met' | 'notMet' | 'unknown' | 'invalid'

export function policyKey(policy: Policy): string {
  return `${policy.metadata.namespace ?? ''}/${policy.metadata.name ?? ''}`
}

function groupVersion(apiVersion: string): { group: string; version: string } {
  const slash = apiVersion.indexOf('/')
  return slash < 0
    ? { group: '', version: apiVersion }
    : { group: apiVersion.slice(0, slash), version: apiVersion.slice(slash + 1) }
}

function getTemplateScope(template: PolicyTemplate, index: number): { scopeKey: string; valid: boolean } {
  const apiVersion = template.objectDefinition?.apiVersion
  const kind = template.objectDefinition?.kind
  const name = template.objectDefinition?.metadata?.name
  const valid = Boolean(apiVersion && kind && name)
  return {
    scopeKey: valid ? JSON.stringify([apiVersion, kind, name]) : JSON.stringify(['invalid-template', index]),
    valid,
  }
}

function scopedRequirementSignature(normalized: NormalizedRequirements): string[] {
  const signatures = new Set(
    normalized.requirements.map((requirement) =>
      JSON.stringify([requirement.scopeKey, requirement.key, requirement.invalid, requirement.unresolved])
    )
  )
  return [...signatures].sort((left, right) => left.localeCompare(right))
}

function getRequirementScopes(policy: Policy): {
  sourceNamespace: string
  scopes: RequirementScope[]
  templateScopes: string[]
  scopeValid: boolean
} {
  const sourceNamespace = policy.metadata.namespace ?? ''
  const templates = policy.spec['policy-templates'] ?? []
  const scopes: RequirementScope[] = templates.map((template, index) => ({
    template,
    ...getTemplateScope(template, index),
  }))
  if (scopes.length === 0) scopes.push({ template: undefined, scopeKey: '$policy', valid: true })
  const templateScopes = scopes.map(({ scopeKey }) => scopeKey).sort((left, right) => left.localeCompare(right))
  const scopeValid = scopes.every(({ valid }) => valid) && new Set(templateScopes).size === templateScopes.length
  return { sourceNamespace, scopes, templateScopes, scopeValid }
}

function expandDependency(
  dependency: PolicyDependency,
  sourceNamespace: string,
  policySets: Map<string, PolicySet>
): DependencyExpansion {
  const { group, version } = groupVersion(dependency.apiVersion ?? '')
  if (group !== policyGroup || version !== policySetVersion || dependency.kind !== 'PolicySet') {
    return { dependencies: [dependency], unresolved: false }
  }

  const namespace = dependency.namespace || sourceNamespace
  const policySet = policySets.get(`${namespace}/${dependency.name}`)
  if (!policySet) return { dependencies: [dependency], unresolved: true }

  const expandedDependencies: PolicyDependency[] = policySet.spec.policies.map((name) => ({
    apiVersion: `${policyGroup}/${policyVersion}`,
    kind: 'Policy',
    name: `${namespace}.${name}`,
    compliance: dependency.compliance,
  }))
  return { dependencies: expandedDependencies, unresolved: false }
}

function normalizeDependencyName(item: PolicyDependency, group: string, sourceNamespace: string): string {
  if (group !== policyGroup || item.kind !== 'Policy') return item.name
  if (item.namespace) return `${item.namespace}.${item.name}`
  if (item.name.includes('.')) return item.name
  return `${sourceNamespace}.${item.name}`
}

function normalizeDependencyNamespace(item: PolicyDependency, group: string): string {
  if (group === policyGroup && item.kind.endsWith('Policy')) return ''
  return item.namespace ?? ''
}

function createRequirement(item: PolicyDependency, scopeKey: string, sourceNamespace: string): Requirement {
  const { group, version } = groupVersion(item.apiVersion ?? '')
  const name = normalizeDependencyName(item, group, sourceNamespace)
  // ACM policy kinds are evaluated in the target cluster namespace, regardless of the authored namespace.
  const namespace = normalizeDependencyNamespace(item, group)
  const resourceKey = JSON.stringify([group, version, item.kind, namespace, name])
  return {
    scopeKey,
    key: JSON.stringify([resourceKey, item.compliance]),
    resourceKey,
    group,
    version,
    kind: item.kind,
    name,
    namespace,
    required: item.compliance,
    invalid: !version || !item.kind || !name || !item.compliance,
    unresolved: item.kind === 'PolicySet',
  }
}

function normalizeScopeRequirements(
  scope: RequirementScope,
  rootDependencies: PolicyDependency[],
  sourceNamespace: string,
  policySets: Map<string, PolicySet>
): ScopeRequirements {
  const dependencies = [...rootDependencies, ...(scope.template?.extraDependencies ?? [])]
  const requirements: Requirement[] = []
  const seen = new Map<string, PolicyDependency['compliance']>()
  const conflicts = new Set<string>()
  let unresolved = false

  for (const dependency of dependencies) {
    const expansion = expandDependency(dependency, sourceNamespace, policySets)
    unresolved ||= expansion.unresolved
    for (const item of expansion.dependencies) {
      const requirement = createRequirement(item, scope.scopeKey, sourceNamespace)
      const conflict = seen.has(requirement.resourceKey) && seen.get(requirement.resourceKey) !== requirement.required
      if (conflict) conflicts.add(requirement.resourceKey)
      seen.set(requirement.resourceKey, requirement.required)
      requirements.push(requirement)
    }
  }

  for (const requirement of requirements) {
    requirement.invalid ||= conflicts.has(requirement.resourceKey)
  }
  return { requirements, unresolved }
}

function normalizedRequirements(policy: Policy, policySets: Map<string, PolicySet>): NormalizedRequirements {
  const { sourceNamespace, scopes, templateScopes, scopeValid } = getRequirementScopes(policy)
  const rootDependencies = policy.spec.dependencies ?? []
  const requirements: Requirement[] = []
  let unresolved = false

  for (const scope of scopes) {
    const scopeRequirements = normalizeScopeRequirements(scope, rootDependencies, sourceNamespace, policySets)
    requirements.push(...scopeRequirements.requirements)
    unresolved ||= scopeRequirements.unresolved
  }

  return { requirements, unresolved, templateScopes, scopeValid }
}

function selectedClusters(policy: Policy): string[] | undefined {
  if (!policy.status) return undefined
  const clusters = new Set<string>()
  for (const placement of policy.status.placement ?? []) {
    for (const decision of placement.decisions ?? []) {
      if (decision.clusterName && !placement.exclusions?.some((item) => item.clusterName === decision.clusterName)) {
        clusters.add(decision.clusterName)
      }
    }
  }
  if (policy.status.placement?.some((placement) => placement.decisions?.length)) return [...clusters]
  for (const status of policy.status.status ?? []) if (status.clustername) clusters.add(status.clustername)
  return [...clusters]
}

function searchKey(group: string, version: string, kind: string, cluster: string, namespace: string, name: string) {
  return JSON.stringify([group, version, kind, cluster, namespace, name])
}

function getPolicyDependencies(policy: Policy): PolicyDependency[] {
  return [
    ...(policy.spec.dependencies ?? []),
    ...(policy.spec['policy-templates'] ?? []).flatMap((template) => template.extraDependencies ?? []),
  ]
}

function indexPolicySets(policySets: PolicySet[]): Map<string, PolicySet> {
  return new Map(policySets.map((set) => [`${set.metadata.namespace}/${set.metadata.name}`, set]))
}

function indexPolicyReplicas(allPolicies: Policy[]): Map<string, Policy> {
  const replicas = new Map<string, Policy>()
  for (const policy of allPolicies) {
    const cluster = policy.metadata.labels?.['policy.open-cluster-management.io/cluster-name']
    if (cluster) replicas.set(`${cluster}/${policy.metadata.name}`, policy)
  }
  return replicas
}

function isReplicaCurrent(authored: NormalizedRequirements, propagated?: NormalizedRequirements): boolean {
  if (!propagated) return false
  if (!authored.scopeValid || !propagated.scopeValid || authored.unresolved || propagated.unresolved) return false
  const scopesMatch = JSON.stringify(authored.templateScopes) === JSON.stringify(propagated.templateScopes)
  const requirementsMatch =
    JSON.stringify(scopedRequirementSignature(authored)) === JSON.stringify(scopedRequirementSignature(propagated))
  return scopesMatch && requirementsMatch
}

function isPolicyRequirement(requirement: Requirement): boolean {
  return requirement.group === policyGroup && requirement.version === policyVersion && requirement.kind === 'Policy'
}

function isSearchableRequirement(requirement: Requirement): boolean {
  return requirement.group === policyGroup && searchableKinds.has(requirement.kind)
}

function getOrCreateCondition(plan: PolicyPlan, requirement: Requirement): Condition {
  let condition = plan.conditions.get(requirement.key)
  if (!condition) {
    condition = { invalid: requirement.invalid, observations: [] }
    plan.conditions.set(requirement.key, condition)
  }
  condition.invalid ||= requirement.invalid
  return condition
}

function appendUnknownObservation(condition: Condition, cluster: string, required: Requirement['required']): void {
  condition.observations.push({ type: 'unknown', cluster, required })
}

function appendPolicyObservation(
  condition: Condition,
  requirement: Requirement,
  cluster: string,
  replicas: Map<string, Policy>
): void {
  const observed = replicas.get(`${cluster}/${requirement.name}`)
  condition.observations.push({
    type: observed ? 'policy' : 'unknown',
    key: observed?.status?.compliant,
    cluster,
    required: requirement.required,
  })
}

function getSearchQueryGroupKey(requirement: Requirement, location: { cluster: string; namespace: string }): string {
  return JSON.stringify([
    requirement.group,
    requirement.version,
    requirement.kind,
    location.cluster,
    location.namespace,
  ])
}

function getOrCreateSearchQueryGroup(
  requirement: Requirement,
  location: { cluster: string; namespace: string },
  groups: Map<string, SearchQueryGroup>
): SearchQueryGroup {
  const key = getSearchQueryGroupKey(requirement, location)
  let group = groups.get(key)
  if (!group) {
    group = {
      group: requirement.group,
      version: requirement.version,
      kind: requirement.kind,
      cluster: location.cluster,
      namespace: location.namespace,
      names: new Set(),
    }
    groups.set(key, group)
  }
  return group
}

function appendSearchObservation(
  condition: Condition,
  requirement: Requirement,
  cluster: string,
  hostedClusters: Map<string, { cluster: string; namespace: string }>,
  groups: Map<string, SearchQueryGroup>
): void {
  const location = hostedClusters.get(cluster) ?? { cluster, namespace: cluster }
  const target = searchKey(
    requirement.group,
    requirement.version,
    requirement.kind,
    location.cluster,
    location.namespace,
    requirement.name
  )
  condition.observations.push({ type: 'search', key: target, cluster, required: requirement.required })
  getOrCreateSearchQueryGroup(requirement, location, groups).names.add(requirement.name)
}

function appendRequirementObservation(
  condition: Condition,
  requirement: Requirement,
  cluster: string,
  replicaCurrent: boolean,
  context: DependencyPlanContext
): void {
  if (!cluster || !replicaCurrent || requirement.unresolved || requirement.invalid) {
    appendUnknownObservation(condition, cluster, requirement.required)
    return
  }

  if (isPolicyRequirement(requirement)) {
    appendPolicyObservation(condition, requirement, cluster, context.replicas)
    return
  }
  if (!isSearchableRequirement(requirement)) {
    appendUnknownObservation(condition, cluster, requirement.required)
    return
  }
  appendSearchObservation(condition, requirement, cluster, context.hostedClusters, context.searchGroups)
}

function appendClusterRequirements(
  plan: PolicyPlan,
  requirements: Requirement[],
  cluster: string,
  noEvaluation: boolean,
  replicaCurrent: boolean,
  context: DependencyPlanContext
): void {
  for (const requirement of requirements) {
    const condition = getOrCreateCondition(plan, requirement)
    if (noEvaluation) continue
    appendRequirementObservation(condition, requirement, cluster, replicaCurrent, context)
  }
}

function addPolicyCluster(
  policy: Policy,
  plan: PolicyPlan,
  authored: NormalizedRequirements,
  cluster: string,
  noEvaluation: boolean,
  context: DependencyPlanContext
): void {
  const replicaKey = `${cluster}/${policy.metadata.namespace}.${policy.metadata.name}`
  const replica = cluster ? context.replicas.get(replicaKey) : undefined
  const propagated = replica ? normalizedRequirements(replica, context.policySets) : undefined
  const replicaCurrent = isReplicaCurrent(authored, propagated)
  const effective = replicaCurrent && propagated ? propagated : authored
  plan.unavailable ||= effective.unresolved
  appendClusterRequirements(plan, effective.requirements, cluster, noEvaluation, replicaCurrent, context)
}

function getPolicyEvaluationState(policy: Policy): { noEvaluation: boolean; clusters: string[] } {
  const selected = selectedClusters(policy)
  const noEvaluation = Boolean(
    policy.spec.disabled || selected?.length === 0 || policy.spec['policy-templates']?.length === 0
  )
  let clusters = selected ?? ['']
  if (noEvaluation) clusters = ['']
  return { noEvaluation, clusters }
}

function buildPolicyPlan(policy: Policy, context: DependencyPlanContext): PolicyPlan {
  const plan: PolicyPlan = { conditions: new Map(), notEvaluated: false, unavailable: false }
  if (getPolicyDependencies(policy).length === 0) return plan

  const evaluation = getPolicyEvaluationState(policy)
  plan.notEvaluated = evaluation.noEvaluation
  const authored = normalizedRequirements(policy, context.policySets)
  for (const cluster of evaluation.clusters) {
    addPolicyCluster(policy, plan, authored, cluster, evaluation.noEvaluation, context)
  }
  if (plan.conditions.size === 0) plan.unavailable = true
  return plan
}

function createSearchQuery(group: SearchQueryGroup, names: string[]): SearchInput {
  return {
    filters: [
      { property: 'apigroup', values: [group.group] },
      { property: 'apiversion', values: [group.version] },
      { property: 'kind', values: [group.kind] },
      { property: 'cluster', values: [group.cluster] },
      { property: 'namespace', values: [group.namespace] },
      { property: 'name', values: names },
    ],
    relatedKinds: ['$DO-NOT-RETURN'],
    limit: names.length + 1,
  }
}

function appendSearchQueriesForGroup(
  group: SearchQueryGroup,
  queries: SearchInput[],
  searchTargets: Map<string, number>
): void {
  const names = [...group.names].sort((left, right) => left.localeCompare(right))
  for (let start = 0; start < names.length && queries.length < maxSearchQueries; start += maxNamesPerQuery) {
    const batch = names.slice(start, start + maxNamesPerQuery)
    const queryIndex = queries.length
    queries.push(createSearchQuery(group, batch))
    for (const name of batch) {
      searchTargets.set(
        searchKey(group.group, group.version, group.kind, group.cluster, group.namespace, name),
        queryIndex
      )
    }
  }
}

function buildSearchQueries(
  searchGroups: Map<string, SearchQueryGroup>,
  searchTargets: Map<string, number>
): SearchInput[] {
  const queries: SearchInput[] = []
  for (const group of searchGroups.values()) appendSearchQueriesForGroup(group, queries, searchTargets)
  return queries
}

export function buildDependencySummaryPlan(
  sourcePolicies: Policy[],
  allPolicies: Policy[],
  policySets: PolicySet[],
  hostedClusters: Map<string, { cluster: string; namespace: string }>
): DependencySummaryPlan {
  const context: DependencyPlanContext = {
    policySets: indexPolicySets(policySets),
    replicas: indexPolicyReplicas(allPolicies),
    hostedClusters,
    searchGroups: new Map(),
  }
  const plans = new Map<string, PolicyPlan>()
  for (const policy of sourcePolicies) {
    plans.set(policyKey(policy), buildPolicyPlan(policy, context))
  }
  const searchTargets = new Map<string, number>()
  const searchQueries = buildSearchQueries(context.searchGroups, searchTargets)
  return { policies: plans, searchQueries, searchTargets }
}

function collectSearchItems(
  plan: DependencySummaryPlan,
  items: readonly (SearchObservation | null | undefined)[],
  observations: Map<string, string | null>
): void {
  for (const item of items) {
    if (!item?.apigroup) continue
    if (!item.apiversion || !item.kind || !item.cluster || !item.name) continue
    const key = searchKey(item.apigroup, item.apiversion, item.kind, item.cluster, item.namespace ?? '', item.name)
    if (!plan.searchTargets.has(key)) continue
    const duplicate = observations.has(key)
    observations.set(key, duplicate ? null : (item.compliant ?? null))
  }
}

function indexSearchObservations(
  plan: DependencySummaryPlan,
  searchResults?: readonly (readonly (SearchObservation | null | undefined)[] | null | undefined)[]
): SearchObservationIndex {
  const observations = new Map<string, string | null>()
  const incompleteQueryIndexes = new Set<number>()
  for (const [index, query] of plan.searchQueries.entries()) {
    const items = searchResults?.[index]
    if (!items || items.length >= (query.limit ?? 0)) {
      incompleteQueryIndexes.add(index)
      continue
    }
    collectSearchItems(plan, items, observations)
  }
  return { byTarget: observations, incompleteQueryIndexes }
}

function getObservedCompliance(
  observation: Observation,
  plan: DependencySummaryPlan,
  searchIndex: SearchObservationIndex
): string | null | undefined {
  if (observation.type === 'policy') return observation.key
  if (observation.type !== 'search' || !observation.key) return undefined
  const queryIndex = plan.searchTargets.get(observation.key)
  if (queryIndex === undefined || searchIndex.incompleteQueryIndexes.has(queryIndex)) return undefined
  return searchIndex.byTarget.get(observation.key)
}

function isObservationClusterUnavailable(observation: Observation, availableClusters?: ReadonlySet<string>): boolean {
  return Boolean(observation.cluster && availableClusters && !availableClusters.has(observation.cluster))
}

function evaluateCondition(
  condition: Condition,
  plan: DependencySummaryPlan,
  searchIndex: SearchObservationIndex,
  availableClusters?: ReadonlySet<string>
): DependencyOutcome {
  if (condition.invalid) return 'invalid'
  let mismatch = false
  let unknown = condition.observations.length === 0
  for (const observation of condition.observations) {
    if (isObservationClusterUnavailable(observation, availableClusters)) {
      unknown = true
      continue
    }
    const actual = getObservedCompliance(observation, plan, searchIndex)
    if (actual === undefined || actual === null || actual === '') unknown = true
    else if (actual !== observation.required) mismatch = true
  }
  if (mismatch) return 'notMet'
  if (unknown) return 'unknown'
  return 'met'
}

function createSummary(policy: PolicyPlan): DependencySummary {
  return {
    total: policy.conditions.size,
    met: 0,
    notMet: 0,
    unknown: 0,
    invalid: 0,
    notEvaluated: policy.notEvaluated,
    unavailable: policy.unavailable,
  }
}

function summarizePolicy(
  policy: PolicyPlan,
  plan: DependencySummaryPlan,
  searchIndex: SearchObservationIndex,
  availableClusters?: ReadonlySet<string>
): DependencySummary {
  const summary = createSummary(policy)
  if (!summary.notEvaluated) {
    for (const condition of policy.conditions.values()) {
      const outcome = evaluateCondition(condition, plan, searchIndex, availableClusters)
      summary[outcome]++
    }
  }
  return summary
}

export function summarizeDependencyPlan(
  plan: DependencySummaryPlan,
  searchResults?: readonly (readonly (SearchObservation | null | undefined)[] | null | undefined)[],
  availableClusters?: ReadonlySet<string>
): Map<string, DependencySummary> {
  const searchIndex = indexSearchObservations(plan, searchResults)
  const summaries = new Map<string, DependencySummary>()
  for (const [key, policy] of plan.policies) {
    summaries.set(key, summarizePolicy(policy, plan, searchIndex, availableClusters))
  }
  return summaries
}
