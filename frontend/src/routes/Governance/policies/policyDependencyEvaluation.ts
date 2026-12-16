/* Copyright Contributors to the Open Cluster Management project */

import type { Policy, PolicyDependency } from '~/resources'

const POLICY_API_GROUP = 'policy.open-cluster-management.io'
const POLICY_API_VERSION = `${POLICY_API_GROUP}/v1`
const TEMPLATE_DEPENDENCY_VERSIONS = new Map([
  ['ConfigurationPolicy', 'v1'],
  ['OperatorPolicy', 'v1beta1'],
  ['CertificatePolicy', 'v1'],
])

export type DependencyEvaluationResult = 'met' | 'unmet' | 'missing' | 'unknown'
export type DependencyReadErrorKind = 'not-found' | 'forbidden' | 'unknown'
export type DependencySource = 'root' | 'template'

export interface PolicyTemplateIdentity {
  apiVersion: string
  kind: string
  name: string
}

export interface DependencyResourceLocation {
  managedClusterName: string
  hubClusterName: string
  resourceClusterName: string
  resourceNamespace: string
  /** Namespace where the policy framework stores policy resources, separate from the open template scope. */
  policyFrameworkNamespace?: string
}

export interface NormalizedDependencyReference {
  id: string
  apiVersion: string
  kind: string
  name: string
  declaredNamespace?: string
  /** Source Policy namespace used to resolve namespace-omitted dependencies declared by this Policy. */
  sourcePolicyNamespace?: string
  /** Policy whose dependency declaration produced this reference, used to preserve its breadcrumb. */
  ownerPolicyNamespace?: string
  ownerPolicyName?: string
  required: PolicyDependency['compliance']
  sources: DependencySource[]
  lookup: {
    type: 'policy' | 'resource' | 'unsupported'
    clusterName: string
    namespace: string
    name: string
  }
}

export interface PolicyTemplateDependencyGroup {
  id: string
  template: PolicyTemplateIdentity
  references: NormalizedDependencyReference[]
}

export interface PolicyDependencyBranches {
  policyWide: NormalizedDependencyReference[]
  templates: PolicyTemplateDependencyGroup[]
}

export interface DependencyEvaluation {
  reference: NormalizedDependencyReference
  observed?: string
  result: DependencyEvaluationResult
  severity?: string
}

function groupAndVersion(apiVersion: string): { group: string; version: string } {
  const slash = apiVersion.indexOf('/')
  return slash < 0
    ? { group: '', version: apiVersion }
    : { group: apiVersion.slice(0, slash), version: apiVersion.slice(slash + 1) }
}

function isCurrentTemplate(template: PolicyTemplateIdentity, candidate: PolicyTemplateIdentity): boolean {
  return (
    candidate.apiVersion === template.apiVersion && candidate.kind === template.kind && candidate.name === template.name
  )
}

function isPolicyDependency(dependency: PolicyDependency): boolean {
  return (
    dependency.kind === 'Policy' &&
    dependency.apiVersion === POLICY_API_VERSION &&
    groupAndVersion(dependency.apiVersion).group === POLICY_API_GROUP
  )
}

function getPolicyNamespaceFromName(name: string): string | undefined {
  const separator = name.indexOf('.')
  return separator < 0 ? undefined : name.slice(0, separator)
}

function getOwnerPolicyName(policy: Policy, sourcePolicyNamespace: string): string | undefined {
  const name = policy.metadata.name
  if (!name) return undefined

  const namespacePrefix = `${sourcePolicyNamespace}.`
  return name.startsWith(namespacePrefix) ? name.slice(namespacePrefix.length) : name
}

function getPolicyDependencyName(
  name: string,
  declaredNamespace: string | undefined,
  namespaceInName: string | undefined,
  policyNamespace: string,
  isReplica: boolean
): string {
  if (declaredNamespace) {
    const isCanonicalReplicaName = isReplica && name.startsWith(`${declaredNamespace}.`)
    if (isCanonicalReplicaName) return name
    return `${declaredNamespace}.${name}`
  }

  if (namespaceInName) return name
  return `${policyNamespace}.${name}`
}

function getPolicyDependencyLookup(
  dependency: PolicyDependency,
  sourcePolicyNamespace: string,
  location: DependencyResourceLocation,
  isReplica: boolean
): { lookup: NormalizedDependencyReference['lookup']; sourcePolicyNamespace: string } | undefined {
  if (!isPolicyDependency(dependency)) return undefined

  const declaredNamespace = dependency.namespace
  const namespaceInName = getPolicyNamespaceFromName(dependency.name)
  const policyNamespace = declaredNamespace ?? namespaceInName ?? sourcePolicyNamespace
  const name = getPolicyDependencyName(dependency.name, declaredNamespace, namespaceInName, policyNamespace, isReplica)

  return {
    sourcePolicyNamespace: policyNamespace,
    lookup: {
      type: 'policy',
      clusterName: location.hubClusterName,
      namespace: location.managedClusterName,
      name,
    },
  }
}

function getTemplateDependencyLookup(
  dependency: PolicyDependency,
  location: DependencyResourceLocation
): NormalizedDependencyReference['lookup'] | undefined {
  const { group, version } = groupAndVersion(dependency.apiVersion)
  const supportedVersion = TEMPLATE_DEPENDENCY_VERSIONS.get(dependency.kind)
  if (group !== POLICY_API_GROUP || supportedVersion !== version) return undefined

  return {
    type: 'resource',
    clusterName: location.resourceClusterName,
    namespace: location.policyFrameworkNamespace ?? location.resourceNamespace,
    name: dependency.name,
  }
}

function normalizeReference(
  dependency: PolicyDependency,
  source: DependencySource,
  sourcePolicyNamespace: string,
  ownerPolicyName: string | undefined,
  location: DependencyResourceLocation,
  isReplica: boolean
): NormalizedDependencyReference {
  const declaredNamespace = dependency.namespace
  const policyLookup = getPolicyDependencyLookup(dependency, sourcePolicyNamespace, location, isReplica)
  const templateLookup = getTemplateDependencyLookup(dependency, location)
  const lookup = policyLookup?.lookup ??
    templateLookup ?? {
      type: 'unsupported' as const,
      clusterName: '',
      namespace: '',
      name: dependency.name,
    }

  const id = JSON.stringify([
    dependency.apiVersion,
    dependency.kind,
    lookup.clusterName,
    lookup.namespace,
    lookup.name,
    dependency.compliance,
  ])

  return {
    id,
    apiVersion: dependency.apiVersion,
    kind: dependency.kind,
    name: dependency.name,
    declaredNamespace,
    required: dependency.compliance,
    sources: [source],
    sourcePolicyNamespace: policyLookup?.sourcePolicyNamespace,
    ownerPolicyNamespace: sourcePolicyNamespace,
    ownerPolicyName,
    lookup,
  }
}

function normalizeDependencyList(
  dependencies: PolicyDependency[],
  source: DependencySource,
  sourcePolicyNamespace: string,
  ownerPolicyName: string | undefined,
  location: DependencyResourceLocation,
  isReplica: boolean
): NormalizedDependencyReference[] {
  const references = new Map<string, NormalizedDependencyReference>()
  for (const dependency of dependencies) {
    const reference = normalizeReference(
      dependency,
      source,
      sourcePolicyNamespace,
      ownerPolicyName,
      location,
      isReplica
    )
    const existing = references.get(reference.id)
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source)
    } else {
      references.set(reference.id, reference)
    }
  }
  return [...references.values()]
}

/**
 * Selects the shared root dependencies plus extraDependencies for the open template.
 * Returns undefined when the propagated Policy does not contain exactly one matching template.
 */
export function normalizePolicyTemplateDependencies(
  policy: Policy,
  sourcePolicyNamespace: string,
  template: PolicyTemplateIdentity,
  location: DependencyResourceLocation,
  isReplica = false
): NormalizedDependencyReference[] | undefined {
  const matchingTemplates = (policy.spec['policy-templates'] ?? []).filter((candidate) => {
    const definition = candidate.objectDefinition
    return (
      definition?.apiVersion &&
      definition.kind &&
      definition.metadata?.name &&
      isCurrentTemplate(template, {
        apiVersion: definition.apiVersion,
        kind: definition.kind,
        name: definition.metadata.name,
      })
    )
  })

  if (matchingTemplates.length !== 1) return undefined
  const ownerPolicyName = getOwnerPolicyName(policy, sourcePolicyNamespace)

  const declarations: Array<{ dependency: PolicyDependency; source: DependencySource }> = [
    ...(policy.spec.dependencies ?? []).map((dependency) => ({ dependency, source: 'root' as const })),
    ...(matchingTemplates[0].extraDependencies ?? []).map((dependency) => ({
      dependency,
      source: 'template' as const,
    })),
  ]

  const references = new Map<string, NormalizedDependencyReference>()
  for (const { dependency, source } of declarations) {
    const reference = normalizeReference(
      dependency,
      source,
      sourcePolicyNamespace,
      ownerPolicyName,
      location,
      isReplica
    )
    const existing = references.get(reference.id)
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source)
    } else {
      references.set(reference.id, reference)
    }
  }
  return [...references.values()]
}

/**
 * Returns policy-wide dependencies and template-scoped extras separately so traversal does not
 * imply that one template's extraDependencies apply to every template in the Policy.
 */
export function normalizePolicyDependencyBranches(
  policy: Policy,
  sourcePolicyNamespace: string,
  location: DependencyResourceLocation,
  isReplica = false
): PolicyDependencyBranches {
  const ownerPolicyName = getOwnerPolicyName(policy, sourcePolicyNamespace)
  const policyWide = normalizeDependencyList(
    policy.spec.dependencies ?? [],
    'root',
    sourcePolicyNamespace,
    ownerPolicyName,
    location,
    isReplica
  )
  const templates = (policy.spec['policy-templates'] ?? []).flatMap((candidate, index) => {
    const definition = candidate.objectDefinition
    const dependencies = candidate.extraDependencies ?? []
    if (!definition?.apiVersion || !definition.kind || !definition.metadata?.name || dependencies.length === 0)
      return []

    const template = {
      apiVersion: definition.apiVersion,
      kind: definition.kind,
      name: definition.metadata.name,
    }
    return [
      {
        id: JSON.stringify([template.apiVersion, template.kind, template.name, index]),
        template,
        references: normalizeDependencyList(
          dependencies,
          'template',
          sourcePolicyNamespace,
          ownerPolicyName,
          location,
          isReplica
        ),
      },
    ]
  })

  return { policyWide, templates }
}

export function evaluateDependency(
  reference: NormalizedDependencyReference,
  observed?: string,
  errorKind?: DependencyReadErrorKind
): DependencyEvaluationResult {
  if (errorKind === 'not-found') return 'missing'
  if (
    errorKind ||
    reference.lookup.type === 'unsupported' ||
    !['Compliant', 'NonCompliant', 'Pending'].includes(observed ?? '')
  ) {
    return 'unknown'
  }
  return observed === reference.required ? 'met' : 'unmet'
}
