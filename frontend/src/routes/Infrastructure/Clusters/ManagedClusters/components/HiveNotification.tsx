/* Copyright Contributors to the Open Cluster Management project */

import { css } from '@emotion/css'
import {
  ClusterDeploymentKind,
  ClusterPoolKind,
  ClusterProvision,
  ConfigMap,
  getHivePod,
  listPods,
} from '../../../../../resources'
import { Cluster, ClusterStatus, getLatest, getProvisionNotification } from '../../../../../resources/utils'
import { AcmAlert, AcmButton, Provider } from '../../../../../ui-components'
import { AlertVariant, ButtonVariant } from '@patternfly/react-core'
import { ExternalLinkAltIcon } from '@patternfly/react-icons'
import { Fragment } from 'react'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { useClusterDetailsContext } from '../ClusterDetails/ClusterDetails'
import { useSharedAtoms, useSharedValue } from '../../../../../shared-atoms'

const logsButton = css({
  padding: 0,
  fontSize: '14px',
  marginLeft: '4px',
  '& svg': {
    width: '12px',
  },
})

export function HiveNotification() {
  const { cluster } = useClusterDetailsContext()
  const { t } = useTranslation()
  const { clusterProvisionsState, configMapsState } = useSharedAtoms()
  const clusterProvisions = useSharedValue(clusterProvisionsState)
  const configMaps = useSharedValue(configMapsState)

  const clusterProvisionList = clusterProvisions.filter((cp) => cp.metadata.namespace === cluster?.namespace)
  const latestClusterProvision = getLatest<ClusterProvision>(clusterProvisionList, 'metadata.creationTimestamp')
  const provisionFailedCondition = latestClusterProvision?.status?.conditions.find(
    (c) => c.type === 'ClusterProvisionFailed'
  )
  const clusterProvisionStatus =
    provisionFailedCondition?.status === 'True' ? provisionFailedCondition.message : cluster.statusMessage

  const provisionStatuses: string[] = [
    ClusterStatus.destroying,
    ClusterStatus.provisionfailed,
    ClusterStatus.deprovisionfailed,
  ]

  if (cluster?.isHypershift) {
    return null
  }

  if (!provisionStatuses.includes(/* istanbul ignore next */ cluster?.status ?? '')) {
    return null
  }

  if (cluster.statusMessage) {
    return null
  }

  if (
    cluster?.provider &&
    [Provider.hostinventory, Provider.nutanix].includes(cluster.provider) &&
    (cluster?.status === ClusterStatus.provisionfailed || cluster?.status === ClusterStatus.deprovisionfailed)
  ) {
    return null
  }

  return (
    <div style={{ marginBottom: '1rem' }} id={`hive-notification-${cluster?.status}`}>
      <AcmAlert
        isInline
        variant={
          cluster?.status === ClusterStatus.provisionfailed || cluster?.status === ClusterStatus.deprovisionfailed
            ? AlertVariant.danger
            : AlertVariant.info
        }
        title={
          <Fragment>
            {getProvisionNotification(cluster?.status, t)}
            <AcmButton
              onClick={() => launchLogs(cluster, configMaps)}
              variant={ButtonVariant.link}
              role="link"
              id="view-logs"
              className={logsButton}
              icon={<ExternalLinkAltIcon />}
              iconPosition="right"
            >
              {t('view.logs')}
            </AcmButton>
          </Fragment>
        }
        message={formatHiveLogText(clusterProvisionStatus)}
      />
    </div>
  )
}

const CAPOA_KUBEVIRT_PROVISIONER = 'capoa-kubevirt'

function isStandaloneCapoaCluster(cluster: Cluster) {
  return cluster.annotations?.['cluster.open-cluster-management.io/provisioner'] === CAPOA_KUBEVIRT_PROVISIONER
}

export function launchLogs(cluster: Cluster, configMaps: ConfigMap[]) {
  const openShiftConsoleConfig = configMaps.find((configmap) => configmap.metadata.name === 'console-public')
  const openShiftConsoleUrl = openShiftConsoleConfig?.data?.consoleURL
  if (cluster && cluster.name && cluster.namespace && openShiftConsoleUrl) {
    const namespace = cluster.namespace
    const podListUrl = `${openShiftConsoleUrl}/k8s/ns/${namespace}/pods`
    void getHivePod(namespace, cluster.name, cluster.status)
      .then(async (job) => {
        let podName = job?.metadata.name
        // Hive selects a job by label. Guessing the newest pod can open a leftover provision job.
        if (!podName && isStandaloneCapoaCluster(cluster)) {
          const pods = await listPods(namespace).promise
          podName = getLatest(pods, 'metadata.creationTimestamp')?.metadata.name
        }
        const path = podName ? `/k8s/ns/${namespace}/pods/${podName}/logs` : `/k8s/ns/${namespace}/pods`
        window.open(`${openShiftConsoleUrl}${path}`)
      })
      .catch(() => window.open(podListUrl))
  }
}

export function launchToYaml(cluster: Cluster, configMaps: ConfigMap[]) {
  let kind = ClusterDeploymentKind
  let namespace = cluster.namespace
  let name = cluster.name
  if (cluster.hive.clusterPool) {
    kind = ClusterPoolKind
    name = cluster.hive.clusterPool
    namespace = cluster.hive.clusterPoolNamespace
  }
  const openShiftConsoleConfig = configMaps.find((configmap) => configmap.metadata.name === 'console-public')
  const openShiftConsoleUrl = openShiftConsoleConfig?.data?.consoleURL
  window.open(`${openShiftConsoleUrl}/k8s/ns/${namespace}/hive.openshift.io~v1~${kind}/${name}/yaml`)
}

export function formatHiveLogText(message: string | undefined) {
  if (typeof message === 'string') {
    const messageArray = message.split('\n')
    if (messageArray.length > 9) {
      message = `${messageArray.slice(0, 9).join('\n')}...`
    }
  }
  return message
}
