/* Copyright Contributors to the Open Cluster Management project */

import { memo } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from '~/lib/acm-i18next'
import { AcmAlert } from '~/ui-components/AcmAlert/AcmAlert'
import type { PolicyDependencyStatus } from './policyDependencyStatus'

function getTitle(
  { blockedClusterCount: count, totalClusterCount: total, unknownClusterCount }: PolicyDependencyStatus,
  t: TFunction
) {
  switch (true) {
    case unknownClusterCount > 0:
      return t('Policy inactive on at least {{count}} cluster', { count })
    case total === 1:
      return t('Policy inactive on {{count}} cluster', { count })
    case count === total:
      return t('Policy inactive on all {{count}} clusters', { count })
    default:
      return t('Policy inactive on {{count}} of {{total}} clusters', { count, total })
  }
}

function getMessage(
  {
    blockedClusterCount: count,
    totalClusterCount: total,
    activeClusterCount,
    unknownClusterCount,
  }: PolicyDependencyStatus,
  t: TFunction
) {
  const message = t('Resolve the not met dependencies to run this policy on the cluster.', { count })
  switch (true) {
    case count === total && total > 1:
      return t('Resolve the not met dependencies to run this policy across all clusters.')
    case unknownClusterCount === 0 && activeClusterCount > 0:
      return `${message} ${t('{{count}} cluster is currently active.', { count: activeClusterCount })}`
    default:
      return message
  }
}

function PolicyDependencyAlert(status: Readonly<PolicyDependencyStatus>) {
  const { t } = useTranslation()
  return (
    <div role="status">
      {status.blockedClusterCount > 0 && (
        <AcmAlert
          variant={status.isEnforced ? 'danger' : 'warning'}
          title={getTitle(status, t)}
          message={getMessage(status, t)}
          isInline
          noClose
          className="pf-v6-u-mb-md"
        />
      )}
    </div>
  )
}

export default memo(PolicyDependencyAlert)
