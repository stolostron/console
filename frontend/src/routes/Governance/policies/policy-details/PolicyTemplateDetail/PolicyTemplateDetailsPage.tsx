/* Copyright Contributors to the Open Cluster Management project */
import { PageSection } from '@patternfly/react-core'
import { Fragment, Suspense, useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { generatePath, Outlet, useMatch, useOutletContext, useParams } from 'react-router'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { NavigationPath } from '../../../../../NavigationPath'
import { fleetResourceRequest, type FleetResourceRequestError } from '~/resources/utils/fleet-resource-request'
import { useSharedValue, useSharedAtoms } from '../../../../../shared-atoms'
import { AcmAlert, AcmPage, AcmPageHeader, AcmSecondaryNav } from '../../../../../ui-components'
import { TemplateDetailTitle } from '../../../components/TemplateDetailTitle'

export type TemplateDetailsContext = {
  clusterName: string
  templateClusterName?: string
  templateNamespace?: string
  policyFrameworkNamespace?: string
  hasParentPolicy?: boolean
  template: any
  templateError?: FleetResourceRequestError
  retryTemplate?: () => void
  templateLoading: boolean
  handleAuditViolation: (n: number) => void
}

export function PolicyTemplateDetailsPage() {
  const { t } = useTranslation()
  const [template, setTemplate] = useState<any>()
  const [templateLoading, setTemplateLoading] = useState<boolean>(true)
  const [templateError, setTemplateError] = useState<FleetResourceRequestError>()
  const [readAttempt, retryTemplate] = useReducer((attempt: number) => attempt + 1, 0)
  const [auditViolations, setAuditViolations] = useState<number | undefined>()
  const { managedClusterAddonsState } = useSharedAtoms()
  const managedClusterAddOns = useSharedValue(managedClusterAddonsState)

  const urlParams = useParams()
  const policyNamespace = urlParams.namespace ?? ''
  const policyName = urlParams.name ?? ''
  const clusterName = urlParams.clusterName ?? ''
  const apiGroup = urlParams.apiGroup ?? ''
  const apiVersion = urlParams.apiVersion ?? ''
  const kind = urlParams.kind ?? ''
  const templateName = urlParams.templateName ?? ''
  const hasParentPolicy = policyNamespace && policyName
  const isYamlTab = !!useMatch(
    hasParentPolicy ? NavigationPath.policyTemplateYaml : NavigationPath.discoveredPolicyYaml
  )
  const isHistoryTab = !!useMatch(
    hasParentPolicy ? NavigationPath.policyDetailsHistory : NavigationPath.discoveredPolicyDetailsHistory
  )
  const isUnsupported = kind === 'IamPolicy' && apiGroup === 'policy.open-cluster-management.io'
  // A propagated Policy can retain history even when the template cannot be read.
  const historyOnly = Boolean(hasParentPolicy && isHistoryTab && !isUnsupported && templateError)
  const pageError = isUnsupported ? t('IamPolicy is no longer supported') : templateError?.errorMessage
  const detailsUrl = hasParentPolicy
    ? generatePath(NavigationPath.policyTemplateDetails, {
        namespace: policyNamespace,
        name: policyName,
        clusterName,
        apiGroup,
        apiVersion,
        kind,
        templateName,
      })
    : generatePath(NavigationPath.discoveredPolicyDetails, {
        clusterName,
        apiGroup,
        apiVersion,
        kind,
        // discovered policy name
        templateName,
        templateNamespace: urlParams.templateNamespace ?? '',
      })
  const yamlUrl = hasParentPolicy
    ? generatePath(NavigationPath.policyTemplateYaml, {
        namespace: policyNamespace,
        name: policyName,
        clusterName,
        apiGroup,
        apiVersion,
        kind,
        templateName,
      })
    : generatePath(NavigationPath.discoveredPolicyYaml, {
        clusterName,
        apiGroup,
        apiVersion,
        kind,
        // discovered policy name
        templateName,
        templateNamespace: urlParams.templateNamespace ?? '',
      })
  const historyUrl = hasParentPolicy
    ? generatePath(NavigationPath.policyDetailsHistory, {
        namespace: policyNamespace,
        name: policyName,
        clusterName,
        apiGroup,
        apiVersion,
        kind,
        templateName,
      })
    : generatePath(NavigationPath.discoveredPolicyDetailsHistory, {
        clusterName,
        apiGroup,
        apiVersion,
        kind,
        // discovered policy name
        templateName,
        templateNamespace: urlParams.templateNamespace ?? '',
      })

  let templateClusterName = clusterName
  let templateNamespace = clusterName
  let policyFrameworkNamespace = clusterName

  // Determine if the policy framework is deployed in hosted mode. If so, the policy template needs to be retrieved
  // from the hosting cluster instead of the managed cluster.
  const addons = managedClusterAddOns?.[clusterName] || []
  for (const addon of addons) {
    if (addon.metadata.name !== 'governance-policy-framework') {
      continue
    }

    if (addon.metadata.annotations?.['addon.open-cluster-management.io/hosting-cluster-name']) {
      templateClusterName = addon.metadata.annotations['addon.open-cluster-management.io/hosting-cluster-name']
      // open-cluster-management-agent-addon is the default namespace but it shouldn't be used for hosted mode.
      templateNamespace = addon.spec.installNamespace ?? 'open-cluster-management-agent-addon'
      policyFrameworkNamespace = templateNamespace
    }
  }

  if (
    apiGroup.endsWith('gatekeeper.sh') ||
    kind.startsWith('ValidatingAdmissionPolicy') ||
    (kind === 'ClusterPolicy' && apiGroup === 'kyverno.io')
  ) {
    // Remove the namespace for cluster scoped
    templateNamespace = ''
  } else if (!hasParentPolicy) {
    // For discovered Policies
    templateNamespace = urlParams.templateNamespace || templateNamespace
  }

  const templateRequest = useMemo(() => {
    // Skip incomplete routes to avoid unnecessary ManagedClusterView requests.
    if (isUnsupported || !kind || !templateName || !apiVersion) return
    return {
      cluster: templateClusterName,
      resource: {
        apiVersion: apiGroup ? `${apiGroup}/${apiVersion}` : apiVersion,
        kind,
        name: templateName,
        namespace: templateNamespace,
      },
    }
  }, [kind, apiGroup, apiVersion, templateName, templateClusterName, templateNamespace, isUnsupported])

  useEffect(() => {
    setTemplate(undefined)
    setTemplateError(undefined)
  }, [templateRequest])

  useEffect(() => {
    if (!templateRequest) return
    let ignore = false
    setTemplateLoading(true)
    fleetResourceRequest('GET', templateRequest.cluster, templateRequest.resource)
      .then((res) => {
        if (ignore) return
        if ('errorMessage' in res) {
          setTemplateError(res)
        } else {
          setTemplate(res)
          setTemplateError(undefined)
        }
        setTemplateLoading(false)
      })
      .catch((err) => {
        if (ignore) return
        console.error('Error getting resource: ', err)
        setTemplateLoading(false)
      })

    return () => {
      ignore = true
    }
  }, [templateRequest, readAttempt])

  const handleAuditViolation = useCallback(
    (policyViolation: number): void => {
      if (['kyverno.io', 'constraints.gatekeeper.sh'].includes(apiGroup)) {
        setAuditViolations(policyViolation)
      }
    },
    [apiGroup]
  )

  const templateDetailsContext = useMemo<TemplateDetailsContext>(
    () => ({
      template,
      templateError,
      retryTemplate: historyOnly ? retryTemplate : undefined,
      clusterName,
      templateClusterName,
      templateNamespace,
      policyFrameworkNamespace,
      hasParentPolicy: Boolean(hasParentPolicy),
      templateLoading,
      handleAuditViolation,
    }),
    [
      template,
      templateError,
      historyOnly,
      clusterName,
      templateClusterName,
      templateNamespace,
      policyFrameworkNamespace,
      hasParentPolicy,
      templateLoading,
      handleAuditViolation,
    ]
  )

  return (
    <AcmPage
      header={
        <AcmPageHeader
          title={
            <TemplateDetailTitle
              policyKind={kind}
              templateName={templateName}
              compliant={template?.status?.compliant}
              auditViolations={auditViolations}
            />
          }
          breadcrumb={
            hasParentPolicy
              ? [
                  { text: t('Policies'), to: NavigationPath.policies },
                  {
                    text: policyName,
                    to: generatePath(NavigationPath.policyDetailsResults, {
                      namespace: policyNamespace,
                      name: policyName,
                    }),
                  },
                  { text: templateName, to: '' },
                ]
              : [
                  {
                    text: t('Discovered policies'),
                    to: NavigationPath.discoveredPolicies,
                  },
                  {
                    text: templateName,
                    to: generatePath(NavigationPath.discoveredByCluster, {
                      kind,
                      apiGroup,
                      apiVersion,
                      policyName: templateName,
                    }),
                  },
                  { text: clusterName, to: '' },
                ]
          }
          popoverAutoWidth={false}
          popoverPosition="bottom"
          navigation={
            <AcmSecondaryNav
              navItems={[
                {
                  key: 'governance-policies-template-details',
                  title: t('Details'),
                  isActive: !isYamlTab && !isHistoryTab,
                  to: detailsUrl,
                },
                {
                  key: 'governance-policies-template-yaml',
                  title: t('YAML'),
                  isActive: isYamlTab && !isHistoryTab,
                  to: yamlUrl,
                },
                {
                  key: 'governance-policies-template-history',
                  title: t('History'),
                  isActive: !isYamlTab && isHistoryTab,
                  to: historyUrl,
                },
              ].filter((tab) => !historyOnly || tab.isActive)}
            />
          }
        />
      }
    >
      <Suspense fallback={<Fragment />}>
        {pageError && !historyOnly ? (
          <PageSection hasBodyWrapper={false} style={{ paddingBottom: '0' }}>
            <AcmAlert variant="danger" title={pageError} isInline noClose />
          </PageSection>
        ) : (
          <Outlet context={templateDetailsContext} />
        )}
      </Suspense>
    </AcmPage>
  )
}

export function useTemplateDetailsContext() {
  return useOutletContext<TemplateDetailsContext>()
}
