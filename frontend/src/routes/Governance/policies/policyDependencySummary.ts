/* Copyright Contributors to the Open Cluster Management project */

import type { Policy, PolicyDependency, PolicySet } from '~/resources'
import type { SearchInput } from '../../Search/search-sdk/search-sdk'

const policyGroup = 'policy.open-cluster-management.io'
const policyVersion = 'v1'
const policySetVersion = 'v1beta1'
const searchableKinds = new Set(['ConfigurationPolicy', 'CertificatePolicy', 'OperatorPolicy'])
const knownComplianceValues = new Set(['Compliant', 'NonCompliant', 'Pending'])
export const maxSearchQueriesPerRequest = 50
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
  resourceCluster?: string
  required: PolicyDependency['compliance']
}

interface Condition {
  invalid: boolean
  observations: Observation[]
}

interface PolicyPlan {
  conditions: Map<string, Condition>
  templateConditions: Map<string, Map<string, Condition>>
  templateScopeAliasesByCluster: Map<string, Map<string, string>>
  unavailableTemplates: Set<string>
  clusters: Set<string>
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

export function batchSearchQueries(searchQueries: readonly SearchInput[]): SearchInput[][] {
  const batches: SearchInput[][] = []
  for (let start = 0; start < searchQueries.length; start += maxSearchQueriesPerRequest) {
    batches.push(searchQueries.slice(start, start + maxSearchQueriesPerRequest))
  }
  return batches
}

type PolicyTemplate = NonNullable<Policy['spec']['policy-templates']>[number]

interface NormalizedRequirements {
  requirements: Requirement[]
  templateScopes: string[]
  templateOrder: string[]
  scopeValid: boolean
}

interface TemplateRequirementScope {
  index: number
  scopeKey: string
  apiVersion: string
  kind: string
  name: string
  isHubTemplatedName: boolean
  requirements: string[]
}

interface ReplicaTemplateScopeMatch {
  authoredScopeKey: string
  current: boolean
}

interface RequirementScope {
  template?: PolicyTemplate
  scopeKey: string
  valid: boolean
}

interface ScopeRequirements {
  requirements: Requirement[]
}

interface DependencyExpansion {
  dependencies: PolicyDependency[]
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

interface DependencyEvaluationContext {
  plan: DependencySummaryPlan
  searchIndex: SearchObservationIndex
  availableClusters?: ReadonlySet<string>
}

interface TemplateEvaluationContext extends DependencyEvaluationContext {
  requestedClusters: readonly string[]
}

interface SummarizePolicyOptions extends DependencyEvaluationContext {
  cluster?: string
  conditions?: Map<string, Condition>
  unavailable?: boolean
  observationsByCluster?: ReadonlyMap<Condition, ReadonlyMap<string, readonly Observation[]>>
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

export function policyTemplateScopeKey(apiVersion?: string, kind?: string, name?: string): string | undefined {
  return apiVersion && kind && name ? JSON.stringify([apiVersion, kind, name]) : undefined
}

function getTemplateScope(template: PolicyTemplate, index: number): { scopeKey: string; valid: boolean } {
  const { apiVersion, kind, metadata } = template.objectDefinition ?? {}
  const name = metadata?.name
  const scopeKey = policyTemplateScopeKey(apiVersion, kind, name)
  const valid = Boolean(apiVersion && kind && name)
  return {
    scopeKey: scopeKey ?? JSON.stringify(['invalid-template', index]),
    valid,
  }
}

function templateRequirementScopes(normalized: NormalizedRequirements): TemplateRequirementScope[] {
  const requirementsByScope = new Map<string, string[]>()
  for (const requirement of normalized.requirements) {
    const requirements = requirementsByScope.get(requirement.scopeKey) ?? []
    const signature = JSON.stringify([requirement.key, requirement.invalid, requirement.unresolved])
    if (!requirements.includes(signature)) requirements.push(signature)
    requirementsByScope.set(requirement.scopeKey, requirements)
  }

  return normalized.templateOrder.map((scopeKey, index) => {
    const [apiVersion, kind, name] = JSON.parse(scopeKey) as [string, string, string]
    const requirements = (requirementsByScope.get(scopeKey) ?? []).sort((left, right) => left.localeCompare(right))
    return {
      index,
      scopeKey,
      apiVersion,
      kind,
      name,
      isHubTemplatedName: /\{\{\s*hub\b[\s\S]*?\bhub\s*\}\}/.test(name),
      requirements,
    }
  })
}

function getReplicaTemplateScopeMapping(
  authored: NormalizedRequirements,
  propagated: NormalizedRequirements
): Map<string, ReplicaTemplateScopeMatch> {
  if (authored.templateScopes.includes('$policy') || propagated.templateScopes.includes('$policy')) {
    const signature = (normalized: NormalizedRequirements) =>
      [
        ...new Set(
          normalized.requirements.map((requirement) =>
            JSON.stringify([requirement.scopeKey, requirement.key, requirement.invalid, requirement.unresolved])
          )
        ),
      ].sort((left, right) => left.localeCompare(right))
    const mapping = new Map<string, ReplicaTemplateScopeMatch>()
    if (authored.templateScopes.includes('$policy') && propagated.templateScopes.includes('$policy')) {
      mapping.set('$policy', {
        authoredScopeKey: '$policy',
        current:
          JSON.stringify(authored.templateScopes) === JSON.stringify(propagated.templateScopes) &&
          JSON.stringify(signature(authored)) === JSON.stringify(signature(propagated)),
      })
    }
    return mapping
  }

  const authoredScopes = templateRequirementScopes(authored)
  const remainingPropagatedScopes = templateRequirementScopes(propagated)
  const scopeMapping = new Map<string, ReplicaTemplateScopeMatch>()

  const sameTemplateKind = (left: TemplateRequirementScope, right: TemplateRequirementScope) =>
    left.apiVersion === right.apiVersion && left.kind === right.kind
  const sameTemplateContent = (left: TemplateRequirementScope, right: TemplateRequirementScope) =>
    sameTemplateKind(left, right) && JSON.stringify(left.requirements) === JSON.stringify(right.requirements)

  const addMatch = (
    authoredScope: TemplateRequirementScope,
    propagatedScope: TemplateRequirementScope,
    current: boolean
  ) => {
    scopeMapping.set(propagatedScope.scopeKey, { authoredScopeKey: authoredScope.scopeKey, current })
    const index = remainingPropagatedScopes.findIndex(({ scopeKey }) => scopeKey === propagatedScope.scopeKey)
    if (index >= 0) remainingPropagatedScopes.splice(index, 1)
  }

  // Static names remain exact-match only, including when template positions change.
  for (const authoredScope of authoredScopes.filter(({ isHubTemplatedName }) => !isHubTemplatedName)) {
    const candidates = remainingPropagatedScopes.filter(
      (propagatedScope) =>
        sameTemplateKind(authoredScope, propagatedScope) && authoredScope.name === propagatedScope.name
    )
    if (candidates.length === 1) {
      const [propagatedScope] = candidates
      addMatch(authoredScope, propagatedScope, sameTemplateContent(authoredScope, propagatedScope))
    }
  }

  // The propagator retains the ordered policy-template list. Position and GVK identify a hub-templated
  // template across name rendering and requirement edits; content only indicates whether the replica is current.
  if (authored.templateOrder.length === propagated.templateOrder.length) {
    for (const authoredScope of authoredScopes.filter(({ isHubTemplatedName }) => isHubTemplatedName)) {
      const propagatedScope = remainingPropagatedScopes.find(
        (candidate) => candidate.index === authoredScope.index && sameTemplateKind(authoredScope, candidate)
      )
      if (propagatedScope) {
        addMatch(authoredScope, propagatedScope, sameTemplateContent(authoredScope, propagatedScope))
      }
    }
  }

  return scopeMapping
}

function getRequirementScopes(policy: Policy): {
  sourceNamespace: string
  scopes: RequirementScope[]
  templateScopes: string[]
  templateOrder: string[]
  scopeValid: boolean
} {
  const sourceNamespace = policy.metadata.namespace ?? ''
  const templates = policy.spec['policy-templates'] ?? []
  const scopes: RequirementScope[] = templates.map((template, index) => ({
    template,
    ...getTemplateScope(template, index),
  }))
  if (scopes.length === 0) scopes.push({ template: undefined, scopeKey: '$policy', valid: true })
  const templateOrder = scopes.map(({ scopeKey }) => scopeKey)
  const templateScopes = [...templateOrder].sort((left, right) => left.localeCompare(right))
  const scopeValid = scopes.every(({ valid }) => valid) && new Set(templateScopes).size === templateScopes.length
  return { sourceNamespace, scopes, templateScopes, templateOrder, scopeValid }
}

function expandDependency(
  dependency: PolicyDependency,
  sourceNamespace: string,
  policySets: Map<string, PolicySet>
): DependencyExpansion {
  const { group, version } = groupVersion(dependency.apiVersion ?? '')
  if (group !== policyGroup || version !== policySetVersion || dependency.kind !== 'PolicySet') {
    return { dependencies: [dependency] }
  }

  const namespace = dependency.namespace || sourceNamespace
  const policySet = policySets.get(`${namespace}/${dependency.name}`)
  if (!policySet) return { dependencies: [dependency] }

  const expandedDependencies: PolicyDependency[] = policySet.spec.policies.map((name) => ({
    apiVersion: `${policyGroup}/${policyVersion}`,
    kind: 'Policy',
    name: `${namespace}.${name}`,
    compliance: dependency.compliance,
  }))
  return { dependencies: expandedDependencies }
}

function normalizeDependencyName(
  item: PolicyDependency,
  group: string,
  sourceNamespace: string,
  isReplica: boolean
): string {
  if (group !== policyGroup || item.kind !== 'Policy') return item.name
  if (item.namespace) {
    const prefix = `${item.namespace}.`
    return isReplica && item.name.startsWith(prefix) ? item.name : `${prefix}${item.name}`
  }
  if (item.name.includes('.')) return item.name
  return `${sourceNamespace}.${item.name}`
}

function normalizeDependencyNamespace(item: PolicyDependency, group: string): string {
  if (group === policyGroup && item.kind.endsWith('Policy')) return ''
  return item.namespace ?? ''
}

function createRequirement(
  item: PolicyDependency,
  scopeKey: string,
  sourceNamespace: string,
  isReplica: boolean
): Requirement {
  const { group, version } = groupVersion(item.apiVersion ?? '')
  const name = normalizeDependencyName(item, group, sourceNamespace, isReplica)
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
  policySets: Map<string, PolicySet>,
  isReplica: boolean
): ScopeRequirements {
  const dependencies = [...rootDependencies, ...(scope.template?.extraDependencies ?? [])]
  const requirements: Requirement[] = []
  const seen = new Map<string, PolicyDependency['compliance']>()
  const conflicts = new Set<string>()

  for (const dependency of dependencies) {
    const expansion = expandDependency(dependency, sourceNamespace, policySets)
    for (const item of expansion.dependencies) {
      const requirement = createRequirement(item, scope.scopeKey, sourceNamespace, isReplica)
      const conflict = seen.has(requirement.resourceKey) && seen.get(requirement.resourceKey) !== requirement.required
      if (conflict) conflicts.add(requirement.resourceKey)
      seen.set(requirement.resourceKey, requirement.required)
      requirements.push(requirement)
    }
  }

  for (const requirement of requirements) {
    requirement.invalid ||= conflicts.has(requirement.resourceKey)
  }
  return { requirements }
}

function normalizedRequirements(
  policy: Policy,
  policySets: Map<string, PolicySet>,
  isReplica = false
): NormalizedRequirements {
  const { sourceNamespace, scopes, templateScopes, templateOrder, scopeValid } = getRequirementScopes(policy)
  const rootDependencies = policy.spec.dependencies ?? []
  const requirements: Requirement[] = []

  for (const scope of scopes) {
    const scopeRequirements = normalizeScopeRequirements(
      scope,
      rootDependencies,
      sourceNamespace,
      policySets,
      isReplica
    )
    requirements.push(...scopeRequirements.requirements)
  }

  return { requirements, templateScopes, templateOrder, scopeValid }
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

function isPolicyRequirement(requirement: Requirement): boolean {
  return requirement.group === policyGroup && requirement.version === policyVersion && requirement.kind === 'Policy'
}

function isSearchableRequirement(requirement: Requirement): boolean {
  return requirement.group === policyGroup && searchableKinds.has(requirement.kind)
}

function getOrCreateCondition(conditions: Map<string, Condition>, requirement: Requirement): Condition {
  let condition = conditions.get(requirement.key)
  if (!condition) {
    condition = { invalid: requirement.invalid, observations: [] }
    conditions.set(requirement.key, condition)
  }
  condition.invalid ||= requirement.invalid
  return condition
}

function createUnknownObservation(cluster: string, required: Requirement['required']): Observation {
  return { type: 'unknown', cluster, required }
}

function appendPolicyObservation(
  requirement: Requirement,
  cluster: string,
  replicas: Map<string, Policy>
): Observation {
  const observed = replicas.get(`${cluster}/${requirement.name}`)
  return {
    type: observed ? 'policy' : 'unknown',
    key: observed?.status?.compliant,
    cluster,
    required: requirement.required,
  }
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
  requirement: Requirement,
  cluster: string,
  hostedClusters: Map<string, { cluster: string; namespace: string }>,
  groups: Map<string, SearchQueryGroup>
): Observation {
  const location = hostedClusters.get(cluster) ?? { cluster, namespace: cluster }
  const target = searchKey(
    requirement.group,
    requirement.version,
    requirement.kind,
    location.cluster,
    location.namespace,
    requirement.name
  )
  const observation: Observation = {
    type: 'search',
    key: target,
    cluster,
    resourceCluster: location.cluster,
    required: requirement.required,
  }
  getOrCreateSearchQueryGroup(requirement, location, groups).names.add(requirement.name)
  return observation
}

function createRequirementObservation(
  requirement: Requirement,
  cluster: string,
  replicaCurrent: boolean,
  context: DependencyPlanContext
): Observation {
  if (!cluster || !replicaCurrent || requirement.unresolved || requirement.invalid) {
    return createUnknownObservation(cluster, requirement.required)
  }

  if (isPolicyRequirement(requirement)) {
    return appendPolicyObservation(requirement, cluster, context.replicas)
  }
  if (!isSearchableRequirement(requirement)) {
    return createUnknownObservation(cluster, requirement.required)
  }
  return appendSearchObservation(requirement, cluster, context.hostedClusters, context.searchGroups)
}

function appendClusterRequirements(
  plan: PolicyPlan,
  requirements: Requirement[],
  cluster: string,
  noEvaluation: boolean,
  currentScopes: ReadonlySet<string>,
  context: DependencyPlanContext
): void {
  if (cluster) plan.clusters.add(cluster)
  for (const requirement of requirements) {
    const condition = getOrCreateCondition(plan.conditions, requirement)
    const templateConditions = plan.templateConditions.get(requirement.scopeKey)
    if (!templateConditions) continue
    const templateCondition = getOrCreateCondition(templateConditions, requirement)
    if (requirement.unresolved) plan.unavailableTemplates.add(requirement.scopeKey)
    if (noEvaluation) continue
    const observation = createRequirementObservation(
      requirement,
      cluster,
      currentScopes.has(requirement.scopeKey),
      context
    )
    condition.observations.push(observation)
    templateCondition.observations.push(observation)
  }
}

function getEffectiveRequirements(
  authored: NormalizedRequirements,
  propagated: NormalizedRequirements | undefined,
  scopeMapping: Map<string, ReplicaTemplateScopeMatch>
): { requirements: Requirement[]; currentScopes: Set<string>; unresolved: boolean } {
  if (!propagated) {
    return {
      requirements: authored.requirements,
      currentScopes: new Set(),
      unresolved: authored.requirements.some(({ unresolved }) => unresolved),
    }
  }

  const requirements: Requirement[] = []
  const currentScopes = new Set<string>()
  const matchedAuthoredScopes = new Set<string>()
  for (const [propagatedScopeKey, match] of scopeMapping) {
    matchedAuthoredScopes.add(match.authoredScopeKey)
    if (match.current) {
      currentScopes.add(match.authoredScopeKey)
      requirements.push(
        ...propagated.requirements
          .filter(({ scopeKey }) => scopeKey === propagatedScopeKey)
          .map((requirement) => ({ ...requirement, scopeKey: match.authoredScopeKey }))
      )
    } else {
      requirements.push(...authored.requirements.filter(({ scopeKey }) => scopeKey === match.authoredScopeKey))
    }
  }

  for (const scopeKey of authored.templateScopes) {
    if (!matchedAuthoredScopes.has(scopeKey)) {
      requirements.push(...authored.requirements.filter((requirement) => requirement.scopeKey === scopeKey))
    }
  }

  return { requirements, currentScopes, unresolved: requirements.some(({ unresolved }) => unresolved) }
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
  const propagated = replica ? normalizedRequirements(replica, context.policySets, true) : undefined
  const scopeMapping =
    propagated && authored.scopeValid && propagated.scopeValid
      ? getReplicaTemplateScopeMapping(authored, propagated)
      : new Map<string, ReplicaTemplateScopeMatch>()
  if (scopeMapping && cluster) {
    const aliases = plan.templateScopeAliasesByCluster.get(cluster) ?? new Map<string, string>()
    for (const [propagatedScope, match] of scopeMapping) {
      if (propagatedScope !== match.authoredScopeKey) aliases.set(propagatedScope, match.authoredScopeKey)
    }
    if (aliases.size > 0) plan.templateScopeAliasesByCluster.set(cluster, aliases)
  }
  const effective = getEffectiveRequirements(authored, propagated, scopeMapping)
  plan.unavailable ||= effective.unresolved
  appendClusterRequirements(plan, effective.requirements, cluster, noEvaluation, effective.currentScopes, context)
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
  const authored = normalizedRequirements(policy, context.policySets)
  const plan: PolicyPlan = {
    conditions: new Map(),
    templateConditions: new Map(authored.templateScopes.map((scopeKey) => [scopeKey, new Map()])),
    templateScopeAliasesByCluster: new Map(),
    unavailableTemplates: new Set(),
    clusters: new Set(),
    notEvaluated: false,
    unavailable: false,
  }
  if (getPolicyDependencies(policy).length === 0) return plan

  const evaluation = getPolicyEvaluationState(policy)
  plan.notEvaluated = evaluation.noEvaluation
  for (const cluster of evaluation.clusters) {
    addPolicyCluster(policy, plan, authored, cluster, evaluation.noEvaluation, context)
  }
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
  for (let start = 0; start < names.length; start += maxNamesPerQuery) {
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
  if (!availableClusters) return false
  const clusters =
    observation.type === 'search' ? [observation.cluster, observation.resourceCluster] : [observation.cluster]
  return clusters.some((cluster) => Boolean(cluster && !availableClusters.has(cluster)))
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
    if (actual === undefined || actual === null || !knownComplianceValues.has(actual)) unknown = true
    else if (actual !== observation.required) mismatch = true
  }
  if (mismatch) return 'notMet'
  if (unknown) return 'unknown'
  return 'met'
}

function createSummary(
  policy: PolicyPlan,
  conditions: Map<string, Condition> = policy.conditions,
  unavailable = policy.unavailable
): DependencySummary {
  return {
    total: conditions.size,
    met: 0,
    notMet: 0,
    unknown: 0,
    invalid: 0,
    notEvaluated: policy.notEvaluated,
    unavailable,
  }
}

function summarizePolicy(policy: PolicyPlan, options: SummarizePolicyOptions): DependencySummary {
  const {
    plan,
    searchIndex,
    availableClusters,
    cluster,
    conditions = policy.conditions,
    unavailable = policy.unavailable,
    observationsByCluster,
  } = options
  const summary = createSummary(policy, conditions, unavailable)
  if (!summary.notEvaluated) {
    for (const condition of conditions.values()) {
      const scopedCondition = cluster
        ? {
            ...condition,
            observations: [...(observationsByCluster?.get(condition)?.get(cluster) ?? [])],
          }
        : condition
      const outcome = evaluateCondition(scopedCondition, plan, searchIndex, availableClusters)
      summary[outcome]++
    }
  }
  return summary
}

type ObservationsByCluster = Map<Condition, Map<string, Observation[]>>

function addObservationToClusterIndex(
  observationsByCluster: ObservationsByCluster,
  condition: Condition,
  observation: Observation
): void {
  if (!observation.cluster) return
  const clusterObservations = observationsByCluster.get(condition) ?? new Map<string, Observation[]>()
  const observations = clusterObservations.get(observation.cluster) ?? []
  observations.push(observation)
  clusterObservations.set(observation.cluster, observations)
  observationsByCluster.set(condition, clusterObservations)
}

function indexTemplateObservationsByCluster(policy: PolicyPlan): ObservationsByCluster {
  const observationsByCluster: ObservationsByCluster = new Map()
  for (const conditions of policy.templateConditions.values()) {
    for (const condition of conditions.values()) {
      for (const observation of condition.observations) {
        addObservationToClusterIndex(observationsByCluster, condition, observation)
      }
    }
  }
  return observationsByCluster
}

function summarizeTemplateConditionsForCluster(
  policy: PolicyPlan,
  context: DependencyEvaluationContext,
  cluster: string,
  observationsByCluster: ObservationsByCluster
): Map<string, DependencySummary> {
  const templateSummaries = new Map<string, DependencySummary>()
  for (const [scopeKey, conditions] of policy.templateConditions) {
    templateSummaries.set(
      scopeKey,
      summarizePolicy(policy, {
        ...context,
        cluster,
        conditions,
        unavailable: policy.unavailableTemplates.has(scopeKey),
        observationsByCluster,
      })
    )
  }
  for (const [propagatedScope, authoredScope] of policy.templateScopeAliasesByCluster.get(cluster) ?? []) {
    const summary = templateSummaries.get(authoredScope)
    if (summary) templateSummaries.set(propagatedScope, summary)
  }
  return templateSummaries
}

function summarizePolicyByClusterAndTemplate(
  policy: PolicyPlan,
  context: TemplateEvaluationContext
): Map<string, Map<string, DependencySummary>> {
  const observationsByCluster = indexTemplateObservationsByCluster(policy)
  const clusterNames = new Set([...policy.clusters, ...context.requestedClusters])
  const clusterSummaries = new Map<string, Map<string, DependencySummary>>()
  for (const cluster of clusterNames) {
    clusterSummaries.set(
      cluster,
      summarizeTemplateConditionsForCluster(policy, context, cluster, observationsByCluster)
    )
  }
  return clusterSummaries
}

export function summarizeDependencyPlan(
  plan: DependencySummaryPlan,
  searchResults?: readonly (readonly (SearchObservation | null | undefined)[] | null | undefined)[],
  availableClusters?: ReadonlySet<string>
): Map<string, DependencySummary> {
  const searchIndex = indexSearchObservations(plan, searchResults)
  const summaries = new Map<string, DependencySummary>()
  const context = { plan, searchIndex, availableClusters }
  for (const [key, policy] of plan.policies) {
    summaries.set(key, summarizePolicy(policy, context))
  }
  return summaries
}

export function summarizeDependencyPlanByClusterAndTemplate(
  plan: DependencySummaryPlan,
  searchResults?: readonly (readonly (SearchObservation | null | undefined)[] | null | undefined)[],
  availableClusters?: ReadonlySet<string>,
  requestedClusters: readonly string[] = []
): Map<string, Map<string, Map<string, DependencySummary>>> {
  const searchIndex = indexSearchObservations(plan, searchResults)
  const summaries = new Map<string, Map<string, Map<string, DependencySummary>>>()
  const context: TemplateEvaluationContext = { plan, searchIndex, availableClusters, requestedClusters }
  for (const [key, policy] of plan.policies) {
    summaries.set(key, summarizePolicyByClusterAndTemplate(policy, context))
  }
  return summaries
}
