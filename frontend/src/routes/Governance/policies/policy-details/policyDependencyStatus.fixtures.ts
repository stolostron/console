/* Copyright Contributors to the Open Cluster Management project */

import type { Policy } from '~/resources'

export const dependencyFailureMessage =
  'Pending; template-error; Dependencies were not satisfied: 1 dependencies are still pending (Policy default.prerequisite)'

export function policyDependencyFixture(states: ('blocked' | 'active' | 'pending' | 'unknown')[]) {
  const policy: Policy = {
    apiVersion: 'policy.open-cluster-management.io/v1',
    kind: 'Policy',
    metadata: { name: 'dependent', namespace: 'policies' },
    spec: {
      disabled: false,
      remediationAction: 'inform',
      'policy-templates': [
        {
          objectDefinition: {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'ConfigurationPolicy',
            metadata: { name: 'dependent-template' },
          },
        },
      ],
    },
    status: {
      status: states.map((state, index) => ({
        clustername: `cluster-${index + 1}`,
        clusternamespace: `cluster-${index + 1}`,
        compliant: state === 'active' ? 'Compliant' : 'Pending',
      })),
    },
  }
  const replicas: Policy[] = states.map((state, index) => {
    const clusterName = `cluster-${index + 1}`
    const compliant = state === 'active' ? 'Compliant' : 'Pending'
    const message =
      state === 'blocked' ? dependencyFailureMessage : `${compliant}; waiting for certificate to be issued`
    const detail = {
      compliant,
      templateMeta: { name: 'dependent-template' },
      history: [{ eventName: 'evaluation', lastTimestamp: '2026-12-03T00:00:00Z', message }],
    }
    return {
      ...structuredClone(policy),
      metadata: {
        name: 'policies.dependent',
        namespace: clusterName,
        labels: {
          'policy.open-cluster-management.io/cluster-name': clusterName,
          'policy.open-cluster-management.io/cluster-namespace': clusterName,
        },
      },
      status: { compliant, details: state === 'unknown' ? [] : [detail] },
    }
  })
  const availableClusterNames = new Set(policy.status!.status!.map((cluster) => cluster.clustername))
  return { policy, replicas, availableClusterNames }
}
