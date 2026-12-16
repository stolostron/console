/* Copyright Contributors to the Open Cluster Management project */

import { Button, Card, CardBody, CardTitle, Flex, FlexItem, Tooltip, TreeView } from '@patternfly/react-core'
import { Component, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from '~/lib/acm-i18next'
import { presentPolicyDependencyTree, type PolicyDependencyItem } from './policyDependencyTreePresentation'

interface PolicyDependencyTreeViewProps {
  items: PolicyDependencyItem[]
  onLoadChildren: (id: string) => void
  treeClassName?: string
}

type TreeBodyProps = { id: string; children: ReactNode }

/** Restore focus when an update regroups a row or removes the tree's header toggle. */
class DependencyTreeBody extends Component<TreeBodyProps> {
  getSnapshotBeforeUpdate() {
    const focused = document.activeElement
    if (!(focused instanceof HTMLElement)) return null
    const { id } = this.props
    const controlsTree = focused.getAttribute('aria-controls') === id
    return controlsTree || document.getElementById(id)?.contains(focused) ? focused : null
  }

  componentDidUpdate(_previousProps: TreeBodyProps, _previousState: unknown, focused: HTMLElement | null) {
    // PatternFly sets the first tab stop on mount. A regroup can remove that row while focus is elsewhere.
    const tree = document.getElementById(this.props.id)
    let entry = tree?.querySelector<HTMLButtonElement>('button[tabindex="0"]:not(:disabled):not([inert] *)')
    if (!entry) {
      entry = tree?.querySelector<HTMLButtonElement>('button:not(:disabled):not([inert] *)')
      if (entry) entry.tabIndex = 0
    }
    if (focused && document.activeElement === document.body) {
      const target = focused.isConnected && !focused.closest('[inert]') ? focused : entry
      target?.focus()
    }
  }

  render() {
    return <CardBody id={this.props.id}>{this.props.children}</CardBody>
  }
}

/** Mount a separate view for each cluster/template so expansion stays local to that tree. */
export function PolicyDependencyTreeView({
  items,
  onLoadChildren,
  treeClassName,
}: Readonly<PolicyDependencyTreeViewProps>) {
  const { t } = useTranslation()
  const treeId = useId()
  const [showAll, setShowAll] = useState(false)
  const [compactExpansion, setCompactExpansion] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [fullOverrides, setFullOverrides] = useState<ReadonlyMap<string, boolean>>(new Map())
  const overrides = showAll ? fullOverrides : compactExpansion
  const requested = useRef<object | string | undefined>(undefined)
  const plan = useMemo(
    () =>
      presentPolicyDependencyTree(
        items,
        showAll,
        overrides,
        (kind, count) =>
          kind === 'met' ? t('{{count}} met dependency', { count }) : t('{{count}} more dependency', { count }),
        t('Loading dependencies')
      ),
    [items, showAll, overrides, t]
  )

  // PatternFly keeps an automatically opened row expanded until the user collapses it.
  useEffect(() => {
    if (!showAll && plan.expansion !== compactExpansion) setCompactExpansion(plan.expansion)
  }, [compactExpansion, plan.expansion, showAll])

  // Advance one branch after traversal publishes the preceding branch's result. All reads,
  // caching, terminal states and per-branch concurrency remain the responsibility of traversal.
  useEffect(() => {
    if (requested.current !== undefined && plan.pendingLoads.has(requested.current)) return
    requested.current = plan.nextLoad?.key
    if (plan.nextLoad) onLoadChildren(plan.nextLoad.id)
  }, [plan, onLoadChildren])

  function setExpanded(id: string | undefined, expanded: boolean) {
    if (!id) return
    const update = showAll ? setFullOverrides : setCompactExpansion
    update((previous) => new Map(previous).set(id, expanded))
  }

  let buttonLabel = t('Show all')
  if (showAll) buttonLabel = t('Show less')
  else if (plan.hiddenCount) buttonLabel = t('Show all ({{count}})', { count: plan.hiddenCount })

  return items.length === 0 ? null : (
    <Card>
      <CardTitle>
        <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }}>
          <FlexItem>{t('Dependencies')}</FlexItem>
          {(showAll || plan.hiddenCount > 0 || plan.hasCollapsedBranch) && (
            <FlexItem>
              <Tooltip
                content={
                  showAll
                    ? t('Restore the previous branch expansion.')
                    : t('Expand nested branches as their dependencies load.')
                }
              >
                <Button
                  variant="link"
                  isInline
                  aria-expanded={showAll}
                  aria-controls={treeId}
                  onClick={() => {
                    setFullOverrides(new Map())
                    setShowAll(!showAll)
                  }}
                >
                  {buttonLabel}
                </Button>
              </Tooltip>
            </FlexItem>
          )}
        </Flex>
      </CardTitle>
      <DependencyTreeBody id={treeId}>
        <TreeView
          key={showAll ? 'full' : 'compact'}
          aria-label={t('Policy template dependencies')}
          className={treeClassName}
          data={plan.data}
          onExpand={(_event, item) => setExpanded(item.id, true)}
          onCollapse={(_event, item) => setExpanded(item.id, false)}
          hasGuides
        />
      </DependencyTreeBody>
    </Card>
  )
}
