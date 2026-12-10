/* Copyright Contributors to the Open Cluster Management project */

import { Button, Card, CardBody, CardTitle, Flex, FlexItem, Tooltip, TreeView } from '@patternfly/react-core'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from '~/lib/acm-i18next'
import { presentPolicyDependencyTree, type PolicyDependencyItem } from './policyDependencyTreePresentation'

interface PolicyDependencyTreeViewProps {
  items: PolicyDependencyItem[]
  onLoadChildren: (id: string) => void
  treeClassName?: string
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
  const [compactOverrides, setCompactOverrides] = useState(new Map<string, boolean>())
  const [fullOverrides, setFullOverrides] = useState(new Map<string, boolean>())
  const overrides = showAll ? fullOverrides : compactOverrides
  const requested = useRef<string | undefined>(undefined)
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

  // Advance one branch after traversal publishes the preceding branch's result. All reads,
  // caching, terminal states and per-branch concurrency remain the responsibility of traversal.
  useEffect(() => {
    if (requested.current && plan.loadStates.has(requested.current)) return
    requested.current = plan.nextLoad
    if (plan.nextLoad) onLoadChildren(plan.nextLoad)
  }, [plan, onLoadChildren])

  function setExpanded(id: string | undefined, expanded: boolean) {
    if (!id) return
    const update = showAll ? setFullOverrides : setCompactOverrides
    update((previous) => new Map(previous).set(id, expanded))
  }

  let buttonLabel = t('Show all')
  if (showAll) buttonLabel = t('Show less')
  else if (plan.hiddenCount) buttonLabel = t('Show all ({{count}})', { count: plan.hiddenCount })

  return (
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
      <CardBody id={treeId}>
        <TreeView
          key={showAll ? 'full' : 'compact'}
          aria-label={t('Policy template dependencies')}
          className={treeClassName}
          data={plan.data}
          onExpand={(_event, item) => setExpanded(item.id, true)}
          onCollapse={(_event, item) => setExpanded(item.id, false)}
          hasGuides
          hasSelectableNodes
        />
      </CardBody>
    </Card>
  )
}
