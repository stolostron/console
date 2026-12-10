/* Copyright Contributors to the Open Cluster Management project */
import { PageSection } from '@patternfly/react-core'
import { Fragment, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { generatePath, Outlet, useOutletContext, useParams } from 'react-router'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { NavigationPath } from '../../../../../NavigationPath'
import { fleetResourceRequest } from '../../../../../resources/utils/fleet-resource-request'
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
  templateLoading: boolean
  handleAuditViolation: (n: number) => void
}

export function PolicyTemplateDetailsPage() {
  const { t } = useTranslation()
  const [template, setTemplate] = useState<any>()
  const [templateLoading, setTemplateLoading] = useState<boolean>(true)
  const [templateError, setTemplateError] = useState<string>()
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
  const isYamlTab = location.pathname.endsWith('/yaml')
  const isHistoryTab = location.pathname.endsWith('/history')
  const hasParentPolicy = policyNamespace && policyName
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

  useEffect(() => {
    if (kind === 'IamPolicy' && apiGroup === 'policy.open-cluster-management.io') {
      setTemplateError(t('IamPolicy is no longer supported'))
    }
  }, [t, kind, apiGroup])

  useEffect(() => {
    if (kind === 'IamPolicy' && apiGroup === 'policy.open-cluster-management.io') {
      return
    }

    let ignore = false

    // This condition is added to enhance performance and reduce ManagedClusterView errors.
    if (kind && templateName && apiVersion) {
      setTemplateLoading(true)
      const version = apiGroup ? `${apiGroup}/${apiVersion}` : apiVersion
      fleetResourceRequest('GET', templateClusterName, {
        apiVersion: version,
        kind,
        name: templateName,
        namespace: templateNamespace,
      })
        .then((res) => {
          if (ignore) {
            return
          }
          if ('errorMessage' in res) {
            setTemplateError(res.errorMessage)
          } else {
            setTemplate(res)
          }
          setTemplateLoading(false)
        })
        .catch((err) => {
          if (ignore) {
            return
          }
          console.error('Error getting resource: ', err)
          setTemplateLoading(false)
        })
    }

    return () => {
      ignore = true
    }
  }, [kind, apiGroup, apiVersion, templateName, templateClusterName, templateNamespace])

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
              ]}
            />
          }
        />
      }
    >
      <Suspense fallback={<Fragment />}>
        {templateError ? (
          <PageSection hasBodyWrapper={false} style={{ paddingBottom: '0' }}>
            <AcmAlert variant="danger" title={templateError} isInline noClose />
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
