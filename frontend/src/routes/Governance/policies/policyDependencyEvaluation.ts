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
  href?: string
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

function normalizeReference(
  dependency: PolicyDependency,
  source: DependencySource,
  sourcePolicyNamespace: string,
  location: DependencyResourceLocation,
  isReplica: boolean
): NormalizedDependencyReference {
  const { group } = groupAndVersion(dependency.apiVersion)
  const declaredNamespace = dependency.namespace
  let lookup: NormalizedDependencyReference['lookup']
  let dependencySourcePolicyNamespace: string | undefined

  if (group === POLICY_API_GROUP && dependency.kind === 'Policy' && dependency.apiVersion === POLICY_API_VERSION) {
    const namespaceInCanonicalName = dependency.name.includes('.')
      ? dependency.name.slice(0, dependency.name.indexOf('.'))
      : undefined
    const policyNamespace = declaredNamespace ?? namespaceInCanonicalName ?? sourcePolicyNamespace
    dependencySourcePolicyNamespace = policyNamespace
    const name = declaredNamespace
      ? isReplica && dependency.name.startsWith(`${declaredNamespace}.`)
        ? dependency.name
        : `${declaredNamespace}.${dependency.name}`
      : namespaceInCanonicalName
        ? dependency.name
        : `${policyNamespace}.${dependency.name}`
    lookup = {
      type: 'policy',
      clusterName: location.hubClusterName,
      namespace: location.managedClusterName,
      name,
    }
  } else if (
    group === POLICY_API_GROUP &&
    TEMPLATE_DEPENDENCY_VERSIONS.get(dependency.kind) === dependency.apiVersion.slice(POLICY_API_GROUP.length + 1)
  ) {
    lookup = {
      type: 'resource',
      clusterName: location.resourceClusterName,
      namespace: location.policyFrameworkNamespace ?? location.resourceNamespace,
      name: dependency.name,
    }
  } else {
    lookup = {
      type: 'unsupported',
      clusterName: '',
      namespace: '',
      name: dependency.name,
    }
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
    sourcePolicyNamespace: dependencySourcePolicyNamespace,
    lookup,
  }
}

function normalizeDependencyList(
  dependencies: PolicyDependency[],
  source: DependencySource,
  sourcePolicyNamespace: string,
  location: DependencyResourceLocation,
  isReplica: boolean
): NormalizedDependencyReference[] {
  const references = new Map<string, NormalizedDependencyReference>()
  for (const dependency of dependencies) {
    const reference = normalizeReference(dependency, source, sourcePolicyNamespace, location, isReplica)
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

  const declarations: Array<{ dependency: PolicyDependency; source: DependencySource }> = [
    ...(policy.spec.dependencies ?? []).map((dependency) => ({ dependency, source: 'root' as const })),
    ...(matchingTemplates[0].extraDependencies ?? []).map((dependency) => ({
      dependency,
      source: 'template' as const,
    })),
  ]

  const references = new Map<string, NormalizedDependencyReference>()
  for (const { dependency, source } of declarations) {
    const reference = normalizeReference(dependency, source, sourcePolicyNamespace, location, isReplica)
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
  const policyWide = normalizeDependencyList(
    policy.spec.dependencies ?? [],
    'root',
    sourcePolicyNamespace,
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
        references: normalizeDependencyList(dependencies, 'template', sourcePolicyNamespace, location, isReplica),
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
