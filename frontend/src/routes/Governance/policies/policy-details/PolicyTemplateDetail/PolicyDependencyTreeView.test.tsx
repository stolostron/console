/* Copyright Contributors to the Open Cluster Management project */

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import type { DependencyEvaluationResult } from '~/routes/Governance/policies/policyDependencyEvaluation'
import { PolicyDependencyTreeView } from './PolicyDependencyTreeView'
import type { PolicyDependencyItem } from './policyDependencyTreePresentation'

function policy(name: string, result: DependencyEvaluationResult = 'met'): PolicyDependencyItem {
  return { id: name, name, dependency: { name, result } }
}

const labels = () =>
  within(screen.getByRole('tree'))
    .getAllByRole('button')
    .map((row) => row.textContent)
    .filter(Boolean)

it('shows the first three of twelve healthy siblings in lexical order and restores them with the keyboard', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const items = Array.from({ length: 12 }, (_, i) => policy('policy-' + (i + 1)))
  const { container } = render(<PolicyDependencyTreeView items={items} onLoadChildren={load} />)
  expect(labels()).toEqual(['policy-1', 'policy-10', 'policy-11', '9 met dependencies'])
  const toggle = screen.getByRole('button', { name: 'Show all (9)' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toContainElement(screen.getByRole('tree'))
  await user.tab()
  expect(toggle).toHaveFocus()
  expect(await screen.findByRole('tooltip')).toHaveTextContent('Expand nested branches as their dependencies load.')
  await user.keyboard('{Enter}')
  expect(labels()).toHaveLength(12)
  expect(screen.getByRole('button', { name: 'Show less' })).toHaveFocus()
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await user.keyboard(' ')
  expect(labels()).toHaveLength(4)
  expect(toggle).toHaveFocus()
  expect(load).not.toHaveBeenCalled()
  expect(await axe(container)).toHaveNoViolations()
})

it('prioritizes evaluated blockers even with two siblings and preserves stable branch identity on reorder', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const a = { ...policy('a'), children: [policy('child')] }
  const b = policy('z', 'unmet')
  const { rerender } = render(<PolicyDependencyTreeView items={[a, b]} onLoadChildren={load} />)
  expect(labels()).toEqual(['z', 'a'])
  const branch = screen.getByText('a').closest('[role="treeitem"]') as HTMLElement
  const toggle = within(branch).getAllByRole('button')[0]
  await user.click(toggle)
  expect(screen.getByText('child')).toBeVisible()
  toggle.focus()
  rerender(
    <PolicyDependencyTreeView
      items={[policy('z'), { ...a, dependency: { name: 'a', result: 'unmet' } }]}
      onLoadChildren={load}
    />
  )
  expect(labels()).toEqual(['a', 'child', 'z'])
  expect(toggle).toHaveFocus()
  expect(branch).toHaveAttribute('aria-expanded', 'true')
})

it('defaults to three problems and keeps missing and unknown distinct from met and pending reads', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const rows = [
    policy('unknown', 'unknown'),
    policy('healthy'),
    policy('missing', 'missing'),
    policy('z', 'unmet'),
    policy('a', 'unmet'),
    policy('m', 'unmet'),
  ]
  const { rerender } = render(<PolicyDependencyTreeView items={rows} onLoadChildren={load} />)
  expect(labels()).toEqual(['a', 'm', 'z', '2 more dependencies', '1 met dependency'])
  expect(screen.getByRole('button', { name: 'Show all (3)' })).toBeInTheDocument()
  rerender(
    <PolicyDependencyTreeView
      items={[...rows, { id: 'reading', name: 'reading', dependency: { name: 'reading' } }]}
      onLoadChildren={load}
    />
  )
  expect(labels()).toEqual(['a', 'm', 'z', '3 more dependencies', '1 met dependency'])
  await user.click(screen.getByRole('button', { name: 'Show all (4)' }))
  expect(labels()).toEqual(['a', 'm', 'z', 'missing', 'unknown', 'healthy', 'reading'])
})

it('keeps a large tree compact while evaluations arrive', () => {
  const load = jest.fn()
  const unevaluated = (name: string): PolicyDependencyItem => ({ id: name, name, dependency: { name } })
  const items = Array.from({ length: 120 }, (_, index) => unevaluated('policy-' + String(index).padStart(3, '0')))
  const { rerender } = render(<PolicyDependencyTreeView items={items} onLoadChildren={load} />)
  const firstThree = ['policy-000', 'policy-001', 'policy-002']
  expect(labels()).toEqual([...firstThree, '117 more dependencies'])

  const evaluated = items.slice(0, -1).map((item, index) => policy(item.id, index < 3 ? 'unmet' : 'met'))
  rerender(<PolicyDependencyTreeView items={[...evaluated, unevaluated('policy-119')]} onLoadChildren={load} />)
  expect(labels()).toEqual([...firstThree, '1 more dependency', '116 met dependencies'])
  expect(screen.getByRole('button', { name: 'Show all (117)' })).toBeVisible()

  rerender(<PolicyDependencyTreeView items={[...evaluated, policy('policy-119')]} onLoadChildren={load} />)
  expect(labels()).toEqual([...firstThree, '117 met dependencies'])
  expect(screen.getByRole('button', { name: 'Show all (117)' })).toBeVisible()
  expect(load).not.toHaveBeenCalled()
})

it('keeps an open branch loadable when its status changes and honors a subsequent manual collapse', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const child = { ...policy('child'), loadState: 'unloaded' as const }
  const parent = (result: DependencyEvaluationResult) => ({ ...policy('parent', result), children: [child] })
  const tree = (result: DependencyEvaluationResult) => (
    <PolicyDependencyTreeView items={[parent(result)]} onLoadChildren={load} />
  )
  const { rerender } = render(tree('unmet'))
  expect(screen.getByText('child')).toBeVisible()
  rerender(tree('met'))
  await user.click(screen.getByRole('button', { name: 'child' }))
  expect(load.mock.calls).toEqual([['child']])

  await user.click(screen.getByRole('button', { name: 'parent' }))
  rerender(tree('unmet'))
  expect(screen.queryByText('child')).toBeNull()
})

it('opens and closes a count group using its labeled row button', async () => {
  const user = userEvent.setup()
  const items = ['a', 'b', 'c', 'd'].map((name) => policy(name))
  const load = jest.fn()
  const { rerender } = render(<PolicyDependencyTreeView items={[]} onLoadChildren={load} />)
  expect(screen.queryByRole('tree')).toBeNull()
  rerender(<PolicyDependencyTreeView items={items} onLoadChildren={load} />)
  const groupButton = screen.getByRole('button', { name: '1 met dependency' })
  await user.tab()
  await user.tab()
  await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
  expect(groupButton).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(screen.getByText('d')).toBeVisible()
  await user.keyboard(' ')
  expect(screen.queryByText('d')).toBeNull()
  expect(groupButton).toHaveFocus()
})

it('keeps keyboard focus in the tree when the focused dependency moves into a collapsed group', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const tree = (result: DependencyEvaluationResult) => (
    <PolicyDependencyTreeView
      items={[policy('a', result), policy('b', 'unmet'), policy('c'), policy('d')]}
      onLoadChildren={load}
    />
  )
  const { rerender } = render(tree('unmet'))
  await user.tab()
  const showAll = screen.getByRole('button', { name: 'Show all (2)' })
  expect(showAll).toHaveFocus()
  rerender(tree('met'))
  expect(showAll).toHaveFocus()
  await user.tab()
  expect(screen.getByRole('button', { name: 'b' })).toHaveFocus()
  rerender(tree('unmet'))
  await user.keyboard('{ArrowUp}')
  expect(screen.getByRole('button', { name: 'a' })).toHaveFocus()
  rerender(tree('met'))
  expect(screen.getByRole('button', { name: 'b' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('button', { name: '3 met dependencies' })).toHaveFocus()
  await user.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: 'a' })).toBeVisible()
})

it('moves focus to an enabled row when a status update removes the focused Show all button', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const tree = (result: DependencyEvaluationResult) => (
    <PolicyDependencyTreeView
      items={[
        {
          id: 'root',
          name: 'root',
          isDisabled: true,
          defaultExpanded: true,
          children: [{ ...policy('parent', result), children: [policy('child')] }],
        },
      ]}
      onLoadChildren={load}
    />
  )
  const { rerender } = render(tree('met'))
  await user.tab()
  expect(screen.getByRole('button', { name: 'Show all' })).toHaveFocus()
  rerender(tree('unmet'))
  expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull()
  expect(screen.getByRole('button', { name: 'parent' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('button', { name: 'child' })).toHaveFocus()
})

it('progressively delegates lazy branches and stops scheduling when Show less is activated', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const hidden = (name: string): PolicyDependencyItem => ({ ...policy(name), loadState: 'unloaded' })
  const direct = [policy('blocked-a', 'unmet'), policy('blocked-b', 'unmet'), policy('blocked-c', 'unmet')]
  const first = hidden('parent-a')
  const second = hidden('parent-b')
  const { rerender } = render(<PolicyDependencyTreeView items={[...direct, first, second]} onLoadChildren={load} />)
  expect(load).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Show all (2)' }))
  expect(load.mock.calls).toEqual([['parent-a']])
  rerender(
    <PolicyDependencyTreeView items={[...direct, { ...first, loadState: 'loading' }, second]} onLoadChildren={load} />
  )
  expect(load).toHaveBeenCalledTimes(1)
  const loaded = { ...policy('parent-a'), children: [hidden('grandchild')] }
  rerender(<PolicyDependencyTreeView items={[...direct, loaded, second]} onLoadChildren={load} />)
  expect(screen.getByText('grandchild')).toBeVisible()
  expect(load.mock.calls).toEqual([['parent-a'], ['grandchild']])
  await user.click(screen.getByRole('button', { name: 'Show less' }))
  rerender(
    <PolicyDependencyTreeView
      items={[...direct, { ...loaded, children: [policy('grandchild', 'unknown')] }, second]}
      onLoadChildren={load}
    />
  )
  expect(load).toHaveBeenCalledTimes(2)
  await user.click(screen.getByRole('button', { name: 'Show all (2)' }))
  expect(load.mock.calls).toEqual([['parent-a'], ['grandchild'], ['parent-b']])
})

it('initially expands the first three problem branches and preserves a manual collapse across Show all', async () => {
  const user = userEvent.setup()
  const items = ['d', 'c', 'b', 'a'].map((name) => ({ ...policy(name, 'unmet'), children: [policy(name + '-leaf')] }))
  render(<PolicyDependencyTreeView items={items} onLoadChildren={jest.fn()} />)
  for (const name of ['a', 'b', 'c']) expect(screen.getByText(name + '-leaf')).toBeVisible()
  expect(screen.queryByText('d-leaf')).toBeNull()
  const aRow = screen.getByText('a').closest('[role="treeitem"]') as HTMLElement
  await user.click(within(aRow).getAllByRole('button')[0])
  await user.click(screen.getByRole('button', { name: 'Show all (1)' }))
  expect(screen.getByText('d-leaf')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Show less' }))
  expect(screen.queryByText('a-leaf')).toBeNull()
  expect(screen.getByText('b-leaf')).toBeVisible()
})

it('bounds default expansion on a wide tree and passes terminal or unreadable branches through', async () => {
  const user = userEvent.setup()
  const load = jest.fn()
  const items: PolicyDependencyItem[] = Array.from({ length: 120 }, (_, index) => ({
    ...policy('prerequisite-' + String(index).padStart(3, '0'), 'unmet'),
    loadState: 'unloaded',
  }))
  const { rerender } = render(<PolicyDependencyTreeView items={items} onLoadChildren={load} />)
  const expected = ['prerequisite-000', 'prerequisite-001', 'prerequisite-002']
  for (const [index, id] of expected.entries()) {
    expect(load.mock.calls.map(([name]) => name)).toEqual(expected.slice(0, index + 1))
    items[index] = { ...policy(id, 'unmet'), children: [policy(id + '-limited', 'unknown')] }
    rerender(<PolicyDependencyTreeView items={[...items]} onLoadChildren={load} />)
  }
  expect(load).toHaveBeenCalledTimes(3)
  expect(screen.getByText('117 more dependencies')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Show all (117)' }))
  expect(load.mock.calls[3]).toEqual(['prerequisite-003'])
})
