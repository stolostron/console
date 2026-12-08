/* Copyright Contributors to the Open Cluster Management project */
import { CatalogCardItemType, CatalogColor } from '~/ui-components/AcmCatalog'
import { DOC_LINKS } from '../../../../../../lib/doc-util'
import { getKubeVirtControlPlaneCard } from './GetKubeVirtControlPlaneCard'

describe('getKubeVirtControlPlaneCard', () => {
  it('maps facts to horizontal list items and wires learn-more', () => {
    const card = getKubeVirtControlPlaneCard({
      id: 'example',
      title: 'Example',
      description: 'Example description',
      facts: [
        { title: 'Choose when', text: 'When it fits.' },
        { title: 'Control plane', text: 'Where it runs.' },
      ],
      learnMore: DOC_LINKS.HYPERSHIFT_INTRO,
      learnMoreLabel: 'Learn more',
      onNext: () => {},
      enabled: true,
      alertTitle: 'Not used when enabled',
      alertDocLink: DOC_LINKS.HOSTED_ENABLE_FEATURE_AWS,
    })

    expect(card.id).toBe('example')
    expect(card.items?.[0]).toMatchObject({ type: CatalogCardItemType.Description })
    const listItems = (card.items || []).filter((item) => item.type === CatalogCardItemType.List)
    expect(listItems.map((item) => (item.type === CatalogCardItemType.List ? item.title : ''))).toEqual([
      'Choose when',
      'Control plane',
    ])
    expect(listItems.every((item) => item.type === CatalogCardItemType.List && item.horizontal)).toBe(true)
    expect(card.learnMore).toBe(DOC_LINKS.HYPERSHIFT_INTRO)
    expect(card.learnMoreLabel).toBe('Learn more')
    expect(card.onClick).toBeDefined()
    expect(card.alertTitle).toBeUndefined()
  })

  it('supports an optional badge', () => {
    const card = getKubeVirtControlPlaneCard({
      id: 'preview',
      title: 'Preview',
      description: 'Example card with a badge.',
      facts: [],
      learnMore: DOC_LINKS.HYPERSHIFT_INTRO,
      learnMoreLabel: 'Learn more',
      onNext: () => {},
      enabled: true,
      alertTitle: 'Not used when enabled',
      alertDocLink: DOC_LINKS.HOSTED_ENABLE_FEATURE_AWS,
      badge: 'Technology preview',
      badgeColor: CatalogColor.orange,
    })

    expect(card.badge).toBe('Technology preview')
    expect(card.badgeColor).toBe(CatalogColor.orange)
  })

  it('shows an alert only when loaded and disabled', () => {
    const disabledLoaded = getKubeVirtControlPlaneCard({
      id: 'example',
      title: 'Example',
      description: 'Example description',
      facts: [],
      learnMore: DOC_LINKS.HYPERSHIFT_INTRO,
      learnMoreLabel: 'Learn more',
      onNext: () => {},
      enabled: false,
      loaded: true,
      alertTitle: 'Operator must be enabled',
      alertDocLink: DOC_LINKS.HOSTED_ENABLE_FEATURE_AWS,
    })
    expect(disabledLoaded.onClick).toBeUndefined()
    expect(disabledLoaded.alertTitle).toBe('Operator must be enabled')

    const disabledLoading = getKubeVirtControlPlaneCard({
      id: 'example',
      title: 'Example',
      description: 'Example description',
      facts: [],
      learnMore: DOC_LINKS.HYPERSHIFT_INTRO,
      learnMoreLabel: 'Learn more',
      onNext: () => {},
      enabled: false,
      loaded: false,
      alertTitle: 'Operator must be enabled',
      alertDocLink: DOC_LINKS.HOSTED_ENABLE_FEATURE_AWS,
    })
    expect(disabledLoading.alertTitle).toBeUndefined()
    expect(disabledLoading.alertContent).toBeUndefined()
  })
})
