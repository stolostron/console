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
    dep.kind === 'Policy' ? { ...dep, name: `policies.${dep.name}` } : dep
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

test('an incomplete Search batch does not produce a healthy count', () => {
  const source = root([dependency('ConfigurationPolicy', 'a', 'Compliant')])
  const plan = buildDependencySummaryPlan([source], [source, replica(source, 'east')], [], noHosted)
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
