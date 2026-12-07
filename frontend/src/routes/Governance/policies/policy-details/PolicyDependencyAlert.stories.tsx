/* Copyright Contributors to the Open Cluster Management project */

import type { Meta, StoryObj } from '@storybook/react'
import { PageSection } from '@patternfly/react-core'
import PolicyDependencyAlert from './PolicyDependencyAlert'

const meta: Meta<typeof PolicyDependencyAlert> = {
  title: 'Governance/Policy dependency alert',
  component: PolicyDependencyAlert,
  decorators: [
    (Story) => (
      <PageSection hasBodyWrapper={false}>
        <Story />
      </PageSection>
    ),
  ],
  args: {
    blockedClusterCount: 1,
    activeClusterCount: 0,
    unknownClusterCount: 0,
    totalClusterCount: 1,
    isEnforced: false,
  },
}

export default meta
type Story = StoryObj<typeof PolicyDependencyAlert>

export const OneCluster: Story = {}
export const SomeClusters: Story = {
  args: { blockedClusterCount: 3, activeClusterCount: 2, totalClusterCount: 5, isEnforced: true },
}
export const AllClusters: Story = {
  args: { blockedClusterCount: 5, totalClusterCount: 5, isEnforced: true },
}
export const PartialAccess: Story = {
  args: { blockedClusterCount: 1, totalClusterCount: 5, unknownClusterCount: 4 },
}
export const Healthy: Story = {
  args: { blockedClusterCount: 0, activeClusterCount: 5, totalClusterCount: 5 },
}
