/* Copyright Contributors to the Open Cluster Management project */

import type { TreeViewDataItem } from '@patternfly/react-core'
import type { DependencyEvaluationResult } from '~/routes/Governance/policies/policyDependencyEvaluation'

/** The traversal supplies the row content, evaluated status and load state for each branch. */
export interface PolicyDependencyItem extends TreeViewDataItem {
  id: string
  children?: PolicyDependencyItem[]
  dependency?: { name: string; result?: DependencyEvaluationResult }
  loadState?: 'unloaded' | 'loading'
}

const INITIAL_LIMIT = 3
const priority: Record<DependencyEvaluationResult, number> = { unmet: 0, missing: 1, unknown: 2, met: 3 }

function partitionSiblings(items: PolicyDependencyItem[]) {
  const rows = items.flatMap((item) => (item.dependency ? [{ item, ...item.dependency }] : []))
  rows.sort((left, right) => {
    const leftPriority = left.result === undefined ? 4 : priority[left.result]
    const rightPriority = right.result === undefined ? 4 : priority[right.result]
    return leftPriority - rightPriority || left.name.localeCompare(right.name)
  })

  let visibleCount = rows.length
  if (rows.length > INITIAL_LIMIT && rows.every((row) => row.result !== undefined)) {
    const problemCount = rows.filter((row) => row.result !== 'met').length
    visibleCount = Math.min(problemCount || rows.length, INITIAL_LIMIT)
  }
  const rest = rows.slice(visibleCount)
  return {
    visible: rows.slice(0, visibleCount).map((row) => row.item),
    more: rest.filter((row) => row.result !== 'met').map((row) => row.item),
    met: rest.filter((row) => row.result === 'met').map((row) => row.item),
    other: items.filter((item) => !item.dependency),
  }
}

type GroupKind = 'met' | 'more'

/** Reserve initial expansion for the nearest visible problems before considering deeper descendants. */
function defaultExpandedIds(items: PolicyDependencyItem[]) {
  const expanded = new Set<string>()
  const levels = [items]
  let remaining = INITIAL_LIMIT
  for (const siblings of levels) {
    const { visible, other } = partitionSiblings(siblings)
    for (const item of [...visible, ...other]) {
      const result = item.dependency?.result
      const problemBranch = result !== undefined && result !== 'met' && (item.children?.length || item.loadState)
      if (!item.defaultExpanded && !(problemBranch && remaining > 0)) continue
      if (problemBranch) remaining--
      expanded.add(item.id)
      if (item.children) levels.push(item.children)
    }
  }
  return expanded
}

export function presentPolicyDependencyTree(
  items: PolicyDependencyItem[],
  showAll: boolean,
  overrides: ReadonlyMap<string, boolean>,
  groupLabel: (kind: GroupKind, count: number) => string,
  loadingLabel: string
) {
  const defaults = defaultExpandedIds(items)
  const loadStates = new Map<string, PolicyDependencyItem['loadState']>()
  let nextLoad: string | undefined
  let hiddenCount = 0
  let hasCollapsedBranch = false

  function row(item: PolicyDependencyItem, visible: boolean): TreeViewDataItem {
    const expanded = overrides.get(item.id) ?? (showAll || defaults.has(item.id))
    if (item.loadState) loadStates.set(item.id, item.loadState)
    if (!item.children?.length && !item.loadState) return item
    if (visible && !expanded) hasCollapsedBranch = true
    if (visible && expanded && item.loadState === 'unloaded') nextLoad ??= item.id
    const children = item.children?.length
      ? siblings(item.children, item.id, visible && expanded)
      : [{ id: item.id + ':loading', name: loadingLabel }]
    return { ...item, defaultExpanded: expanded, children }
  }

  function siblings(nodes: PolicyDependencyItem[], parentId: string, visible: boolean): TreeViewDataItem[] {
    const { visible: first, more, met, other } = partitionSiblings(nodes)
    const result = first.map((item) => row(item, visible))
    function appendGroup(kind: GroupKind, group: PolicyDependencyItem[]) {
      if (!group.length) return
      if (showAll) {
        result.push(...group.map((item) => row(item, visible)))
      } else {
        const id = parentId + ':group:' + kind
        const expanded = overrides.get(id) ?? false
        if (visible && !expanded) hiddenCount += group.length
        result.push({
          id,
          name: groupLabel(kind, group.length),
          defaultExpanded: expanded,
          children: group.map((item) => row(item, visible && expanded)),
        })
      }
    }
    appendGroup('more', more)
    appendGroup('met', met)
    return result.concat(other.map((item) => row(item, visible)))
  }

  const data = siblings(items, '', true)
  return { data, hiddenCount, hasCollapsedBranch, loadStates, nextLoad }
}
