/* Copyright Contributors to the Open Cluster Management project */

import type { Meta, StoryObj } from '@storybook/react'
import { Label } from '@patternfly/react-core'
import { useState } from 'react'
import { PolicyDependencyTreeView } from './PolicyDependencyTreeView'
import type { PolicyDependencyItem } from './policyDependencyTreePresentation'

function policy(name: string, met = true): PolicyDependencyItem {
  return {
    id: name,
    name,
    dependency: { name, result: met ? 'met' : 'unmet' },
    action: <Label color={met ? 'green' : 'red'}>{met ? 'Compliant' : 'NonCompliant'}</Label>,
  }
}

function root(children: PolicyDependencyItem[]): PolicyDependencyItem[] {
  return [{ id: 'root', name: 'ConfigurationPolicy', defaultExpanded: true, children }]
}

const healthy = Array.from({ length: 12 }, (_, index) => policy('policy-' + (index + 1)))

function MixedDependencyTree() {
  const [loaded, setLoaded] = useState<Set<string>>(new Set())
  const branches = ['certificate', 'baseline', 'namespace', 'operator', 'network', 'rbac'].map((name, index) => {
    const item = policy(name, index >= 3)
    if (name === 'baseline' || name === 'operator') {
      if (loaded.has(name)) item.children = [policy(name + '-prerequisite')]
      else item.loadState = 'unloaded'
    }
    return item
  })
  return (
    <PolicyDependencyTreeView
      items={root(branches)}
      onLoadChildren={(id) => setLoaded((prev) => new Set(prev).add(id))}
    />
  )
}

const meta = { title: 'Governance/Policy dependency tree', component: PolicyDependencyTreeView } satisfies Meta<
  typeof PolicyDependencyTreeView
>
export default meta

export const Healthy: StoryObj<typeof meta> = {
  args: { items: root(healthy), onLoadChildren: () => undefined },
}

export const Mixed: StoryObj<typeof PolicyDependencyTreeView> = {
  render: () => <MixedDependencyTree />,
}
