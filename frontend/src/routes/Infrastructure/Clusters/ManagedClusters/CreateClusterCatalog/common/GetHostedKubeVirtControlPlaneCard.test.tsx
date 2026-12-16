/* Copyright Contributors to the Open Cluster Management project */
import { render } from '@testing-library/react'
import i18next from 'i18next'
import { CatalogCardItemType } from '~/ui-components/AcmCatalog'
import { DOC_LINKS } from '../../../../../../lib/doc-util'
import { getHostedKubeVirtControlPlaneCard } from './GetHostedKubeVirtControlPlaneCard'

const t = i18next.t.bind(i18next)

describe('getHostedKubeVirtControlPlaneCard', () => {
  it('builds the Hosted card with prototype facts and learn-more link', () => {
    const card = getHostedKubeVirtControlPlaneCard(t, () => {}, true)

    expect(card.id).toBe('hosted')
    expect(card.items?.[0]).toMatchObject({ type: CatalogCardItemType.Description })
    const listItems = (card.items || []).filter((item) => item.type === CatalogCardItemType.List)
    expect(listItems.map((item) => (item.type === CatalogCardItemType.List ? item.title : ''))).toEqual([
      'Choose when',
      'Control plane',
      'Worker nodes',
    ])
    expect(listItems.every((item) => item.type === CatalogCardItemType.List && item.horizontal)).toBe(true)
    expect(card.learnMore).toBe(DOC_LINKS.HYPERSHIFT_INTRO)
    expect(card.learnMoreLabel).toBe('Learn more about Hosted')
    expect(card.badge).toBeUndefined()
    expect(card.onClick).toBeDefined()
    expect(card.alertTitle).toBeUndefined()
  })

  it('keeps Hosted disabled with an alert when Hypershift is off', () => {
    const card = getHostedKubeVirtControlPlaneCard(t, () => {}, false, true)

    expect(card.onClick).toBeUndefined()
    expect(card.alertTitle).toBe('Hosted control plane operator must be enabled in order to continue')
    expect(card.alertContent).toBeDefined()
    const { container } = render(<>{card.alertContent}</>)
    expect(container.querySelector('a')).not.toBeNull()
  })

  it('does not show a Hosted alert before Hypershift status is loaded', () => {
    const card = getHostedKubeVirtControlPlaneCard(t, () => {}, false, false)

    expect(card.alertTitle).toBeUndefined()
    expect(card.alertContent).toBeUndefined()
  })
})
