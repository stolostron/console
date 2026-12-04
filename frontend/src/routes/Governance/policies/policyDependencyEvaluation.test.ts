/* Copyright Contributors to the Open Cluster Management project */

import type { Policy } from '~/resources'
import { evaluateDependency, normalizePolicyTemplateDependencies } from './policyDependencyEvaluation'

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
