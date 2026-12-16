/* Copyright Contributors to the Open Cluster Management project */
import { CatalogCardItemType, CatalogColor, ICatalogCard } from '~/ui-components/AcmCatalog'
import { ViewDocumentationLink } from '../../../../../../lib/doc-util'

export type KubeVirtControlPlaneCardFact = {
  title: string
  text: string
}

export type KubeVirtControlPlaneCardProps = {
  id: string
  title: string
  description: string
  facts: KubeVirtControlPlaneCardFact[]
  learnMore: string
  learnMoreLabel: string
  onNext: () => void
  enabled: boolean
  loaded?: boolean
  alertTitle: string
  alertDocLink: string
  badge?: string
  badgeColor?: CatalogColor
}

export function getKubeVirtControlPlaneCard({
  id,
  title,
  description,
  facts,
  learnMore,
  learnMoreLabel,
  onNext,
  enabled,
  loaded = true,
  alertTitle,
  alertDocLink,
  badge,
  badgeColor,
}: KubeVirtControlPlaneCardProps): ICatalogCard {
  const showAlert = loaded && !enabled
  return {
    id,
    title,
    items: [
      {
        type: CatalogCardItemType.Description,
        description,
      },
      ...facts.map((fact) => ({
        type: CatalogCardItemType.List as const,
        title: fact.title,
        horizontal: true,
        items: [{ text: fact.text }],
      })),
    ],
    learnMore,
    learnMoreLabel,
    onClick: enabled ? onNext : undefined,
    alertTitle: showAlert ? alertTitle : undefined,
    alertVariant: 'info',
    alertContent: showAlert ? <ViewDocumentationLink doclink={alertDocLink} topPadding={false} /> : undefined,
    badge,
    badgeColor,
  }
}
