/* Copyright Contributors to the Open Cluster Management project */

import type { Policy, PolicyDependency, PolicySet } from '~/resources'
import {
  batchSearchQueries,
  buildDependencySummaryPlan,
  policyKey,
  policyTemplateScopeKey,
  summarizeDependencyPlan,
  summarizeDependencyPlanByClusterAndTemplate,
} from './policyDependencySummary'

const policyVersion = 'policy.open-cluster-management.io/v1'

function dependency(kind: string, name: string, compliance: PolicyDependency['compliance']): PolicyDependency {
  return { apiVersion: policyVersion, kind, name, compliance }
}

function root(dependencies: PolicyDependency[], clusters = ['east']): Policy {
  return {
    apiVersion: policyVersion,
    kind: 'Policy',
    metadata: { name: 'parent', namespace: 'policies' },
    spec: {
      disabled: false,
      dependencies,
      'policy-templates': [
        {
          objectDefinition: { apiVersion: policyVersion, kind: 'ConfigurationPolicy', metadata: { name: 'template' } },
        },
      ],
    },
    status: { status: clusters.map((clustername) => ({ clustername, clusternamespace: clustername })) },
  }
}

function replica(source: Policy, cluster: string): Policy {
  const qualifyPolicyReference = (dep: PolicyDependency) =>
    dep.kind === 'Policy' && !dep.namespace ? { ...dep, name: `policies.${dep.name}` } : dep
  return {
    ...source,
    metadata: {
      ...source.metadata,
      name: `${source.metadata.namespace}.${source.metadata.name}`,
      namespace: cluster,
      labels: { 'policy.open-cluster-management.io/cluster-name': cluster },
    },
    spec: {
      ...source.spec,
      dependencies: source.spec.dependencies?.map(qualifyPolicyReference),
      'policy-templates': source.spec['policy-templates']?.map((template) => ({
        ...template,
        objectDefinition: {
          ...template.objectDefinition,
          metadata: { ...template.objectDefinition.metadata },
        },
        extraDependencies: template.extraDependencies?.map(qualifyPolicyReference),
      })),
    },
    status: { compliant: 'Pending' },
  }
}

function policyReference(name: string, cluster: string, compliant: 'Compliant' | 'NonCompliant' | 'Pending'): Policy {
  return {
    ...replica(root([], [cluster]), cluster),
    metadata: {
      name: `policies.${name}`,
      namespace: cluster,
      labels: { 'policy.open-cluster-management.io/cluster-name': cluster },
    },
    status: { compliant },
  }
}

const noHosted = new Map<string, { cluster: string; namespace: string }>()

test('Search planning evaluates query groups beyond the per-request cap', () => {
  const clusters = Array.from({ length: 51 }, (_, index) => `cluster-${index}`)
  const source = root([dependency('ConfigurationPolicy', 'config-a', 'Compliant')], clusters)
  const plan = buildDependencySummaryPlan(
    [source],
    [source, ...clusters.map((cluster) => replica(source, cluster))],
    [],
    noHosted
  )
  const batches = batchSearchQueries(plan.searchQueries)
  const observations = plan.searchQueries.map((query) => {
    const value = (property: string) =>
      query.filters?.find((filter) => filter?.property === property)?.values?.[0] ?? ''
    return [
      {
        apigroup: value('apigroup'),
        apiversion: value('apiversion'),
        kind: value('kind'),
        cluster: value('cluster'),
        namespace: value('namespace'),
        name: value('name'),
        compliant: 'Compliant',
      },
    ]
  })
  const lastCluster = clusters.at(-1)!
  const template = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'template')!
  const summaries = summarizeDependencyPlanByClusterAndTemplate(plan, observations, new Set(clusters))

  expect(plan.searchQueries).toHaveLength(51)
  expect(batches.map((batch) => batch.length)).toEqual([50, 1])
  expect(summaries.get(policyKey(source))?.get(lastCluster)?.get(template)).toMatchObject({
    total: 1,
    met: 1,
    unknown: 0,
  })
})

test('counts required NonCompliant and Pending states against observed Policy copies', () => {
  const source = root([dependency('Policy', 'a', 'NonCompliant'), dependency('Policy', 'b', 'Pending')])
  const plan = buildDependencySummaryPlan(
    [source],
    [
      source,
      replica(source, 'east'),
      policyReference('a', 'east', 'NonCompliant'),
      policyReference('b', 'east', 'Pending'),
    ],
    [],
    noHosted
  )
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 2, met: 2, notMet: 0 })
  expect(plan.searchQueries).toHaveLength(0)
})

test('summarizes root and template dependencies separately for each template and cluster', () => {
  const source = root([dependency('Policy', 'prerequisite', 'Compliant')], ['east', 'west'])
  source.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: 'template-a' },
      },
      extraDependencies: [dependency('Policy', 'only-a', 'Compliant')],
    },
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: 'template-b' },
      },
      extraDependencies: [dependency('Policy', 'only-b', 'Compliant')],
    },
  ]
  const plan = buildDependencySummaryPlan(
    [source],
    [
      source,
      replica(source, 'east'),
      replica(source, 'west'),
      policyReference('prerequisite', 'east', 'Compliant'),
      policyReference('prerequisite', 'west', 'NonCompliant'),
      policyReference('only-a', 'east', 'NonCompliant'),
      policyReference('only-a', 'west', 'NonCompliant'),
      policyReference('only-b', 'east', 'Compliant'),
      policyReference('only-b', 'west', 'Compliant'),
    ],
    [],
    noHosted
  )

  const summaries = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, new Set(['east', 'west']))
  const clusterSummaries = summaries.get(policyKey(source))
  const templateA = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'template-a')
  const templateB = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'template-b')

  expect(clusterSummaries?.get('east')?.get(templateA!)).toMatchObject({ total: 2, met: 1, notMet: 1, unknown: 0 })
  expect(clusterSummaries?.get('east')?.get(templateB!)).toMatchObject({ total: 2, met: 2, notMet: 0, unknown: 0 })
  expect(clusterSummaries?.get('west')?.get(templateA!)).toMatchObject({ total: 2, met: 0, notMet: 2, unknown: 0 })
  expect(clusterSummaries?.get('west')?.get(templateB!)).toMatchObject({ total: 2, met: 1, notMet: 1, unknown: 0 })
})

test('cached Policy observations are unknown when the cluster is unavailable', () => {
  const source = root([dependency('Policy', 'a', 'Compliant')])
  const plan = buildDependencySummaryPlan(
    [source],
    [source, replica(source, 'east'), policyReference('a', 'east', 'Compliant')],
    [],
    noHosted
  )

  expect(summarizeDependencyPlan(plan, undefined, new Set()).get(policyKey(source))).toMatchObject({
    total: 1,
    met: 0,
    unknown: 1,
    notMet: 0,
  })
  expect(summarizeDependencyPlan(plan, undefined, new Set(['east'])).get(policyKey(source))).toMatchObject({
    total: 1,
    met: 1,
    unknown: 0,
  })
})

test('a mismatch on one cluster wins over an unreadable result on another', () => {
  const source = root([dependency('Policy', 'a', 'Compliant')], ['east', 'west'])
  const plan = buildDependencySummaryPlan(
    [source],
    [source, replica(source, 'east'), replica(source, 'west'), policyReference('a', 'east', 'NonCompliant')],
    [],
    noHosted
  )
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 1, notMet: 1, unknown: 0 })
})

test('a missing reference remains unknown, and no dependencies display as empty', () => {
  const source = root([dependency('Policy', 'missing', 'Compliant')])
  const empty = root([])
  empty.metadata.name = 'empty'
  const plan = buildDependencySummaryPlan([source, empty], [source, replica(source, 'east')], [], noHosted)
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 1, unknown: 1, notMet: 0 })
  expect(summarizeDependencyPlan(plan).get(policyKey(empty))).toMatchObject({ total: 0, unknown: 0 })
})

test('Search observations are matched by full identity and absence is unknown', () => {
  const source = root([dependency('ConfigurationPolicy', 'config-a', 'Compliant')])
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], noHosted)
  expect(plan.searchQueries).toHaveLength(1)
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 1, unknown: 1 })
  const good = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    kind: 'ConfigurationPolicy',
    cluster: 'east',
    namespace: 'east',
    name: 'config-a',
    compliant: 'Compliant',
  }
  expect(summarizeDependencyPlan(plan, [[good]]).get(policyKey(source))).toMatchObject({ met: 1, unknown: 0 })
  expect(summarizeDependencyPlan(plan, [[{ ...good, namespace: 'other' }]]).get(policyKey(source))).toMatchObject({
    met: 0,
    unknown: 1,
  })
  expect(summarizeDependencyPlan(plan, [[{ ...good, compliant: 'Pending' }]]).get(policyKey(source))).toMatchObject({
    notMet: 1,
  })
  expect(
    summarizeDependencyPlan(plan, [[{ ...good, compliant: 'UnknownCompliancy' }]]).get(policyKey(source))
  ).toMatchObject({
    met: 0,
    notMet: 0,
    unknown: 1,
  })
})

test('Search observations are unknown when the cluster is unavailable', () => {
  const source = root([dependency('ConfigurationPolicy', 'config-a', 'Compliant')])
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], noHosted)
  const observation = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    kind: 'ConfigurationPolicy',
    cluster: 'east',
    namespace: 'east',
    name: 'config-a',
    compliant: 'Compliant',
  }

  expect(summarizeDependencyPlan(plan, [[observation]], new Set()).get(policyKey(source))).toMatchObject({
    met: 0,
    unknown: 1,
  })
  expect(summarizeDependencyPlan(plan, [[observation]], new Set(['east'])).get(policyKey(source))).toMatchObject({
    met: 1,
    unknown: 0,
  })
})

test('null Search items are skipped while valid items in the same batch are retained', () => {
  const source = root([
    dependency('ConfigurationPolicy', 'config-a', 'Compliant'),
    dependency('ConfigurationPolicy', 'config-b', 'Compliant'),
  ])
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], noHosted)
  const observation = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    kind: 'ConfigurationPolicy',
    cluster: 'east',
    namespace: 'east',
    name: 'config-a',
    compliant: 'Compliant',
  }

  expect(summarizeDependencyPlan(plan, [[null, observation]], new Set(['east'])).get(policyKey(source))).toMatchObject({
    total: 2,
    met: 1,
    unknown: 1,
  })
  expect(summarizeDependencyPlan(plan, [[null]], new Set(['east'])).get(policyKey(source))).toMatchObject({
    total: 2,
    met: 0,
    unknown: 2,
  })
})

test('Search query names are sorted before batching', () => {
  const source = root([
    dependency('ConfigurationPolicy', 'config-b', 'Compliant'),
    dependency('ConfigurationPolicy', 'config-a', 'Compliant'),
  ])
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], noHosted)
  const nameFilter = plan.searchQueries[0].filters?.find((filter) => filter?.property === 'name')

  expect(nameFilter?.values).toEqual(['config-a', 'config-b'])
})

test('PolicySet expansion counts members, while an unresolved set is unavailable', () => {
  const source = root([
    { ...dependency('PolicySet', 'bundle', 'Compliant'), apiVersion: 'policy.open-cluster-management.io/v1beta1' },
  ])
  const set: PolicySet = {
    apiVersion: 'policy.open-cluster-management.io/v1beta1',
    kind: 'PolicySet',
    metadata: { name: 'bundle', namespace: 'policies' },
    spec: { description: '', policies: ['a', 'b'] },
  }
  const plan = buildDependencySummaryPlan([source], [source], [set], noHosted)
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 2, unknown: 2 })
  const emptySet = { ...set, spec: { ...set.spec, policies: [] } }
  const emptySetPlan = buildDependencySummaryPlan([source], [source], [emptySet], noHosted)
  expect(summarizeDependencyPlan(emptySetPlan).get(policyKey(source))).toMatchObject({
    total: 0,
    unavailable: false,
  })
  const templateScope = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'template')!
  expect(
    summarizeDependencyPlanByClusterAndTemplate(emptySetPlan, undefined, undefined, ['east'])
      .get(policyKey(source))
      ?.get('east')
      ?.get(templateScope)
  ).toMatchObject({ total: 0, unavailable: false })
  const unresolved = buildDependencySummaryPlan([source], [source], [], noHosted)
  expect(summarizeDependencyPlan(unresolved).get(policyKey(source))).toMatchObject({ unavailable: true })
})

test('disabled and unplaced policies are not evaluated', () => {
  const disabled = root([dependency('Policy', 'a', 'Compliant')])
  disabled.spec.disabled = true
  expect(
    summarizeDependencyPlan(buildDependencySummaryPlan([disabled], [disabled], [], noHosted)).get(policyKey(disabled))
  ).toMatchObject({
    total: 1,
    notEvaluated: true,
  })
  const unplaced = root([dependency('Policy', 'a', 'Compliant')], [])
  expect(
    summarizeDependencyPlan(buildDependencySummaryPlan([unplaced], [unplaced], [], noHosted)).get(policyKey(unplaced))
  ).toMatchObject({
    total: 1,
    notEvaluated: true,
  })
})

test('hosted mapping redirects lookup and requires both clusters to be available', () => {
  const source = root([
    {
      ...dependency('OperatorPolicy', 'operator-a', 'Compliant'),
      apiVersion: 'policy.open-cluster-management.io/v1beta1',
    },
  ])
  const hosted = new Map([['east', { cluster: 'host', namespace: 'east-hosted' }]])
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], hosted)
  const filters = plan.searchQueries[0].filters ?? []
  expect(filters).toContainEqual({ property: 'cluster', values: ['host'] })
  expect(filters).toContainEqual({ property: 'namespace', values: ['east-hosted'] })

  const hostedObservation = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1beta1',
    kind: 'OperatorPolicy',
    cluster: 'host',
    namespace: 'east-hosted',
    name: 'operator-a',
    compliant: 'Compliant',
  }
  expect(summarizeDependencyPlan(plan, [[hostedObservation]], new Set(['east'])).get(policyKey(source))).toMatchObject({
    met: 0,
    unknown: 1,
  })
  expect(summarizeDependencyPlan(plan, [[hostedObservation]], new Set(['host'])).get(policyKey(source))).toMatchObject({
    met: 0,
    unknown: 1,
  })
  expect(
    summarizeDependencyPlan(plan, [[hostedObservation]], new Set(['east', 'host'])).get(policyKey(source))
  ).toMatchObject({
    met: 1,
    unknown: 0,
  })
})

test('a stale propagated declaration does not make a newly authored prerequisite look met', () => {
  const old = root([dependency('Policy', 'old', 'Compliant')])
  const current = root([dependency('Policy', 'new', 'Compliant')])
  const plan = buildDependencySummaryPlan(
    [current],
    [current, replica(old, 'east'), policyReference('old', 'east', 'Compliant')],
    [],
    noHosted
  )
  expect(summarizeDependencyPlan(plan).get(policyKey(current))).toMatchObject({ total: 1, met: 0, unknown: 1 })
})

test('duplicate Search rows do not produce a healthy count', () => {
  const source = root([dependency('ConfigurationPolicy', 'a', 'Compliant')])
  const secondSource = root([dependency('ConfigurationPolicy', 'b', 'Compliant')])
  secondSource.metadata.name = 'second-parent'
  const plan = buildDependencySummaryPlan(
    [source, secondSource],
    [source, secondSource, replica(source, 'east'), replica(secondSource, 'east')],
    [],
    noHosted
  )
  const observation = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    kind: 'ConfigurationPolicy',
    cluster: 'east',
    namespace: 'east',
    name: 'a',
    compliant: 'Compliant',
  }
  expect(summarizeDependencyPlan(plan, [[observation, observation]]).get(policyKey(source))).toMatchObject({
    met: 0,
    unknown: 1,
  })
})

test('a saturated Search query invalidates distinct targets in that query', () => {
  const source = root([dependency('ConfigurationPolicy', 'a', 'Compliant')])
  const secondSource = root([dependency('ConfigurationPolicy', 'b', 'Compliant')])
  secondSource.metadata.name = 'second-parent'
  const plan = buildDependencySummaryPlan(
    [source, secondSource],
    [source, secondSource, replica(source, 'east'), replica(secondSource, 'east')],
    [],
    noHosted
  )
  const observation = (name: string) => ({
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    kind: 'ConfigurationPolicy',
    cluster: 'east',
    namespace: 'east',
    name,
    compliant: 'Compliant',
  })

  expect(
    summarizeDependencyPlan(plan, [[observation('a'), observation('b'), observation('b')]]).get(policyKey(source))
  ).toMatchObject({ met: 0, unknown: 1 })
  expect(summarizeDependencyPlan(plan, [[observation('a'), observation('b')]]).get(policyKey(source))).toMatchObject({
    met: 1,
    unknown: 0,
  })
})

test('hub-templated template summaries are available under the rendered per-cluster scope', () => {
  const templateName = '{{hub .ManagedClusterName hub}}-config'
  const source = root([dependency('ConfigurationPolicy', 'config-a', 'Compliant')])
  source.spec['policy-templates']![0].objectDefinition.metadata!.name = templateName
  const propagated = replica(source, 'east')
  propagated.spec['policy-templates']![0].objectDefinition.metadata!.name = 'east-config'
  expect(source.spec['policy-templates']![0].objectDefinition.metadata!.name).toBe(templateName)
  const plan = buildDependencySummaryPlan([source], [source, propagated], [], noHosted)
  const observation = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    kind: 'ConfigurationPolicy',
    cluster: 'east',
    namespace: 'east',
    name: 'config-a',
    compliant: 'Compliant',
  }

  expect(summarizeDependencyPlan(plan, [[observation]]).get(policyKey(source))).toMatchObject({
    total: 1,
    met: 1,
    unknown: 0,
  })
  const byClusterAndTemplate = summarizeDependencyPlanByClusterAndTemplate(plan, [[observation]], new Set(['east']), [
    'east',
  ])
  const renderedScope = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-config')!
  const authoredScope = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', templateName)!
  expect(byClusterAndTemplate.get(policyKey(source))?.get('east')?.get(renderedScope)).toMatchObject({
    total: 1,
    met: 1,
    unknown: 0,
  })
  expect(byClusterAndTemplate.get(policyKey(source))?.get('east')?.get(authoredScope)).toMatchObject({
    total: 1,
    met: 1,
    unknown: 0,
  })
})

test('keeps a rendered template summary alias when the replica dependency is stale', () => {
  const templateName = '{{hub .ManagedClusterName hub}}-config'
  const source = root([])
  source.spec['policy-templates'] = [
    {
      objectDefinition: { apiVersion: policyVersion, kind: 'ConfigurationPolicy', metadata: { name: templateName } },
      extraDependencies: [dependency('Policy', 'current', 'Compliant')],
    },
  ]
  const propagated = replica(source, 'east')
  propagated.spec['policy-templates']![0].objectDefinition.metadata!.name = 'east-config'
  propagated.spec['policy-templates']![0].extraDependencies = [dependency('Policy', 'old', 'Compliant')]

  const plan = buildDependencySummaryPlan([source], [source, propagated], [], noHosted)
  const renderedScope = policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-config')!
  const summary = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, undefined, ['east'])
    .get(policyKey(source))
    ?.get('east')
    ?.get(renderedScope)

  expect(summary).toMatchObject({ total: 1, unknown: 1, unavailable: false })
})

test('does not cross-match rendered templates when requirements swap before replicas update', () => {
  const source = root([])
  source.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: '{{hub .ManagedClusterName hub}}-a' },
      },
      extraDependencies: [dependency('Policy', 'current-a', 'Compliant')],
    },
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: '{{hub .ClusterName hub}}-b' },
      },
      extraDependencies: [dependency('Policy', 'current-b', 'NonCompliant')],
    },
  ]
  const propagated = replica(source, 'east')
  propagated.spec['policy-templates']![0].objectDefinition.metadata!.name = 'east-a'
  propagated.spec['policy-templates']![0].extraDependencies = [dependency('Policy', 'current-b', 'NonCompliant')]
  propagated.spec['policy-templates']![1].objectDefinition.metadata!.name = 'east-b'
  propagated.spec['policy-templates']![1].extraDependencies = [dependency('Policy', 'current-a', 'Compliant')]

  const plan = buildDependencySummaryPlan(
    [source],
    [
      source,
      propagated,
      policyReference('current-a', 'east', 'NonCompliant'),
      policyReference('current-b', 'east', 'Compliant'),
    ],
    [],
    noHosted
  )
  const summaries = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, undefined, ['east'])
    .get(policyKey(source))
    ?.get('east')

  expect(summaries?.get(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-a')!)).toMatchObject({
    total: 1,
    met: 0,
    unknown: 1,
  })
  expect(summaries?.get(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-b')!)).toMatchObject({
    total: 1,
    met: 0,
    unknown: 1,
  })
})

test('does not let a same-kind template claim a later replica template by fallback', () => {
  const source = root([])
  source.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: '{{hub .ManagedClusterName hub}}-a' },
      },
      extraDependencies: [dependency('Policy', 'current-a', 'Compliant')],
    },
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: '{{hub .ClusterName hub}}-b' },
      },
      extraDependencies: [dependency('Policy', 'current-b', 'Compliant')],
    },
  ]
  const propagated = replica(source, 'east')
  propagated.spec['policy-templates']![0].objectDefinition.kind = 'OperatorPolicy'
  propagated.spec['policy-templates']![0].objectDefinition.metadata!.name = 'east-a'
  propagated.spec['policy-templates']![1].objectDefinition.metadata!.name = 'east-b'
  propagated.spec['policy-templates']![1].extraDependencies = [dependency('Policy', 'old-b', 'Compliant')]

  const plan = buildDependencySummaryPlan([source], [source, propagated], [], noHosted)
  const summaries = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, undefined, ['east'])
    .get(policyKey(source))
    ?.get('east')

  expect(summaries?.has(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-a')!)).toBe(false)
  expect(summaries?.get(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-b')!)).toMatchObject({
    total: 1,
    met: 0,
    unknown: 1,
  })
})

test('does not infer rendered aliases when the authored and replica template lists differ', () => {
  const source = root([])
  source.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: '{{hub .ManagedClusterName hub}}-a' },
      },
      extraDependencies: [dependency('Policy', 'current-a', 'Compliant')],
    },
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: '{{hub .ClusterName hub}}-b' },
      },
      extraDependencies: [dependency('Policy', 'current-b', 'Compliant')],
    },
  ]
  const propagated = replica(source, 'east')
  propagated.spec['policy-templates']![0].objectDefinition.metadata!.name = 'east-a'
  propagated.spec['policy-templates']![0].extraDependencies = [dependency('Policy', 'old-a', 'Compliant')]
  propagated.spec['policy-templates']!.splice(1, 1)

  const plan = buildDependencySummaryPlan([source], [source, propagated], [], noHosted)
  const byClusterAndTemplate = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, undefined, ['east'])
  const summaries = byClusterAndTemplate.get(policyKey(source))?.get('east')

  expect(summaries?.has(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-a')!)).toBe(false)
  expect(summaries?.has(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-b')!)).toBe(false)
})

test('matches static templates by exact name before checking hub-template positions', () => {
  const hubTemplateName = '{{hub .ManagedClusterName hub}}-template'
  const source = root([])
  source.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: hubTemplateName },
      },
      extraDependencies: [dependency('Policy', 'hub-prerequisite', 'Compliant')],
    },
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: 'static-template' },
      },
      extraDependencies: [dependency('Policy', 'static-prerequisite', 'Compliant')],
    },
  ]
  const propagated = replica(source, 'east')
  const [hubTemplate, staticTemplate] = propagated.spec['policy-templates']!
  propagated.spec['policy-templates'] = [staticTemplate, hubTemplate]
  propagated.spec['policy-templates']![0].objectDefinition.metadata!.name = 'static-template'
  propagated.spec['policy-templates']![1].objectDefinition.metadata!.name = 'east-template'

  const plan = buildDependencySummaryPlan(
    [source],
    [
      source,
      propagated,
      policyReference('static-prerequisite', 'east', 'Compliant'),
      policyReference('hub-prerequisite', 'east', 'NonCompliant'),
    ],
    [],
    noHosted
  )
  const summaries = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, undefined, ['east'])
    .get(policyKey(source))
    ?.get('east')

  expect(
    summaries?.get(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'static-template')!)
  ).toMatchObject({
    total: 1,
    met: 1,
    notMet: 0,
    unknown: 0,
  })
  expect(summaries?.has(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'east-template')!)).toBe(false)
})

test('a declared namespace remains authoritative for dotted Policy names, including qualified replica names', () => {
  const source = root([
    {
      ...dependency('Policy', 'audit.v2', 'Compliant'),
      namespace: 'team-x',
    },
  ])
  const propagated = replica(source, 'east')
  propagated.spec.dependencies = propagated.spec.dependencies?.map((item) => ({
    ...item,
    name: 'team-x.audit.v2',
  }))
  const referenced = {
    ...replica(root([], ['east']), 'east'),
    metadata: {
      name: 'team-x.audit.v2',
      namespace: 'east',
      labels: { 'policy.open-cluster-management.io/cluster-name': 'east' },
    },
    status: { compliant: 'Compliant' },
  } as Policy
  const plan = buildDependencySummaryPlan([source], [source, propagated, referenced], [], noHosted)

  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 1, met: 1, unknown: 0 })
})

test('hub-authored Policy names that start with their namespace are still qualified', () => {
  const source = root([
    {
      ...dependency('Policy', 'team-x.audit', 'Compliant'),
      namespace: 'team-x',
    },
  ])
  const propagated = replica(source, 'east')
  propagated.spec.dependencies = propagated.spec.dependencies?.map((item) => ({
    ...item,
    name: 'team-x.team-x.audit',
  }))
  const referenced = {
    ...replica(root([], ['east']), 'east'),
    metadata: {
      name: 'team-x.team-x.audit',
      namespace: 'east',
      labels: { 'policy.open-cluster-management.io/cluster-name': 'east' },
    },
    status: { compliant: 'Compliant' },
  } as Policy
  const plan = buildDependencySummaryPlan([source], [source, propagated, referenced], [], noHosted)

  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 1, met: 1, unknown: 0 })
})

test('an unresolved PolicySet in one template does not block a known sibling template', () => {
  const source = root([])
  source.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: 'template-a' },
      },
      extraDependencies: [
        {
          ...dependency('PolicySet', 'missing-bundle', 'Compliant'),
          apiVersion: 'policy.open-cluster-management.io/v1beta1',
        },
      ],
    },
    {
      objectDefinition: {
        apiVersion: policyVersion,
        kind: 'ConfigurationPolicy',
        metadata: { name: 'template-b' },
      },
      extraDependencies: [dependency('Policy', 'prerequisite', 'Compliant')],
    },
  ]
  const propagated = replica(source, 'east')
  const plan = buildDependencySummaryPlan(
    [source],
    [source, propagated, policyReference('prerequisite', 'east', 'NonCompliant')],
    [],
    noHosted
  )
  const overall = summarizeDependencyPlan(plan).get(policyKey(source))
  const summaries = summarizeDependencyPlanByClusterAndTemplate(plan, undefined, undefined, ['east'])
    .get(policyKey(source))
    ?.get('east')

  expect(overall).toMatchObject({ total: 2, notMet: 1, unknown: 1, unavailable: true })
  expect(summaries?.get(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'template-a')!)).toMatchObject({
    total: 1,
    unknown: 1,
    unavailable: true,
  })
  expect(summaries?.get(policyTemplateScopeKey(policyVersion, 'ConfigurationPolicy', 'template-b')!)).toMatchObject({
    total: 1,
    notMet: 1,
    unknown: 0,
    unavailable: false,
  })
})

test('template extras join the root count and conflicting states are invalid', () => {
  const source = root([dependency('Policy', 'shared', 'Compliant')])
  source.spec['policy-templates']![0].extraDependencies = [
    dependency('Policy', 'shared', 'NonCompliant'),
    dependency('Policy', 'other', 'Pending'),
  ]
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], noHosted)
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 3, invalid: 2, unknown: 1 })
})

test('a stale replica with a cross-template conflict does not make authored requirements invalid', () => {
  const policyDependency = (compliance: PolicyDependency['compliance']): PolicyDependency => ({
    ...dependency('Policy', 'shared', compliance),
    namespace: 'policies',
  })
  const template = (name: string, extraDependencies: PolicyDependency[]) => ({
    objectDefinition: { apiVersion: policyVersion, kind: 'ConfigurationPolicy', metadata: { name } },
    extraDependencies,
  })
  const source = root([])
  source.spec['policy-templates'] = [
    template('template-a', [policyDependency('Compliant')]),
    template('template-b', [policyDependency('NonCompliant')]),
  ]
  const staleReplica = replica(source, 'east')
  staleReplica.spec['policy-templates'] = [
    template('template-a', [policyDependency('Compliant'), policyDependency('NonCompliant')]),
    template('template-b', []),
  ]
  const plan = buildDependencySummaryPlan(
    [source],
    [source, staleReplica, policyReference('shared', 'east', 'Compliant')],
    [],
    noHosted
  )

  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({
    total: 2,
    met: 0,
    notMet: 0,
    unknown: 2,
    invalid: 0,
  })
})

test('placement exclusions remove clusters from the evaluation set', () => {
  const source = root([dependency('Policy', 'a', 'Compliant')], ['east', 'west'])
  source.status!.placement = [
    {
      placementBinding: 'binding',
      decisions: [{ clusterName: 'east' }, { clusterName: 'west' }],
      exclusions: [{ clusterName: 'west' }],
    },
  ]
  const plan = buildDependencySummaryPlan(
    [source],
    [source, replica(source, 'east'), policyReference('a', 'east', 'Compliant')],
    [],
    noHosted
  )
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({ total: 1, met: 1, unknown: 0 })
})

test('a Policy with no status is unknown rather than unplaced', () => {
  const source = root([dependency('Policy', 'a', 'Compliant')])
  delete source.status
  const plan = buildDependencySummaryPlan([source], [source], [], noHosted)
  expect(summarizeDependencyPlan(plan).get(policyKey(source))).toMatchObject({
    total: 1,
    unknown: 1,
    notEvaluated: false,
  })
})
