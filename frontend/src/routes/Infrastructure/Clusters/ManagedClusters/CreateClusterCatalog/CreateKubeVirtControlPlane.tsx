/* Copyright Contributors to the Open Cluster Management project */
import { AcmCatalogPageHeader } from '~/ui-components/AcmCatalog'
import { useMemo } from 'react'
import { useIsHypershiftEnabled } from '../../../../../hooks/use-hypershift-enabled'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { NavigationPath, useBackCancelNavigation } from '../../../../../NavigationPath'
import { Provider } from '../../../../../ui-components'
import { getTypedCreateClusterPath } from '../ClusterInfrastructureType'
import { breadcrumbs } from './common/common'
import { GetControlPlane } from './common/GetControlPlane'
import { getHostedKubeVirtControlPlaneCard } from './common/GetHostedKubeVirtControlPlaneCard'

export function CreateKubeVirtControlPlane() {
  const [t] = useTranslation()
  const { nextStep, back, cancel } = useBackCancelNavigation()
  const [isHypershiftEnabled, hypershiftLoaded] = useIsHypershiftEnabled()

  const cards = useMemo(
    () => [
      getHostedKubeVirtControlPlaneCard(
        t,
        nextStep(getTypedCreateClusterPath(Provider.kubevirt)),
        isHypershiftEnabled,
        hypershiftLoaded
      ),
    ],
    [nextStep, t, isHypershiftEnabled, hypershiftLoaded]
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
