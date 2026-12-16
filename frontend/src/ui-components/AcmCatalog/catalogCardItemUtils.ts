/* Copyright Contributors to the Open Cluster Management project */

import { CatalogCardItemType, ICatalogCardDescription, ICatalogCardList } from './catalogTypes'

export function isPlainFact(item: ICatalogCardList): boolean {
  return item.items.length === 1 && !item.icon && !item.items[0].icon && !item.items[0].help && !item.items[0].subTitles
}

export function usesHorizontalFacts(items: (ICatalogCardDescription | ICatalogCardList)[]): boolean {
  return items.some((item) => item.type === CatalogCardItemType.List && item.horizontal)
}
