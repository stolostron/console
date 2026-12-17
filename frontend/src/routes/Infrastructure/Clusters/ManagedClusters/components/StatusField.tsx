/* Copyright Contributors to the Open Cluster Management project */
import { useContext } from 'react'
import { type AnsibleHookRun, getLatestAnsibleHook, type ConfigMap, type Pod } from '~/resources'
import {
  Cluster,
  ClusterStatus,
  getClusterStatusLabel,
  getClusterStatusType,
  getLatest,
} from '../../../../../resources/utils'
import { AcmButton, AcmInlineStatus, Provider } from '../../../../../ui-components'
import { ExternalLinkAltIcon, DownloadIcon } from '@patternfly/react-icons'
import { Trans, useTranslation } from '../../../../../lib/acm-i18next'
import { Link, generatePath, useLocation } from 'react-router'
import { getClusterNavPath, NavigationPath } from '../../../../../NavigationPath'
import { ClusterStatusMessageAlert } from './ClusterStatusMessageAlert'
import { launchToYaml } from './HiveNotification'
import { ButtonVariant, Button, Tooltip } from '@patternfly/react-core'
import { useAgentClusterInstall } from '../CreateCluster/components/assisted-installer/utils'
import { useSharedAtoms, useSharedValue } from '../../../../../shared-atoms'
import { PluginContext } from '../../../../../lib/PluginContext'
import { launchToOCP } from '../../../../../lib/ocp-utils'
import { isPosthookLinkDisabled, isPrehookLinkDisabled, jobPodsStillAvailable, launchJobLogs } from './ProgressStepBar'
import { LogsDownloadButton } from '@openshift-assisted/ui-lib/cim'
import { DOC_LINKS } from '../../../../../lib/doc-util'

const CLUSTER_STATUS_MESSAGE_I18N_KEYS: Record<ClusterStatus, string> = {
  pending: 'status.pending.message',
  destroying: 'status.destroying.message',
  creating: 'status.creating.message',
  notstarted: 'status.notstarted.message',
  provisionfailed: 'status.provisionfailed.message',
  deprovisionfailed: 'status.deprovisionfailed.message',
  failed: 'status.failed.message',
  detached: 'status.detached.message',
  detaching: 'status.detaching.message',
  notaccepted: 'status.notaccepted.message',
  needsapproval: 'status.needsapproval.message',
  pendingimport: 'status.pendingimport.message',
  importing: 'status.importing.message',
  ready: 'status.ready.message',
  offline: 'status.offline.message',
  hibernating: 'status.hibernating.message',
  stopping: 'status.stopping.message',
  resuming: 'status.resuming.message',
  degraded: 'status.degraded.message',
  unknown: 'status.unknown.message',
  prehookjob: 'status.prehookjob.message',
  prehookfailed: 'status.prehookfailed.message',
  posthookjob: 'status.posthookjob.message',
  posthookfailed: 'status.posthookfailed.message',
  importfailed: 'status.importfailed.message',
  draft: 'status.draft.message',
  running: 'status.running.message',
  upgradefailed: 'status.upgradefailed.message',
  unreachable: 'status.unreachable.message',
}

export function StatusField(props: { cluster: Cluster }) {
  const { t } = useTranslation()
  const location = useLocation()
  const { ansibleJobState, ansibleWorkflowState, configMapsState, clusterCuratorsState } = useSharedAtoms()
  const configMaps = useSharedValue(configMapsState)
  const ansibleJobs = useSharedValue(ansibleJobState)
  const ansibleWorkflows = useSharedValue(ansibleWorkflowState)
  const latestJob = props.cluster?.namespace
    ? getLatestAnsibleHook(ansibleJobs, ansibleWorkflows, props.cluster.namespace)
    : { prehook: undefined, posthook: undefined }
  const agentClusterInstall = useAgentClusterInstall({
    name: props.cluster?.name!,
    namespace: props.cluster?.namespace!,
  })
  const curators = useSharedValue(clusterCuratorsState)
  const curator = curators.find(
    (curator) => curator.metadata.name === props.cluster?.name && curator.metadata.namespace == props.cluster?.namespace
  )
  const prehooks = curator?.spec?.install?.prehook?.length
  const posthooks = curator?.spec?.install?.posthook?.length

  const isHybrid =
    props.cluster?.provider &&
    [Provider.hostinventory, Provider.nutanix].includes(props.cluster?.provider) &&
    !props.cluster?.isHypershift
  const type = getClusterStatusType(props.cluster.status)

  let hasAction = false
  let Action = () => <></>
  let header = ''

  const launchToLogs = (hookRun: AnsibleHookRun | undefined) => {
    if (hookRun?.result?.url) {
      return window.open(hookRun.result.url)
    }
    if (hookRun?.result?.status === 'error' && jobPodsStillAvailable(curator)) {
      return launchJobLogs(curator)
    }
  }

  switch (props.cluster?.status) {
    case ClusterStatus.notstarted:
      hasAction = true
      Action = () => (
        <AcmButton
          style={{ padding: 0, fontSize: 'inherit' }}
          key={props.cluster.name}
          onClick={() => launchToYaml(props.cluster, configMaps)}
          variant="link"
          role="link"
          icon={<ExternalLinkAltIcon />}
          iconPosition="right"
        >
          {t('view.yaml')}
        </AcmButton>
      )
      break
    case ClusterStatus.prehookjob:
    case ClusterStatus.prehookfailed:
      hasAction = true
      Action = () => (
        <AcmButton
          style={{ padding: 0, fontSize: 'inherit' }}
          key={props.cluster.name}
          onClick={() => launchToLogs(latestJob.prehook)}
          variant="link"
          role="link"
          icon={<ExternalLinkAltIcon />}
          iconPosition="right"
          isDisabled={isPrehookLinkDisabled(prehooks, posthooks, latestJob, curator)}
        >
          {t('view.logs')}
        </AcmButton>
      )
      break
    case ClusterStatus.posthookjob:
    case ClusterStatus.posthookfailed:
      hasAction = true
      Action = () => (
        <AcmButton
          style={{ padding: 0, fontSize: 'inherit' }}
          key={props.cluster.name}
          onClick={() => launchToLogs(latestJob.posthook)}
          variant="link"
          role="link"
          icon={<ExternalLinkAltIcon />}
          iconPosition="right"
          isDisabled={isPosthookLinkDisabled(latestJob, curator)}
        >
          {t('view.logs')}
        </AcmButton>
      )
      break
    case ClusterStatus.creating:
    case ClusterStatus.destroying:
    case ClusterStatus.provisionfailed:
      hasAction = true
      if (isHybrid) {
        Action = () => (
          <LogsDownloadButton
            Component={(props) => <Button {...props} icon={<DownloadIcon />} iconPosition="right" isInline />}
            id="cluster-logs-button"
            agentClusterInstall={agentClusterInstall}
            variant={ButtonVariant.link}
          />
        )
      } else if (props.cluster.isHypershift) {
        const url = `k8s/ns/${props.cluster.hypershift?.hostingNamespace}-${props.cluster.name}/pods`
        Action = () => (
          <AcmButton
            style={{ padding: 0, fontSize: 'inherit' }}
            key={props.cluster.name}
            onClick={() => launchToOCP(url)}
            variant="link"
            role="link"
            icon={<ExternalLinkAltIcon />}
            iconPosition="right"
          >
            {t('view.logs')}
          </AcmButton>
        )
      } else {
        Action = () => <HiveViewLogsLink cluster={props.cluster} configMaps={configMaps} />
      }

      break
    case ClusterStatus.degraded:
      hasAction = true
      Action = () => (
        <Link to={getClusterNavPath(NavigationPath.clusterSettings, props.cluster)}>{t('view.addons')}</Link>
      )
      break
    case ClusterStatus.draft:
      hasAction = true
      Action = () => (
        <Link
          to={generatePath(NavigationPath.editCluster, {
            namespace: props.cluster?.namespace!,
            name: props.cluster?.name!,
          })}
        >
          {t('Continue cluster configuration')}
        </Link>
      )
      break
    case ClusterStatus.pendingimport:
      header = t('Cluster is pending import')
      if (!location.pathname.endsWith('/overview')) {
        hasAction = true
        Action = () => (
          <Link
            to={generatePath(NavigationPath.clusterOverview, {
              namespace: props.cluster.namespace!,
              name: props.cluster.name,
            })}
          >
            {t('Go to Overview')}
          </Link>
        )
      }

      break
    case ClusterStatus.unknown:
    case ClusterStatus.unreachable:
      hasAction = true
      Action = () => (
        <>
          {addDocsActions([
            {
              title: t('How do I troubleshoot a certificate authority failure?'),
              link: DOC_LINKS.TROUBLESHOOTING_CERTIFICATE_AUTHORITY_ERROR,
            },
            {
              title: t('How do I troubleshoot a cluster import failure?'),
              link: DOC_LINKS.TROUBLESHOOTING_CLUSTER_IMPORT_FAILURE,
            },
            { title: t('How do I configure the managed network?'), link: DOC_LINKS.MANAGED_NETWORK_CONFIG },
          ])}
        </>
      )
      break
  }
  /*
        t('status.creating.message')
        t('status.degraded.message')
        t('status.deprovisionfailed.message')
        t('status.destroying.message')
        t('status.detached.message')
        t('status.detaching.message')
        t('status.draft.message')
        t('status.failed.message')
        t('status.hibernating.message')
        t('status.importfailed.message')
        t('status.importing.message')
        t('status.needsapproval.message')
        t('status.notaccepted.message')
        t('status.notstarted.message')
        t('status.offline.message')
        t('status.pending.message')
        t('status.pendingimport.message')
        t('status.posthookfailed.message')
        t('status.posthookjob.message')
        t('status.prehookfailed.message')
        t('status.prehookjob.message')
        t('status.provisionfailed.message')
        t('status.ready.message')
        t('status.resuming.message')
        t('status.running.message')
        t('status.stopping.message')
        t('status.unknown.message')
        t('status.unreachable.message')
        t('status.upgradefailed.message')
    */

  return (
    <AcmInlineStatus
      type={type}
      status={getClusterStatusLabel(props.cluster?.status, t)}
      popover={{
        maxWidth: '448px',
        bodyContent: (
          <>
            <Trans i18nKey={CLUSTER_STATUS_MESSAGE_I18N_KEYS[props.cluster.status]} components={{ bold: <strong /> }} />
            <ClusterStatusMessageAlert cluster={props.cluster!} padTop />
          </>
        ),
        footerContent: hasAction && <Action />,
        headerContent: header,
        showClose: false,
      }}
    />
  )

  function addDocsActions(docs: { title: string; link: string }[]) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        {docs.map((doc) => (
          <a key={doc.title} href={doc.link} target="_blank" rel="noreferrer">
            {doc.title}
          </a>
        ))}
      </div>
    )
  }
}

function HiveViewLogsLink({
  cluster,
  configMaps,
}: Readonly<{
  cluster: Cluster
  configMaps: ConfigMap[]
}>) {
  const { t } = useTranslation()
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
  const hasLogs = !!podName && !!consoleUrl

  const button = (
    <AcmButton
      style={{ padding: 0, fontSize: 'inherit' }}
      key={cluster.name}
      isDisabled={!hasLogs}
      onClick={() => {
        if (hasLogs) {
          window.open(`${consoleUrl}/k8s/ns/${cluster.namespace}/pods/${podName}/logs`)
        }
      }}
      variant="link"
      role="link"
      icon={<ExternalLinkAltIcon />}
      iconPosition="right"
    >
      {t('view.logs')}
    </AcmButton>
  )

  if (hasLogs) {
    return button
  }

  return <Tooltip content={t('No logs available')}>{button}</Tooltip>
}
