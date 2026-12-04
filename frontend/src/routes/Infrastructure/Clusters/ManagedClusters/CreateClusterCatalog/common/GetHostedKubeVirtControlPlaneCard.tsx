/* Copyright Contributors to the Open Cluster Management project */
import type { TFunction } from 'i18next'
import { ICatalogCard } from '~/ui-components/AcmCatalog'
import { DOC_LINKS } from '../../../../../../lib/doc-util'
import { getKubeVirtControlPlaneCard } from './GetKubeVirtControlPlaneCard'

/** Hosted (HyperShift) control-plane choice card for OpenShift Virtualization. */
export function getHostedKubeVirtControlPlaneCard(
  t: TFunction,
  onNext: () => void,
  enabled: boolean,
  loaded = true
): ICatalogCard {
  return getKubeVirtControlPlaneCard({
    id: 'hosted',
    title: t('Hosted'),
    description: t('Run clusters with control planes as pods on a hosting cluster.'),
    facts: [
      {
        title: t('Choose when'),
        text: t('You need many clusters with lower resource use and faster provisioning.'),
      },
      {
        title: t('Control plane'),
        text: t('Pods on the hosting cluster.'),
      },
      {
        title: t('Worker nodes'),
        text: t('Virtual machines.'),
      },
    ],
    learnMore: DOC_LINKS.HYPERSHIFT_INTRO,
    learnMoreLabel: t('Learn more about Hosted'),
    onNext,
    enabled,
    loaded,
    alertTitle: t('Hosted control plane operator must be enabled in order to continue'),
    alertDocLink: DOC_LINKS.HOSTED_ENABLE_FEATURE_AWS,
  })
}
