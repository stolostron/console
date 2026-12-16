/* Copyright Contributors to the Open Cluster Management project */

import { render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import PolicyDependencyAlert from './PolicyDependencyAlert'
import type { PolicyDependencyStatus } from './policyDependencyStatus'

const singleCluster: PolicyDependencyStatus = {
  blockedClusterCount: 1,
  activeClusterCount: 0,
  unknownClusterCount: 0,
  totalClusterCount: 1,
  isEnforced: false,
}

describe('Policy dependency alert', () => {
  test('shows the single-cluster warning accessibly', async () => {
    const { container } = render(<PolicyDependencyAlert {...singleCluster} />)
    expect(screen.getByRole('heading', { name: 'Warning alert: Policy inactive on 1 cluster' })).toBeInTheDocument()
    expect(screen.getByText('Resolve the not met dependencies to run this policy on the cluster.')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  test('shows mixed counts and the number of confirmed active clusters', () => {
    render(
      <PolicyDependencyAlert
        {...singleCluster}
        blockedClusterCount={3}
        activeClusterCount={2}
        totalClusterCount={5}
        isEnforced
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Danger alert: Policy inactive on 3 of 5 clusters' })
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Resolve the not met dependencies to run this policy on the 3 inactive clusters. 2 clusters are currently active.'
      )
    ).toBeInTheDocument()
  })

  test('uses singular text for a single confirmed active cluster', () => {
    render(<PolicyDependencyAlert {...singleCluster} activeClusterCount={1} totalClusterCount={2} />)
    expect(
      screen.getByText(
        'Resolve the not met dependencies to run this policy on the cluster. 1 cluster is currently active.'
      )
    ).toBeInTheDocument()
  })

  test('shows the all-clusters message', () => {
    render(<PolicyDependencyAlert {...singleCluster} blockedClusterCount={5} totalClusterCount={5} />)
    expect(
      screen.getByRole('heading', { name: 'Warning alert: Policy inactive on all 5 clusters' })
    ).toBeInTheDocument()
    expect(
      screen.getByText('Resolve the not met dependencies to run this policy across all clusters.')
    ).toBeInTheDocument()
  })

  test('does not imply inaccessible or unknown clusters are active', () => {
    render(
      <PolicyDependencyAlert
        {...singleCluster}
        blockedClusterCount={2}
        totalClusterCount={5}
        activeClusterCount={1}
        unknownClusterCount={2}
      />
    )
    expect(
      screen.getByRole('heading', { name: 'Warning alert: Policy inactive on at least 2 clusters' })
    ).toBeInTheDocument()
    expect(screen.queryByText(/currently active/)).not.toBeInTheDocument()
  })

  test('keeps a live region mounted as the number of blocked clusters changes', () => {
    const { rerender } = render(
      <PolicyDependencyAlert {...singleCluster} blockedClusterCount={0} unknownClusterCount={1} />
    )
    const region = screen.getByRole('status')
    expect(region).toBeEmptyDOMElement()

    rerender(<PolicyDependencyAlert {...singleCluster} />)
    expect(region).toHaveTextContent('Policy inactive on 1 cluster')

    rerender(<PolicyDependencyAlert {...singleCluster} blockedClusterCount={2} totalClusterCount={2} />)
    expect(region).toHaveTextContent('Policy inactive on all 2 clusters')

    rerender(<PolicyDependencyAlert {...singleCluster} blockedClusterCount={0} activeClusterCount={1} />)
    expect(screen.getByRole('status')).toBe(region)
    expect(region).toBeEmptyDOMElement()
  })
})
