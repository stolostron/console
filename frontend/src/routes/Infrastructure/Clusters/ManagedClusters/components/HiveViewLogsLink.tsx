/* Copyright Contributors to the Open Cluster Management project */

import { useContext } from 'react'
import { ExternalLinkAltIcon } from '@patternfly/react-icons'
import { Tooltip } from '@patternfly/react-core'
import { useTranslation } from '~/lib/acm-i18next'
import { PluginContext } from '~/lib/PluginContext'
import { type ConfigMap, type Pod } from '~/resources'
import { type Cluster, ClusterStatus, getLatest } from '~/resources/utils'
import { AcmButton } from '~/ui-components'

export function useHiveLogsUrl(cluster: Cluster, configMaps: ConfigMap[]) {
  const {
    ocpApi: { useK8sWatchResource },
  } = useContext(PluginContext)

  const matchLabels: Record<string, string> = {
    'hive.openshift.io/cluster-deployment-name': cluster.name!,
  }
  if (cluster.status === ClusterStatus.creating) {
    matchLabels['hive.openshift.io/job-type'] = 'provision'
  } else if (cluster.status === ClusterStatus.destroying) {
    matchLabels['job-name'] = `${cluster.name}-uninstall`
  }

  const [pods, loaded] = useK8sWatchResource({
    groupVersionKind: { version: 'v1', kind: 'Pod' },
    namespace: cluster.namespace,
    selector: { matchLabels },
    isList: true,
  })

  const pod = loaded && Array.isArray(pods) ? getLatest<Pod>(pods as Pod[], 'metadata.creationTimestamp') : undefined
  const podName = pod?.metadata?.name
  const consoleUrl = configMaps.find((cm) => cm.metadata.name === 'console-public')?.data?.consoleURL

  if (podName && consoleUrl) {
    return `${consoleUrl}/k8s/ns/${cluster.namespace}/pods/${podName}/logs`
  }
  return undefined
}

export function HiveViewLogsLink({
  cluster,
  configMaps,
}: Readonly<{
  cluster: Cluster
  configMaps: ConfigMap[]
}>) {
  const { t } = useTranslation()
  const logsUrl = useHiveLogsUrl(cluster, configMaps)

  const button = (
    <AcmButton
      style={{ padding: 0, fontSize: 'inherit' }}
      variant="link"
      component="a"
      href={logsUrl}
      target="_blank"
      rel="noreferrer"
      isDisabled={!logsUrl}
      role="link"
      icon={<ExternalLinkAltIcon />}
      iconPosition="right"
    >
      {t('view.logs')}
    </AcmButton>
  )

  if (logsUrl) {
    return button
  }

  return <Tooltip content={t('No logs available')}>{button}</Tooltip>
}
