/* Copyright Contributors to the Open Cluster Management project */
import {
  Alert,
  AlertVariant,
  EmptyState,
  EmptyStateBody,
  EmptyStateVariant,
  Icon,
  PageSection,
  Title,
  Tooltip,
} from '@patternfly/react-core'
import { CheckCircleIcon, ExclamationCircleIcon, ExclamationTriangleIcon, LockIcon } from '@patternfly/react-icons'
import { AcmEmptyState, AcmTable, AcmTableStateProvider, compareStrings } from '../../../../ui-components'
import { ReactNode, useMemo } from 'react'
import { Link, generatePath, useLocation } from 'react-router'
import { useSharedValue, useSharedAtoms } from '../../../../shared-atoms'
import { usePropagatedPolicies } from '../../common/useCustom'
import { useTranslation } from '../../../../lib/acm-i18next'
import { rbacCreate, useIsAnyNamespaceAuthorized } from '../../../../lib/rbac-util'
import { transformBrowserUrlToFilterPresets } from '../../../../lib/urlQuery'
import { NavigationPath, UNKNOWN_NAMESPACE } from '../../../../NavigationPath'
import { Policy, PolicyDefinition, PolicyStatusDetails } from '../../../../resources'
import { getGroupFromApiVersion, getISOStringTimestamp } from '../../../../resources/utils'
import { getPolicyTempRemediation } from '../../common/util'
import { ViewDiffApiCall } from '../../components/ViewDiffApiCall'
import { DependencyHealthCell, getDependencySummaryText } from '../PolicyDependenciesCell'
import { policyKey, policyTemplateScopeKey, type DependencySummary } from '../policyDependencySummary'
import { usePolicyDependencySummariesByCluster } from '../usePolicyDependencySummaries'
import { usePolicyDetailsContext } from './PolicyDetailsPage'
import type { TFunction } from 'i18next'
import AcmTimestamp from '../../../../lib/AcmTimestamp'
import PolicyDependencyAlert from './PolicyDependencyAlert'
import { getLatestPolicyEvent, getPolicyDependencyStatus, isDependencyFailureMessage } from './policyDependencyStatus'

export interface ResultsTableData {
  templateName: string
  cluster: string
  clusterNamespace: string
  apiVersion: string
  kind: string
  status: string
  message: string
  timestamp: string | undefined
  policyName: string
  policyNamespace: string
  remediationAction: string
  dependencySummary?: DependencySummary
}

export function preserveLegacyPolicyResultsSort(sort: { index: number; direction: 'asc' | 'desc' }) {
  return { ...sort, index: sort.index >= 3 ? sort.index + 1 : sort.index }
}

function getTemplateDetailURL(item: ResultsTableData) {
  const policyName = item?.policyName
  const policyNamespace = item?.policyNamespace
  const cluster = item?.cluster
  const templateName = item?.templateName
  const apiVersion = item?.apiVersion
  const kind = item?.kind
  const { apiGroup, version } = getGroupFromApiVersion(apiVersion)
  return generatePath(NavigationPath.policyTemplateDetails, {
    namespace: policyNamespace,
    name: policyName,
    clusterName: cluster,
    apiGroup,
    apiVersion: version,
    kind,
    templateName,
  })
}

function templateExists({ status, message }: ResultsTableData): boolean {
  return !(
    (message.includes('template-error;') && message.includes('{{hub')) ||
    message.includes('Failed to create policy template') ||
    message.includes('check if you have CRD deployed') ||
    (status === 'Pending' && isDependencyFailureMessage(message))
  )
}

function getTemplateName(item: ResultsTableData, canCreatePolicy: boolean, t: TFunction): ReactNode {
  if (!templateExists(item)) {
    return item.templateName
  }

  return canCreatePolicy ? (
    <span>
      <Link to={getTemplateDetailURL(item)}>{item.templateName}</Link>
    </span>
  ) : (
    <Tooltip content={t('rbac.unauthorized')}>
      <span className="link-disabled" id="template-name-link-disabled">
        {item.templateName}
      </span>
    </Tooltip>
  )
}

function PolicyDependencyResultsCell({
  item,
  canCreatePolicy,
  t,
}: Readonly<{ item: ResultsTableData; canCreatePolicy: boolean; t: TFunction }>) {
  const hasTemplateDetails =
    templateExists(item) &&
    item.templateName !== '-' &&
    item.cluster !== '-' &&
    item.apiVersion !== '-' &&
    item.kind !== '-'
  const destination = hasTemplateDetails && canCreatePolicy ? getTemplateDetailURL(item) : undefined
  const disabledTooltip = hasTemplateDetails && !canCreatePolicy ? t('rbac.unauthorized') : undefined
  return (
    <DependencyHealthCell
      summary={item.dependencySummary}
      remediation={item.remediationAction}
      destination={destination}
      disabledTooltip={disabledTooltip}
      ariaLabel={t('View dependencies for {{policy}} on {{cluster}}: {{summary}}', {
        policy: item.policyName,
        cluster: item.cluster,
        summary: getDependencySummaryText(item.dependencySummary, t),
      })}
      t={t}
    />
  )
}

function createPolicyDependencyResultsCellRenderer(canCreatePolicy: boolean, t: TFunction) {
  return (item: ResultsTableData): ReactNode => (
    <PolicyDependencyResultsCell item={item} canCreatePolicy={canCreatePolicy} t={t} />
  )
}

export default function PolicyDetailsResults() {
  const { t } = useTranslation()
  const location = useLocation()
  const filterPresets = transformBrowserUrlToFilterPresets(location.search)
  const { policy } = usePolicyDetailsContext()
  const { managedClustersState } = useSharedAtoms()
  const managedClusters = useSharedValue(managedClustersState)
  const canCreatePolicy = useIsAnyNamespaceAuthorized(rbacCreate(PolicyDefinition))
  const managedClusterNames = useMemo(() => new Set(managedClusters.map((mc) => mc.metadata.name)), [managedClusters])
  const availableClusterNames = useMemo(
    () =>
      new Set(
        managedClusters
          .filter((cluster) =>
            cluster.status?.conditions?.some(
              (condition) => condition.type === 'ManagedClusterConditionAvailable' && condition.status === 'True'
            )
          )
          .map((cluster) => cluster.metadata.name ?? '')
      ),
    [managedClusters]
  )
  const matchingPolicyResponses = usePropagatedPolicies(policy)
  const resultClusters = useMemo(
    () => [
      ...new Set(
        matchingPolicyResponses
          .map((response) => response.metadata.labels?.['policy.open-cluster-management.io/cluster-name'])
          .filter((name): name is string => Boolean(name))
      ),
    ],
    [matchingPolicyResponses]
  )
  const sourcePolicies = useMemo(() => [policy], [policy])
  const dependencySummariesByCluster = usePolicyDependencySummariesByCluster(sourcePolicies, resultClusters)
  const dependencyStatus = useMemo(
    () => getPolicyDependencyStatus(policy, matchingPolicyResponses, availableClusterNames),
    [policy, matchingPolicyResponses, availableClusterNames]
  )

  const policiesDeployedOnCluster: ResultsTableData[] = useMemo(() => {
    const policyName = policy.metadata.name ?? ''
    const policyNamespace = policy.metadata.namespace ?? ''
    const status: ResultsTableData[] = []
    matchingPolicyResponses.forEach((policyResponse: Policy) => {
      const cluster =
        (policyResponse?.metadata?.labels &&
          policyResponse.metadata.labels['policy.open-cluster-management.io/cluster-name']) ??
        '-'
      const clusterNamespace =
        (policyResponse?.metadata?.labels &&
          policyResponse?.metadata?.labels['policy.open-cluster-management.io/cluster-namespace']) ??
        '-'
      const details = policyResponse?.status?.details ?? []
      details.forEach((detail: PolicyStatusDetails) => {
        const templates = policyResponse?.spec['policy-templates'] ?? []
        const template = templates.find(
          (template: any) => template?.objectDefinition?.metadata?.name === detail?.templateMeta?.name
        )
        const templateScopeKey = policyTemplateScopeKey(
          template?.objectDefinition?.apiVersion,
          template?.objectDefinition?.kind,
          template?.objectDefinition?.metadata?.name
        )
        const latestEvent = getLatestPolicyEvent(detail.history)
        status.push({
          templateName: detail.templateMeta.name ?? '-',
          cluster,
          clusterNamespace,
          apiVersion: template?.objectDefinition.apiVersion ?? '-',
          kind: template?.objectDefinition.kind ?? '-',
          status: detail.compliant ?? 'no-status',
          message: latestEvent?.message ?? '-',
          timestamp: latestEvent?.lastTimestamp,
          policyName,
          policyNamespace,
          remediationAction: getPolicyTempRemediation(policyResponse, template),
          dependencySummary: templateScopeKey
            ? dependencySummariesByCluster.get(policyKey(policy))?.get(cluster)?.get(templateScopeKey)
            : undefined,
        })
      })
    })
    return status
  }, [matchingPolicyResponses, policy, dependencySummariesByCluster])

  // All clusters the root policy reports status for (always visible regardless of RBAC)
  const allPropagatedClusters = useMemo(
    () => new Set((policy.status?.status ?? []).map((s) => s.clustername)),
    [policy.status?.status]
  )

  // Clusters with a visible propagated policy copy, intersected with the root policy's cluster list.
  // Derived from policy labels rather than status.details rows so that a propagated policy with no
  // detail entries (e.g. not yet evaluated) is still counted as accessible.
  const visibleClusterCount = useMemo(
    () =>
      new Set(
        matchingPolicyResponses
          .map((p) => p.metadata.labels?.['policy.open-cluster-management.io/cluster-name'])
          .filter((name): name is string => !!name && allPropagatedClusters.has(name))
      ).size,
    [allPropagatedClusters, matchingPolicyResponses]
  )

  const hasNoAccess = allPropagatedClusters.size > 0 && visibleClusterCount === 0
  const hasPartialAccess = allPropagatedClusters.size > visibleClusterCount && visibleClusterCount > 0

  const columns = useMemo(
    () => [
      {
        header: t('Cluster'),
        sort: 'cluster',
        cell: (item: ResultsTableData) =>
          managedClusterNames.has(item.cluster) ? (
            <Link
              to={{
                pathname: generatePath(NavigationPath.clusterOverview, {
                  name: item.cluster,
                  namespace: item.clusterNamespace || UNKNOWN_NAMESPACE,
                }),
              }}
            >
              {item.cluster}
            </Link>
          ) : (
            <Tooltip
              content={t(
                'You need permission to view this cluster. Contact your cluster administrator for role-based access.'
              )}
            >
              <span className="link-disabled">{item.cluster}</span>
            </Tooltip>
          ),
        search: (item: ResultsTableData) => item.cluster,
        exportContent: (item: ResultsTableData) => item.cluster,
      },
      {
        header: t('Violations'),
        sort: (itemA: any, itemB: any) => {
          const messageA = itemA.message ?? '-'
          const compliantA = messageA && typeof messageA === 'string' ? messageA.split(';')[0] : '-'
          const messageB = itemB.message ?? '-'
          const compliantB = messageB && typeof messageB === 'string' ? messageB.split(';')[0] : '-'
          return compareStrings(compliantA, compliantB)
        },
        cell: (item: ResultsTableData) => {
          const message = item.message ?? '-'
          let compliant = message && typeof message === 'string' ? message.split(';')[0] : '-'
          compliant = compliant ? compliant.trim().toLowerCase() : '-'
          switch (compliant) {
            case 'compliant':
              return (
                <div>
                  <Icon status="success">
                    <CheckCircleIcon />
                  </Icon>{' '}
                  {t('No violations')}
                </div>
              )
            case 'noncompliant':
              return (
                <div style={{ width: 'max-content' }}>
                  <Icon status="danger">
                    <ExclamationCircleIcon />
                  </Icon>
                  <div style={{ display: 'inline' }}> {t('Violations')}</div>
                  {message.includes('found but not as specified') && <ViewDiffApiCall {...{ item }} />}
                </div>
              )
            case 'pending':
              return (
                <div>
                  <Icon status="warning">
                    <ExclamationTriangleIcon />
                  </Icon>{' '}
                  {t('Pending')}
                </div>
              )
            default:
              return (
                <div>
                  <Icon status="warning">
                    <ExclamationTriangleIcon />
                  </Icon>{' '}
                  {t('No status')}
                </div>
              )
          }
        },
        exportContent: (item: ResultsTableData): string => {
          const message = item.message ?? '-'
          let compliant = message && typeof message === 'string' ? message.split(';')[0] : '-'
          compliant = compliant ? compliant.trim().toLowerCase() : '-'
          switch (compliant) {
            case 'compliant':
              return t('No violations')
            case 'noncompliant':
              return t('Violations')
            case 'pending':
              return t('Pending')
            default:
              return t('No status')
          }
        },
      },
      {
        header: t('Template'),
        sort: 'templateName',
        cell: (item: ResultsTableData) => getTemplateName(item, canCreatePolicy, t),
        search: (item: ResultsTableData) => item.templateName,
        exportContent: (item: ResultsTableData) => item.templateName,
      },
      {
        header: t('Dependencies'),
        sort: (itemA: ResultsTableData, itemB: ResultsTableData) => {
          const a = itemA.dependencySummary
          const b = itemB.dependencySummary
          return (a?.total ?? 0) - (b?.total ?? 0) || (a?.notMet ?? 0) - (b?.notMet ?? 0)
        },
        cell: createPolicyDependencyResultsCellRenderer(canCreatePolicy, t),
        search: (item: ResultsTableData) => getDependencySummaryText(item.dependencySummary, t),
        exportContent: (item: ResultsTableData) => getDependencySummaryText(item.dependencySummary, t),
      },
      {
        header: t('Message'),
        sort: 'message',
        cell: (item: ResultsTableData) => {
          const { policyName, policyNamespace, cluster, templateName, apiVersion, kind } = item
          const prunedMessage = item.message.split(';').slice(1).join(';').trimStart()
          if (!prunedMessage || !policyName || !policyNamespace || !cluster || !templateName || !apiVersion || !kind)
            return '-'
          if (!templateExists(item)) return <div>{prunedMessage}</div>

          return (
            <div>
              {prunedMessage}
              {' - '}
              {canCreatePolicy ? (
                <Link to={getTemplateDetailURL(item)}>{t('View details')}</Link>
              ) : (
                <Tooltip content={t('rbac.unauthorized')}>
                  <span className="link-disabled">{t('View details')}</span>
                </Tooltip>
              )}
            </div>
          )
        },
        search: (item: ResultsTableData) => item.message,
        exportContent: (item: ResultsTableData) => {
          const prunedMessage = item?.message.split(';').slice(1).join(';').trimStart() || '-'
          return prunedMessage
        },
      },
      {
        header: t('Remediation'),
        sort: 'remediationAction',
        cell: (item: ResultsTableData) => item.remediationAction,
        search: (item: ResultsTableData) => item.remediationAction,
        exportContent: (item: ResultsTableData) => item.remediationAction,
      },
      {
        header: t('Last report'),
        sort: 'timestamp',
        cell: (item: ResultsTableData) => <AcmTimestamp timestamp={item.timestamp} />,
        exportContent: (item: ResultsTableData) => {
          if (item.timestamp) {
            return getISOStringTimestamp(item.timestamp.toString())
          }
        },
      },
      {
        header: t('History'),
        cell: (item: ResultsTableData) => {
          const policyName = item?.policyName
          const policyNamespace = item?.policyNamespace
          const cluster = item?.cluster
          const templateName = item?.templateName
          const apiVersionStr = item?.apiVersion
          const kind = item?.kind
          if (policyName && policyNamespace && cluster && templateName && apiVersionStr && kind) {
            const { apiGroup, version } = getGroupFromApiVersion(apiVersionStr)
            const statusHistoryURL = generatePath(NavigationPath.policyDetailsHistory, {
              namespace: policyNamespace,
              name: policyName,
              clusterName: cluster,
              apiGroup,
              apiVersion: version,
              kind,
              templateName,
            })
            return <Link to={statusHistoryURL}>{t('View history')}</Link>
          }
          return '-'
        },
        disableExport: true,
      },
    ],
    [canCreatePolicy, managedClusterNames, t]
  )

  const restrictedAccessEmptyState = (
    <EmptyState
      headingLevel="h4"
      titleText={t('Access permissions needed')}
      variant={EmptyStateVariant.lg}
      icon={LockIcon}
    >
      <EmptyStateBody>
        {t(
          'To view these results, ask your cluster administrator for additional access. You can also get a compliance summary in the Details tab.'
        )}
      </EmptyStateBody>
    </EmptyState>
  )

  return (
    <PageSection hasBodyWrapper={false}>
      <PolicyDependencyAlert {...dependencyStatus} />
      <Title headingLevel="h3">{t('Clusters')}</Title>
      {hasPartialAccess && (
        <Alert
          variant={AlertVariant.info}
          isInline
          title={t('Showing results for {{visible}} of {{total}} clusters.', {
            visible: visibleClusterCount,
            total: allPropagatedClusters.size,
          })}
          style={{ marginBottom: '1rem' }}
        >
          {t("You don't have permission to view results for the remaining clusters.")}
        </Alert>
      )}
      <AcmTableStateProvider localStorageKey="grc-status-view">
        <AcmTable<ResultsTableData>
          aria-label={t('Policy results table')}
          showExportButton
          exportFilePrefix={`${policy.metadata.name}-${policy.metadata.namespace}`}
          items={policiesDeployedOnCluster}
          emptyState={
            hasNoAccess ? (
              restrictedAccessEmptyState
            ) : (
              <AcmEmptyState title={t('No results found')} message={t('No results available.')} />
            )
          }
          columns={columns}
          keyFn={(item) => `${item.cluster}.${item.templateName}`}
          initialSort={
            location.search === ''
              ? {
                  index: 1,
                  direction: 'desc',
                }
              : preserveLegacyPolicyResultsSort(filterPresets.initialSort)
          }
          initialSearch={filterPresets.initialSearch}
          searchPlaceholder={t('Find clusters')}
          fuseThreshold={0}
        />
      </AcmTableStateProvider>
    </PageSection>
  )
}
