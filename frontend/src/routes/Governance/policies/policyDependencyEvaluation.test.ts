/* Copyright Contributors to the Open Cluster Management project */

import type { Policy } from '~/resources'
import {
  evaluateDependency,
  normalizePolicyDependencyBranches,
  normalizePolicyTemplateDependencies,
} from './policyDependencyEvaluation'

const templateIdentity = {
  apiVersion: 'policy.open-cluster-management.io/v1',
  kind: 'ConfigurationPolicy',
  name: 'current-template',
}

const location = {
  managedClusterName: 'weekly-managed',
  hubClusterName: 'local-cluster',
  resourceClusterName: 'hosting-cluster',
  resourceNamespace: 'governance-addon',
}

describe('normalizePolicyTemplateDependencies', () => {
  it('combines root dependencies with only the open template extras', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'policy-dependency-fixture.root', namespace: 'weekly-managed' },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'Policy',
            name: 'leaf',
            namespace: 'other-namespace',
            compliance: 'NonCompliant',
          },
        ],
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: templateIdentity.name },
            },
            extraDependencies: [
              {
                apiVersion: 'policy.open-cluster-management.io/v1',
                kind: 'ConfigurationPolicy',
                name: 'current-extra',
                compliance: 'Compliant',
              },
            ],
          },
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: 'sibling-template' },
            },
            extraDependencies: [
              {
                apiVersion: 'policy.open-cluster-management.io/v1',
                kind: 'ConfigurationPolicy',
                name: 'sibling-extra',
                compliance: 'Compliant',
              },
            ],
          },
        ],
      },
    }

    const references = normalizePolicyTemplateDependencies(
      policy,
      'policy-dependency-fixture',
      templateIdentity,
      location
    )

    expect(references).toHaveLength(2)
    expect(references?.map(({ name }) => name)).toEqual(['leaf', 'current-extra'])
    expect(references?.[0]).toMatchObject({
      required: 'NonCompliant',
      sourcePolicyNamespace: 'other-namespace',
      lookup: {
        type: 'policy',
        clusterName: 'local-cluster',
        namespace: 'weekly-managed',
        name: 'other-namespace.leaf',
      },
    })
    expect(references?.[1]).toMatchObject({
      required: 'Compliant',
      lookup: {
        type: 'resource',
        clusterName: 'hosting-cluster',
        namespace: 'governance-addon',
        name: 'current-extra',
      },
    })
  })

  it('keeps root dependencies and each template extra in separate branches', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'source-namespace.branch-policy', namespace: 'weekly-managed' },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'Policy',
            name: 'policy-wide-child',
            compliance: 'Compliant',
          },
        ],
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: 'template-one' },
            },
            extraDependencies: [
              {
                apiVersion: 'policy.open-cluster-management.io/v1',
                kind: 'Policy',
                name: 'template-one-child',
                compliance: 'NonCompliant',
              },
            ],
          },
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: 'template-two' },
            },
            extraDependencies: [
              {
                apiVersion: 'policy.open-cluster-management.io/v1',
                kind: 'Policy',
                name: 'team-b.template-two-child',
                compliance: 'Pending',
              },
            ],
          },
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: 'template-without-extras' },
            },
          },
        ],
      },
    }

    const branches = normalizePolicyDependencyBranches(policy, 'source-namespace', location)

    expect(branches.policyWide).toHaveLength(1)
    expect(branches.policyWide[0]).toMatchObject({
      name: 'policy-wide-child',
      sourcePolicyNamespace: 'source-namespace',
      lookup: { type: 'policy', name: 'source-namespace.policy-wide-child' },
    })
    expect(branches.templates.map(({ template }) => template.name)).toEqual(['template-one', 'template-two'])
    expect(branches.templates[0].references[0]).toMatchObject({
      name: 'template-one-child',
      sourcePolicyNamespace: 'source-namespace',
      lookup: { name: 'source-namespace.template-one-child' },
    })
    expect(branches.templates[1].references[0]).toMatchObject({
      name: 'team-b.template-two-child',
      sourcePolicyNamespace: 'team-b',
      lookup: { name: 'team-b.template-two-child' },
    })
  })

  it('uses the declared namespace with the full dotted Policy name', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'policy-dependency-fixture.root', namespace: 'weekly-managed' },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'Policy',
            name: 'audit.v2',
            namespace: 'team-x',
            compliance: 'Compliant',
          },
        ],
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: templateIdentity.name },
            },
          },
        ],
      },
    }

    const references = normalizePolicyTemplateDependencies(
      policy,
      'policy-dependency-fixture',
      templateIdentity,
      location
    )

    expect(references?.[0]).toMatchObject({
      sourcePolicyNamespace: 'team-x',
      lookup: { type: 'policy', namespace: 'weekly-managed', name: 'team-x.audit.v2' },
    })
  })

  it('does not prefix a namespace-qualified Policy name a second time on replicas', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'policy-dependency-fixture.root', namespace: 'weekly-managed' },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'Policy',
            name: 'team-x.audit.v2',
            namespace: 'team-x',
            compliance: 'Compliant',
          },
        ],
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: templateIdentity.name },
            },
          },
        ],
      },
    }

    const authoredReferences = normalizePolicyTemplateDependencies(
      policy,
      'policy-dependency-fixture',
      templateIdentity,
      location
    )
    const replicaReferences = normalizePolicyTemplateDependencies(
      policy,
      'policy-dependency-fixture',
      templateIdentity,
      location,
      true
    )
    const recursiveReplicaReferences = normalizePolicyDependencyBranches(
      policy,
      'policy-dependency-fixture',
      location,
      true
    ).policyWide

    expect(authoredReferences?.[0].lookup).toMatchObject({ name: 'team-x.team-x.audit.v2' })
    expect(replicaReferences?.[0].lookup).toMatchObject({ name: 'team-x.audit.v2' })
    expect(recursiveReplicaReferences[0].lookup).toMatchObject({ name: 'team-x.audit.v2' })
  })

  it('uses the policy framework namespace when the open template is cluster-scoped', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'policy-dependency-fixture.root', namespace: 'weekly-managed' },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'ConfigurationPolicy',
            name: 'prerequisite',
            compliance: 'Compliant',
          },
        ],
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: 'GatekeeperConstraintTemplate',
              metadata: { name: 'cluster-scoped-template' },
            },
          },
        ],
      },
    }

    const references = normalizePolicyTemplateDependencies(
      policy,
      'policy-dependency-fixture',
      { ...templateIdentity, kind: 'GatekeeperConstraintTemplate', name: 'cluster-scoped-template' },
      { ...location, resourceNamespace: '', policyFrameworkNamespace: 'governance-addon' }
    )

    expect(references?.[0].lookup).toMatchObject({
      type: 'resource',
      clusterName: 'hosting-cluster',
      namespace: 'governance-addon',
    })
  })

  it('merges duplicate declarations while preserving their origins', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'policy-dependency-fixture.root', namespace: 'weekly-managed' },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'ConfigurationPolicy',
            name: 'shared',
            compliance: 'Pending',
          },
        ],
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: templateIdentity.apiVersion,
              kind: templateIdentity.kind,
              metadata: { name: templateIdentity.name },
            },
            extraDependencies: [
              {
                apiVersion: 'policy.open-cluster-management.io/v1',
                kind: 'ConfigurationPolicy',
                name: 'shared',
                compliance: 'Pending',
              },
            ],
          },
        ],
      },
    }

    const references = normalizePolicyTemplateDependencies(
      policy,
      'policy-dependency-fixture',
      templateIdentity,
      location
    )

    expect(references).toHaveLength(1)
    expect(references?.[0].sources).toEqual(['root', 'template'])
  })

  it('returns undefined when the current template cannot be matched unambiguously', () => {
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'policy-dependency-fixture.root', namespace: 'weekly-managed' },
      spec: { disabled: false, 'policy-templates': [] },
    }

    expect(
      normalizePolicyTemplateDependencies(policy, 'policy-dependency-fixture', templateIdentity, location)
    ).toBeUndefined()
  })
})

describe('evaluateDependency', () => {
  const reference = {
    id: 'reference',
    apiVersion: 'policy.open-cluster-management.io/v1',
    kind: 'ConfigurationPolicy',
    name: 'required-noncompliant',
    required: 'NonCompliant' as const,
    sources: ['root' as const],
    lookup: {
      type: 'resource' as const,
      clusterName: 'weekly-managed',
      namespace: 'weekly-managed',
      name: 'required-noncompliant',
    },
  }

  it.each([
    ['NonCompliant', undefined, 'met'],
    ['Compliant', undefined, 'unmet'],
    ['Pending', undefined, 'unmet'],
    ['UnknownCompliancy', undefined, 'unknown'],
    [undefined, undefined, 'unknown'],
    [undefined, 'forbidden', 'unknown'],
    [undefined, 'unknown', 'unknown'],
    [undefined, 'not-found', 'missing'],
  ] as const)('classifies observed %s with read error %s as %s', (observed, errorKind, expected) => {
    expect(evaluateDependency(reference, observed, errorKind)).toBe(expected)
  })
})
