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
}

export interface NormalizedDependencyReference {
  id: string
  apiVersion: string
  kind: string
  name: string
  declaredNamespace?: string
  required: PolicyDependency['compliance']
  sources: DependencySource[]
  lookup: {
    type: 'policy' | 'resource' | 'unsupported'
    clusterName: string
    namespace: string
    name: string
  }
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
  location: DependencyResourceLocation
): NormalizedDependencyReference {
  const { group } = groupAndVersion(dependency.apiVersion)
  const declaredNamespace = dependency.namespace
  let lookup: NormalizedDependencyReference['lookup']

  if (group === POLICY_API_GROUP && dependency.kind === 'Policy' && dependency.apiVersion === POLICY_API_VERSION) {
    const name = dependency.name.includes('.')
      ? dependency.name
      : `${declaredNamespace || sourcePolicyNamespace}.${dependency.name}`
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
      namespace: location.resourceNamespace,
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
    lookup,
  }
}

/**
 * Selects the shared root dependencies plus extraDependencies for the open template.
 * Returns undefined when the propagated Policy does not contain exactly one matching template.
 */
export function normalizePolicyTemplateDependencies(
  policy: Policy,
  sourcePolicyNamespace: string,
  template: PolicyTemplateIdentity,
  location: DependencyResourceLocation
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

  const references = new Map<string, NormalizedDependencyReference>()
  const declarations: Array<{ dependency: PolicyDependency; source: DependencySource }> = [
    ...(policy.spec.dependencies ?? []).map((dependency) => ({ dependency, source: 'root' as const })),
    ...(matchingTemplates[0].extraDependencies ?? []).map((dependency) => ({
      dependency,
      source: 'template' as const,
    })),
  ]

  for (const { dependency, source } of declarations) {
    const reference = normalizeReference(dependency, source, sourcePolicyNamespace, location)
    const existing = references.get(reference.id)
    if (existing) {
      if (!existing.sources.includes(source)) existing.sources.push(source)
    } else {
      references.set(reference.id, reference)
    }
  }

  return [...references.values()]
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
