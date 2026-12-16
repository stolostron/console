/* Copyright Contributors to the Open Cluster Management project */
import { AcmCatalogPageHeader, CatalogColor } from '~/ui-components/AcmCatalog'
import { useMemo } from 'react'
import { useIsHypershiftEnabled } from '../../../../../hooks/use-hypershift-enabled'
import { useCheckCapoaKubeVirt } from '../../../../../hooks/use-check-capoa-kubevirt'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { DOC_LINKS } from '../../../../../lib/doc-util'
import { NavigationPath, useBackCancelNavigation } from '../../../../../NavigationPath'
import { Provider } from '../../../../../ui-components'
import { getTypedCreateClusterPath, KubeVirtInfrastructureType } from '../ClusterInfrastructureType'
import { breadcrumbs } from './common/common'
import { GetControlPlane } from './common/GetControlPlane'
import { getHostedKubeVirtControlPlaneCard } from './common/GetHostedKubeVirtControlPlaneCard'
import { getKubeVirtControlPlaneCard } from './common/GetKubeVirtControlPlaneCard'

export function CreateKubeVirtControlPlane() {
  const [t] = useTranslation()
  const { nextStep, back, cancel } = useBackCancelNavigation()
  const [isHypershiftEnabled, hypershiftLoaded] = useIsHypershiftEnabled()
  const { isCapoaKubeVirtEnabled, loaded: capoaLoaded } = useCheckCapoaKubeVirt()

  const cards = useMemo(
    () => [
      getHostedKubeVirtControlPlaneCard(
        t,
        nextStep(getTypedCreateClusterPath(Provider.kubevirt)),
        isHypershiftEnabled,
        hypershiftLoaded
      ),
      getKubeVirtControlPlaneCard({
        id: 'standalone',
        title: t('Standalone'),
        description: t('Run a full OpenShift cluster with a dedicated control plane on virtual machines.'),
        facts: [
          {
            title: t('Choose when'),
            text: t('You need a dedicated control plane and manage the cluster from within it.'),
          },
          {
            title: t('Control plane'),
            text: t('One or three virtual machines.'),
          },
          {
            title: t('Worker nodes'),
            text: t('Optional virtual machines.'),
          },
        ],
        learnMore: DOC_LINKS.OCP_CONTROL_PLANE_ARCHITECTURE,
        learnMoreLabel: t('Learn more about Standalone'),
        onNext: nextStep(getTypedCreateClusterPath(KubeVirtInfrastructureType.Standalone)),
        enabled: isCapoaKubeVirtEnabled,
        loaded: capoaLoaded,
        alertTitle: t(
          'Cluster API, Cluster API Provider for KubeVirt, and Cluster API Provider for OpenShift Assisted must be enabled and their deployments available in MultiCluster Engine to continue'
        ),
        alertDocLink: DOC_LINKS.MCE_ADVANCED_CONFIG,
        badge: t('Technology preview'),
        badgeColor: CatalogColor.orange,
      }),
    ],
    [nextStep, t, isHypershiftEnabled, hypershiftLoaded, isCapoaKubeVirtEnabled, capoaLoaded]
  )

  return (
    <GetControlPlane
      pageHeader={
        <AcmCatalogPageHeader
          title={t('Control plane type - {{hcType}}', { hcType: 'OpenShift Virtualization' })}
          description={t('Choose a control plane type for your cluster.')}
          breadcrumbs={breadcrumbs('OpenShift Virtualization', t)}
        />
      }
      cards={cards}
      onBack={back(NavigationPath.createCluster)}
      onCancel={cancel(NavigationPath.clusters)}
      cardWidth={600}
      catalogSectionBackgroundColor="var(--pf-t--global--background--color--secondary--default)"
    />
  )
}
