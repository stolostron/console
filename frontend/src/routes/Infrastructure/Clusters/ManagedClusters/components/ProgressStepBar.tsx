/* Copyright Contributors to the Open Cluster Management project */
import { type AnsibleHookRun, ClusterCurator, getLatestAnsibleHook, getMostRecentAnsibleJobPod } from '~/resources'
import { ClusterStatus } from '../../../../../resources/utils'
import { getFailedCuratorJobName } from '../../../../../resources/utils/status-conditions'
import { AcmProgressTracker, getStatusLabel, ProgressTrackerStep, StatusType } from '../../../../../ui-components'
import { Card, CardBody } from '@patternfly/react-core'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { DOC_LINKS } from '../../../../../lib/doc-util'
import { useClusterDetailsContext } from '../ClusterDetails/ClusterDetails'
import { useHiveLogsUrl } from './HiveViewLogsLink'
import { useSharedAtoms, useSharedValue } from '../../../../../shared-atoms'
import { launchToOCP } from '../../../../../lib/ocp-utils'

export function ProgressStepBar() {
  const { t } = useTranslation()
  const { cluster, clusterDeployment } = useClusterDetailsContext()
  const { ansibleJobState, ansibleWorkflowState, clusterCuratorsState, configMapsState } = useSharedAtoms()
  const curators = useSharedValue(clusterCuratorsState)
  const ansibleJobs = useSharedValue(ansibleJobState)
  const ansibleWorkflows = useSharedValue(ansibleWorkflowState)
  const configMaps = useSharedValue(configMapsState)
  const hiveLogsUrl = useHiveLogsUrl(cluster, configMaps)
  const latestJobs = cluster.namespace
    ? getLatestAnsibleHook(ansibleJobs, ansibleWorkflows, cluster.namespace)
    : { prehook: undefined, posthook: undefined }
  const curator = curators.find(
    (curator) => curator.metadata.name === cluster.name && curator.metadata.namespace == cluster?.namespace
  )

  const installStatus = [
    ClusterStatus.prehookjob,
    ClusterStatus.prehookfailed,
    ClusterStatus.creating,
    ClusterStatus.provisionfailed,
    ClusterStatus.posthookjob,
    ClusterStatus.posthookfailed,
  ]

  if (
    installStatus.includes(cluster.status) ||
    (clusterDeployment && // Creation flow only valid when there is a ClusterDeployment
      clusterDeployment?.status?.powerState !== 'Running' && // if ClusterDeployment is already running, this is a re-import
      [ClusterStatus.importing, ClusterStatus.importfailed].includes(cluster.status))
  ) {
    // hook state
    const prehooks = curator?.spec?.install?.prehook?.length
    const posthooks = curator?.spec?.install?.posthook?.length
    let creatingStatus = StatusType.pending
    let prehookStatus = StatusType.pending
    let posthookStatus: StatusType | undefined = undefined
    let importStatus = StatusType.pending

    switch (cluster?.status) {
      case ClusterStatus.posthookjob:
        posthookStatus = StatusType.progress
        break
      case ClusterStatus.posthookfailed:
        posthookStatus = StatusType.danger
        break
      default: {
        if (posthooks) {
          posthookStatus = StatusType.empty
        } else {
          posthookStatus = StatusType.pending
        }
      }
    }

    switch (cluster?.status) {
      case ClusterStatus.importing:
        importStatus = StatusType.progress
        break
      case ClusterStatus.importfailed:
        importStatus = StatusType.danger
        break
      default: {
        if (posthookStatus === StatusType.progress || posthookStatus === StatusType.danger) {
          importStatus = StatusType.healthy
        } else {
          importStatus = StatusType.empty
        }
      }
    }

    // creating
    switch (cluster?.status) {
      case ClusterStatus.creating:
        creatingStatus = StatusType.progress
        break
      case ClusterStatus.provisionfailed:
        creatingStatus = StatusType.danger
        break
      default: {
        if (importStatus !== StatusType.empty) {
          creatingStatus = StatusType.healthy
        } else {
          creatingStatus = StatusType.empty
        }
      }
    }

    // prehook
    switch (cluster?.status) {
      case ClusterStatus.prehookjob:
        prehookStatus = StatusType.progress
        break
      case ClusterStatus.prehookfailed:
        prehookStatus = StatusType.danger
        break
      default:
        prehookStatus = StatusType.healthy
    }

    const provisionStatus: string[] = [
      ClusterStatus.creating,
      ClusterStatus.provisionfailed,
      ClusterStatus.importing,
      ClusterStatus.importfailed,
      ClusterStatus.posthookjob,
      ClusterStatus.posthookfailed,
    ]
    const steps: ProgressTrackerStep[] = [
      {
        statusType: prehookStatus,
        statusText: t('status.prehook'),
        statusSubtitle: prehooks ? getStatusLabel(prehookStatus, t) : t('status.subtitle.nojobs'),
        stepID: 'prehook',
        // will render link when prehook job url is defined or when there are no job hooks setup
        ...((!!prehooks || (!prehooks && !posthooks)) && {
          link: {
            linkName: !prehooks && !posthooks ? t('status.link.info') : t('status.link.logs'),
            // TODO: add ansible documentation url
            linkUrl: !prehooks && !posthooks ? DOC_LINKS.ANSIBLE_JOBS : latestJobs.prehook?.result?.url,
            isDisabled: isPrehookLinkDisabled(prehooks, posthooks, latestJobs, curator),
            linkCallback: !latestJobs.prehook?.result?.url
              ? () => {
                  if (curator) {
                    launchJobLogs(curator)
                  }
                }
              : undefined,
          },
        }),
      },
      {
        statusType: creatingStatus,
        statusText: t('status.install.text'),
        statusSubtitle: getStatusLabel(creatingStatus, t),
        stepID: 'install',
        ...(provisionStatus.includes(cluster.status) && {
          link: {
            linkName: t('status.link.logs'),
            ...(cluster?.isHypershift
              ? {
                  linkCallback: () => {
                    const url = `k8s/ns/${cluster.hypershift?.hostingNamespace}-${cluster.name}/pods`
                    launchToOCP(url)
                  },
                }
              : { linkUrl: hiveLogsUrl }),
          },
        }),
      },
      {
        statusType: importStatus,
        stepID: 'import',
        statusText: t('status.import.text'),
        statusSubtitle: getStatusLabel(importStatus, t),
      },
      {
        statusType: posthookStatus,
        stepID: 'posthook',
        statusText: t('status.posthook'),
        statusSubtitle: posthooks ? getStatusLabel(posthookStatus, t) : t('status.subtitle.nojobs'),
        ...(posthooks &&
          (cluster?.status === 'posthookjob' ||
            cluster?.status === 'posthookfailed' ||
            latestJobs.posthook?.result?.url) && {
            link: {
              linkName: t('status.link.logs'),
              linkUrl: latestJobs.posthook?.result?.url,
              isDisabled: isPosthookLinkDisabled(latestJobs, curator),
              linkCallback: !latestJobs.posthook?.result?.url
                ? () => {
                    if (curator) {
                      launchJobLogs(curator)
                    }
                  }
                : undefined,
            },
          }),
      },
    ]

    let completedSteps = 0
    steps.forEach((step, index) => {
      if (step.statusType === StatusType.progress) completedSteps = index
    })

    return (
      <div style={{ marginBottom: '24px' }}>
        <Card>
          <CardBody>
            <AcmProgressTracker
              Title={t('status.stepbar.title')}
              Subtitle={t('status.stepbar.subtitle', { stepsDone: completedSteps, steps: steps.length })}
              isStacked={false}
              steps={steps}
              isCentered={true}
            ></AcmProgressTracker>
          </CardBody>
        </Card>
      </div>
    )
  }
  return null
}

export function launchJobLogs(curator: ClusterCurator | undefined) {
  if (curator?.status?.conditions) {
    const jobName = getFailedCuratorJobName(curator.metadata.name!, curator.status.conditions)
    const jobPodResponse = getMostRecentAnsibleJobPod(curator?.metadata.namespace!, jobName!)
    void jobPodResponse.then((pod) => {
      launchToOCP(`k8s/ns/${curator.metadata.name}/pods/${pod?.metadata.name}/logs`)
    })
  }
}

export function jobPodsStillAvailable(curator: ClusterCurator | undefined) {
  const failurePodTransitionTime = curator?.status?.conditions?.find(
    (c) => c.type === 'clustercurator-job'
  )?.lastTransitionTime

  if (!failurePodTransitionTime) {
    return false
  }
  const podCompletionTime = new Date(failurePodTransitionTime)
  const currentTime = new Date()
  const hoursSincePodFailure = Math.floor((currentTime.getTime() - podCompletionTime.getTime()) / 1000 / 60 / 60)
  return hoursSincePodFailure < 1
}
export const isPrehookLinkDisabled = (
  prehooks: number | undefined,
  posthooks: number | undefined,
  latestJobs: {
    prehook: AnsibleHookRun | undefined
    posthook: AnsibleHookRun | undefined
  },
  curator: ClusterCurator | undefined
) => {
  // if no jobs are defined we surface a link to the automation docs
  if (!prehooks && !posthooks) {
    return false
  }
  if (!prehooks && !!posthooks) {
    return true
  }
  // if there are prehooks, an undefined url, an error in latest job status, and the pods are avaiable,
  // enable link to pods
  if (!!prehooks && latestJobs.prehook?.result?.url === undefined) {
    if (latestJobs.prehook?.result?.status === 'error' && jobPodsStillAvailable(curator)) {
      return false
    }
    return true
  }
  return false
}

export const isPosthookLinkDisabled = (
  latestJobs: {
    prehook: AnsibleHookRun | undefined
    posthook: AnsibleHookRun | undefined
  },
  curator: ClusterCurator | undefined
) => {
  if (
    latestJobs.posthook?.result?.url ||
    (latestJobs.posthook?.result?.status === 'error' && jobPodsStillAvailable(curator))
  ) {
    return false
  }
  return true
}
