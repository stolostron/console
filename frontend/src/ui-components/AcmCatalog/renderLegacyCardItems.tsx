/* Copyright Contributors to the Open Cluster Management project */

import {
  Button,
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  List,
  ListItem,
  Popover,
} from '@patternfly/react-core'
import { OutlinedQuestionCircleIcon } from '@patternfly/react-icons'
import { ReactNode } from 'react'
import { CatalogCardItemType, ICatalogCardDescription, ICatalogCardList, ICatalogCardListItem } from './catalogTypes'

export function CardList({ items, icon }: Readonly<{ items: ICatalogCardListItem[]; icon?: React.ReactNode }>) {
  return (
    <List isPlain>
      {items.map((item, index) => (
        <ListItem key={`CardList-${index}`} icon={item.icon ?? icon} style={{ opacity: 0.85 }}>
          {item.text}
          {item.help && (
            <Popover headerContent={item.helpTitle} bodyContent={item.help}>
              <Button
                icon={<OutlinedQuestionCircleIcon />}
                variant="link"
                onClick={(event) => event.stopPropagation()}
                style={{ padding: 0, marginLeft: 'var(--pf-t--global--spacer--sm)', verticalAlign: 'middle' }}
              />
            </Popover>
          )}
          {item.subTitles?.map((subTitle) => (
            <p key={subTitle} style={{ margin: 0, lineHeight: 2, paddingLeft: 'var(--pf-t--global--spacer--md)' }}>
              - {subTitle}
            </p>
          ))}
        </ListItem>
      ))}
    </List>
  )
}

export function renderLegacyCardItems(items: (ICatalogCardDescription | ICatalogCardList)[]): ReactNode {
  return (
    <DescriptionList>
      {items.map((item, index) =>
        item.type === CatalogCardItemType.Description ? (
          <DescriptionList key={`descriptionlist-${index}`}>
            <DescriptionListGroup>
              <span style={{ opacity: 0.9 }}>{item.description}</span>
            </DescriptionListGroup>
          </DescriptionList>
        ) : (
          <DescriptionList
            key={`descriptionlist-${index}`}
            orientation={item.horizontal ? { sm: 'horizontal' } : undefined}
          >
            <DescriptionListGroup>
              <DescriptionListTerm>{item.title}</DescriptionListTerm>
              <DescriptionListDescription>
                <CardList icon={item.icon} items={item.items} />
              </DescriptionListDescription>
            </DescriptionListGroup>
          </DescriptionList>
        )
      )}
    </DescriptionList>
  )
}
