/* Copyright Contributors to the Open Cluster Management project */

import {
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  Divider,
} from '@patternfly/react-core'
import { ReactNode } from 'react'
import { CatalogCardItemType, ICatalogCardDescription, ICatalogCardList } from './catalogTypes'
import { isPlainFact } from './catalogCardItemUtils'
import { CardList } from './renderLegacyCardItems'

function ListDescription({ item }: Readonly<{ item: ICatalogCardList }>) {
  if (isPlainFact(item)) {
    return <>{item.items[0].text}</>
  }
  return <CardList icon={item.icon} items={item.items} />
}

/** Opt-in layout for cards that set list.horizontal (e.g. kubevirt control-plane choice). */
export function renderHorizontalFactItems(items: (ICatalogCardDescription | ICatalogCardList)[]): ReactNode[] {
  const nodes: ReactNode[] = []
  let index = 0
  while (index < items.length) {
    const item = items[index]
    if (item.type === CatalogCardItemType.Description) {
      nodes.push(
        <DescriptionList key={`descriptionlist-${index}`}>
          <DescriptionListGroup>
            <span style={{ opacity: 0.9 }}>{item.description}</span>
          </DescriptionListGroup>
        </DescriptionList>
      )
      index += 1
      continue
    }

    if (item.horizontal) {
      const horizontalStart = index
      const horizontalItems: ICatalogCardList[] = []
      while (index < items.length) {
        const next = items[index]
        if (next.type !== CatalogCardItemType.List || !next.horizontal) {
          break
        }
        horizontalItems.push(next)
        index += 1
      }
      horizontalItems.forEach((listItem, horizontalIndex) => {
        const factKey = horizontalStart + horizontalIndex
        nodes.push(<Divider key={`horizontal-divider-${factKey}`} />)
        nodes.push(
          <DescriptionList
            key={`descriptionlist-horizontal-${factKey}`}
            isHorizontal
            isCompact
            style={{ paddingBlock: 'var(--pf-t--global--spacer--md)' }}
          >
            <DescriptionListGroup>
              <DescriptionListTerm>{listItem.title}</DescriptionListTerm>
              <DescriptionListDescription>
                <ListDescription item={listItem} />
              </DescriptionListDescription>
            </DescriptionListGroup>
          </DescriptionList>
        )
      })
      continue
    }

    nodes.push(
      <DescriptionList key={`descriptionlist-${index}`}>
        <DescriptionListGroup>
          <DescriptionListTerm>{item.title}</DescriptionListTerm>
          <DescriptionListDescription>
            <ListDescription item={item} />
          </DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>
    )
    index += 1
  }
  return nodes
}
