/* Copyright Contributors to the Open Cluster Management project */

import { getLatestPolicyEvent, getPolicyDependencyStatus, isDependencyFailureMessage } from './policyDependencyStatus'
import { dependencyFailureMessage, policyDependencyFixture } from './policyDependencyStatus.fixtures'

describe('Controller-reported dependency blocking', () => {
  test('preserves controller order when event timestamps serialize to the same second', () => {
    const first = { lastTimestamp: '2026-12-10T17:00:00Z', message: 'first' }
    const second = { ...first, message: 'second' }
    expect(getLatestPolicyEvent([first, second])).toBe(first)
  })

  test.each([
    dependencyFailureMessage,
    'Pending; Dependencies were not satisfied: 2 dependencies are still pending',
    'Pending; template-error; template example; Dependencies were not met: 1 dependency is still pending',
  ])('recognizes the dependency-failure clause in %s', (message) => {
    expect(isDependencyFailureMessage(message)).toBe(true)
  })

  test.each([
    'Pending; waiting for certificate to be issued',
    'NonCompliant; configuration differs',
    'Compliant; notification - Dependencies were not satisfied: is an example string',
    '',
  ])('does not classify unrelated messages as dependency blocking: %s', (message) => {
    expect(isDependencyFailureMessage(message)).toBe(false)
  })

  test('counts affected clusters rather than template rows', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture([
      'blocked',
      'blocked',
      'blocked',
      'active',
      'active',
    ])
    const template = structuredClone(replicas[0].spec['policy-templates']![0])
    template.objectDefinition.metadata.name = 'second-template'
    replicas[0].spec['policy-templates']!.push(template)
    replicas[0].status!.details!.push({ ...replicas[0].status!.details![0], templateMeta: { name: 'second-template' } })
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames)).toEqual({
      blockedClusterCount: 3,
      activeClusterCount: 2,
      unknownClusterCount: 0,
      totalClusterCount: 5,
      isEnforced: false,
    })
  })

  test('keeps inaccessible and unevaluated clusters unknown', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture([
      'blocked',
      'active',
      'unknown',
      'active',
    ])
    expect(getPolicyDependencyStatus(policy, replicas.slice(0, 3), availableClusterNames)).toMatchObject({
      blockedClusterCount: 1,
      activeClusterCount: 1,
      unknownClusterCount: 2,
      totalClusterCount: 4,
    })
  })

  test('does not label unrelated Pending states active or dependency-blocked', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['pending'])
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames)).toMatchObject({
      blockedClusterCount: 0,
      activeClusterCount: 0,
      unknownClusterCount: 1,
    })
  })

  test('keeps cached status unknown when the cluster is unavailable or unreadable', () => {
    const { policy, replicas } = policyDependencyFixture(['blocked', 'active'])
    expect(getPolicyDependencyStatus(policy, replicas, new Set())).toMatchObject({
      blockedClusterCount: 0,
      activeClusterCount: 0,
      unknownClusterCount: 2,
    })
  })

  test('ignores an old dependency failure after a new report', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['pending'])
    replicas[0].status!.details![0].history!.unshift({
      eventName: 'old',
      lastTimestamp: '2026-12-02T00:00:00Z',
      message: dependencyFailureMessage,
    })
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).blockedClusterCount).toBe(0)
  })

  test('does not let stale message text override current compliance status', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['active'])
    replicas[0].status!.details![0].history![0].message = dependencyFailureMessage
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).blockedClusterCount).toBe(0)
  })

  test('counts a normally evaluated NonCompliant policy as active', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['active'])
    replicas[0].status!.compliant = 'NonCompliant'
    replicas[0].status!.details![0].compliant = 'NonCompliant'
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).activeClusterCount).toBe(1)
  })

  test('counts a blocked template even when another template makes the aggregate NonCompliant', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['blocked'])
    replicas[0].status!.compliant = 'NonCompliant'
    const template = structuredClone(replicas[0].spec['policy-templates']![0])
    template.objectDefinition.metadata.name = 'violating-template'
    replicas[0].spec['policy-templates']!.push(template)
    replicas[0].status!.details!.push({
      compliant: 'NonCompliant',
      templateMeta: { name: 'violating-template' },
      history: [
        { eventName: 'violation', lastTimestamp: '2026-12-03T00:00:00Z', message: 'NonCompliant; resource differs' },
      ],
    })
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).blockedClusterCount).toBe(1)
  })

  test('does not infer active status when a template has no report', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['active'])
    replicas[0].spec['policy-templates']!.push({
      objectDefinition: {
        apiVersion: 'policy.open-cluster-management.io/v1',
        kind: 'ConfigurationPolicy',
        metadata: { name: 'unreported' },
      },
    })
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).activeClusterCount).toBe(0)
  })

  test('ignores stale reports for a template absent from the current spec', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['blocked'])
    replicas[0].status!.details![0].templateMeta.name = 'removed-template'
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).blockedClusterCount).toBe(0)
  })

  test('keeps ambiguous and out-of-scope replicas out of confirmed counts', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['blocked', 'blocked', 'blocked'])
    replicas[1].metadata.namespace = 'different-namespace'
    replicas[2].metadata.name = 'policies.other-policy'
    expect(getPolicyDependencyStatus(policy, [...replicas, replicas[0]], availableClusterNames)).toMatchObject({
      blockedClusterCount: 0,
      activeClusterCount: 0,
      unknownClusterCount: 3,
    })
  })

  test('supports a hosted cluster namespace distinct from its name', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['blocked'])
    policy.status!.status![0].clusternamespace = 'klusterlet-cluster-1'
    replicas[0].metadata.namespace = 'klusterlet-cluster-1'
    replicas[0].metadata.labels!['policy.open-cluster-management.io/cluster-namespace'] = 'klusterlet-cluster-1'
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).blockedClusterCount).toBe(1)
  })

  test('does not report old dependency failures for a disabled policy', () => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['blocked'])
    policy.spec.disabled = true
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).blockedClusterCount).toBe(0)
  })

  test.each(['enforce', 'Enforce'])('recognizes %s on blocked templates and Policy overrides', (enforce) => {
    const { policy, replicas, availableClusterNames } = policyDependencyFixture(['blocked'])
    replicas[0].spec['policy-templates']![0].objectDefinition.spec = { remediationAction: enforce }
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).isEnforced).toBe(false)
    delete replicas[0].spec.remediationAction
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).isEnforced).toBe(true)
    replicas[0].spec['policy-templates']![0].objectDefinition.spec = { remediationAction: 'inform' }
    replicas[0].spec.remediationAction = enforce
    expect(getPolicyDependencyStatus(policy, replicas, availableClusterNames).isEnforced).toBe(true)
  })
})
