/* Copyright Contributors to the Open Cluster Management project */

import { useMultiClusterEngineComponents } from '~/hooks/use-multi-cluster-engine-components'

/** MCE component names required for Standalone (CAPOA+CAPK) OpenShift on OpenShift Virtualization. */
export const CAPOA_KUBEVIRT_REQUIRED_COMPONENTS = [
  'cluster-api',
  'cluster-api-provider-kubevirt-preview',
  'cluster-api-provider-openshift-assisted',
] as const

/** Unreleased stable CAPK name. MCE 5.1 reports only the preview component. */
const CAPK_COMPONENT_NAMES = ['cluster-api-provider-kubevirt-preview', 'cluster-api-provider-kubevirt'] as const

/**
 * Whether MCE has Cluster API + CAPK + CAPOA enabled and their deployments Available.
 * Used to gate the Standalone OCP-Virt create-cluster catalog card (ACM-49943).
 * enabled alone is configuration; ready comes from MCE status.components.
 */
export const useCheckCapoaKubeVirt = () => {
  const { components, loaded } = useMultiClusterEngineComponents()

  const isReady = (names: readonly string[]) =>
    names.some((name) =>
      components.some((component) => component.name === name && component.enabled && component.ready === true)
    )
  const missingComponents = CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.filter(
    (name) => !isReady(name === 'cluster-api-provider-kubevirt-preview' ? CAPK_COMPONENT_NAMES : [name])
  )

  return {
    isCapoaKubeVirtEnabled: missingComponents.length === 0,
    missingComponents,
    loaded,
  }
}
