/* Copyright Contributors to the Open Cluster Management project */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { managedClustersState, namespacesState, policiesState } from '../../../../atoms'
import { nockIgnoreApiPaths, nockIgnoreRBAC } from '../../../../lib/nock-util'
import * as rbacUtil from '../../../../lib/rbac-util'
import {
  waitForText,
  waitForNotText,
  clickByLabel,
  clickByText,
  getCSVExportSpies,
  getCSVDownloadLink,
} from '../../../../lib/test-util'
import PolicyDetailsResults, { preserveLegacyPolicyResultsSort } from './PolicyDetailsResults'
import { mockNamespaces, mockPolicy, mockPendingPolicy, mockPolicyBinding } from '../../governance.sharedMocks'
import { ManagedCluster, ManagedClusterApiVersion, ManagedClusterKind, Policy } from '../../../../resources'
import { PolicyDetailsContext } from './PolicyDetailsPage'
import { policyDependencyFixture } from './policyDependencyStatus.fixtures'
import { NavigationPath } from '../../../../NavigationPath'
import * as fleet from '../../../../resources/utils/fleet-resource-request'
import { PolicyTemplateDetailsPage } from './PolicyTemplateDetail/PolicyTemplateDetailsPage'
import { PolicyDetailsHistory } from './PolicyTemplateDetail/PolicyDetailsHistory'

const mockManagedCluster: ManagedCluster = {
  apiVersion: ManagedClusterApiVersion,
  kind: ManagedClusterKind,
  metadata: { name: 'local-cluster' },
  spec: { hubAcceptsClient: true },
  status: {
    allocatable: { cpu: '', memory: '' },
    capacity: { cpu: '', memory: '' },
    clusterClaims: [],
    conditions: [],
    version: { kubernetes: '' },
  },
}

test.each([
  [
    { index: 2, direction: 'asc' as const },
    { index: 2, direction: 'asc' as const },
  ],
  [
    { index: 3, direction: 'desc' as const },
    { index: 4, direction: 'desc' as const },
  ],
  [
    { index: 6, direction: 'asc' as const },
    { index: 7, direction: 'asc' as const },
  ],
])('preserves the meaning of legacy Policy Results sort indices', (sort, expected) => {
  expect(preserveLegacyPolicyResultsSort(sort)).toEqual(expected)
})

describe('Policy Details Results', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  afterEach(() => jest.restoreAllMocks())
  test('Should render Policy Details Results Page content correctly', async () => {
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // wait page load
    await waitForText('Clusters')

    // wait for table cells to load correctly
    await waitForText('local-cluster')
    await waitForText('No violations')
    await waitForText('policy-set-with-1-placement-policy-1', true)
    expect(screen.getByTestId('template-name-link-disabled')).toBeInTheDocument()
    await waitForText(
      'notification - namespaces [test] found as specified, therefore this Object template is compliant - ',
      false,
      { trim: false }
    )
    await waitForText('Remediation')
    await waitForText('inform')
  })

  test.each(['Compliant', 'NonCompliant'])('keeps %s template links with stale dependency history', async (status) => {
    const dependency = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      name: 'prerequisite',
      compliance: 'Compliant' as const,
    }
    const templateA = {
      objectDefinition: {
        apiVersion: 'policy.open-cluster-management.io/v1',
        kind: 'ConfigurationPolicy',
        metadata: { name: 'dependent-template-a' },
        spec: { remediationAction: 'inform', severity: 'low' },
      },
      extraDependencies: [{ ...dependency, name: 'only-a' }],
    }
    const templateB = {
      objectDefinition: {
        apiVersion: 'policy.open-cluster-management.io/v1',
        kind: 'ConfigurationPolicy',
        metadata: { name: 'dependent-template-b' },
        spec: { remediationAction: 'inform', severity: 'low' },
      },
      extraDependencies: [{ ...dependency, name: 'only-b' }],
    }
    const sourcePolicy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'dependent', namespace: 'default' },
      spec: {
        disabled: false,
        remediationAction: 'inform',
        dependencies: [dependency],
        'policy-templates': [templateA, templateB],
      },
      status: {
        compliant: 'Compliant',
        status: [{ clustername: 'local-cluster', clusternamespace: 'local-cluster', compliant: 'Compliant' }],
      },
    }
    const propagatedPolicy: Policy = {
      ...sourcePolicy,
      metadata: {
        name: 'default.dependent',
        namespace: 'local-cluster',
        labels: { 'policy.open-cluster-management.io/cluster-name': 'local-cluster' },
      },
      spec: {
        ...sourcePolicy.spec,
        dependencies: [{ ...dependency, name: 'default.prerequisite' }],
        'policy-templates': [
          { ...templateA, extraDependencies: [{ ...dependency, name: 'default.only-a' }] },
          { ...templateB, extraDependencies: [{ ...dependency, name: 'default.only-b' }] },
        ],
      },
      status: {
        compliant: 'Compliant',
        details: [
          {
            compliant: 'Pending',
            history: [
              {
                eventName: 'dependent-template-a-evaluation',
                lastTimestamp: '2026-12-03T12:00:00Z',
                message: 'Pending; Dependencies were not satisfied: 1 are still pending (Policy default.only-a)',
              },
            ],
            templateMeta: { creationTimestamp: null, name: 'dependent-template-a' },
          },
          {
            compliant: status,
            history: [
              {
                eventName: 'dependent-template-b-evaluation',
                lastTimestamp: '2026-12-03T12:00:00Z',
                message:
                  'Pending; template-error; Dependencies were not met: 1 dependency is still pending (Policy default.only-b)',
              },
            ],
            templateMeta: { creationTimestamp: null, name: 'dependent-template-b' },
          },
        ],
      },
    }
    const prerequisitePolicy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: {
        name: 'default.prerequisite',
        namespace: 'local-cluster',
        labels: { 'policy.open-cluster-management.io/cluster-name': 'local-cluster' },
      },
      spec: { disabled: false, remediationAction: 'inform', 'policy-templates': [] },
      status: { compliant: 'Compliant' },
    }
    const onlyAPolicy: Policy = {
      ...prerequisitePolicy,
      metadata: { ...prerequisitePolicy.metadata, name: 'default.only-a' },
      status: { compliant: 'NonCompliant' },
    }
    const onlyBPolicy: Policy = {
      ...prerequisitePolicy,
      metadata: { ...prerequisitePolicy.metadata, name: 'default.only-b' },
      status: { compliant: 'Compliant' },
    }
    const availableCluster: ManagedCluster = {
      ...mockManagedCluster,
      status: {
        ...mockManagedCluster.status!,
        conditions: [{ type: 'ManagedClusterConditionAvailable', status: 'True' }],
      },
    }
    const context: PolicyDetailsContext = { policy: sourcePolicy }
    jest.spyOn(rbacUtil, 'useIsAnyNamespaceAuthorized').mockReturnValue(true)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [sourcePolicy, propagatedPolicy, prerequisitePolicy, onlyAPolicy, onlyBPolicy])
          store.set(managedClustersState, [availableCluster])
          store.set(namespacesState, mockNamespaces)
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    expect(await screen.findByRole('columnheader', { name: 'Dependencies' })).toBeInTheDocument()
    const blockedRow = within(screen.getByRole('row', { name: /dependent-template-a/ }))
    expect(await blockedRow.findByText('1 not met, 1 met')).toBeVisible()
    expect(blockedRow.queryByRole('link', { name: /View dependencies/ })).not.toBeInTheDocument()
    expect(blockedRow.queryByRole('link', { name: 'dependent-template-a' })).not.toBeInTheDocument()
    expect(blockedRow.queryByRole('link', { name: 'View details' })).not.toBeInTheDocument()
    expect(blockedRow.getByRole('link', { name: 'View history' })).toHaveAttribute(
      'href',
      '/multicloud/governance/policies/details/default/dependent/template/local-cluster/policy.open-cluster-management.io/v1/ConfigurationPolicy/dependent-template-a/history'
    )
    const recoveredRow = within(screen.getByRole('row', { name: /dependent-template-b/ }))
    const templateBLink = recoveredRow.getByRole('link', {
      name: 'View dependencies for dependent on local-cluster: 2 met',
    })
    expect(templateBLink).toHaveAttribute(
      'href',
      '/multicloud/governance/policies/details/default/dependent/template/local-cluster/policy.open-cluster-management.io/v1/ConfigurationPolicy/dependent-template-b'
    )
    expect(recoveredRow.getByRole('link', { name: 'dependent-template-b' })).toHaveAttribute(
      'href',
      templateBLink.getAttribute('href')
    )
    expect(recoveredRow.getByRole('link', { name: 'View details' })).toHaveAttribute(
      'href',
      templateBLink.getAttribute('href')
    )
  })

  test('Should render Policy Details Results Page with Remediation enforce', async () => {
    const context: PolicyDetailsContext = { policy: mockPolicyBinding[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicyBinding)
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('Remediation')
    await waitForText('enforce')
  })
  test('Should render Policy Details Results Page without view details on hub templates', async () => {
    const mockRootPolicy = JSON.parse(JSON.stringify(mockPolicyBinding[0])) as Policy
    const mockReplPolicy = JSON.parse(JSON.stringify(mockPolicyBinding[1])) as Policy

    mockRootPolicy.status = {
      compliant: 'NonCompliant',
      placement: [
        {
          placement: 'policy-set-with-1-placement',
          placementBinding: 'policy-set-with-1-placement',
          policySet: 'policy-set-with-1-placement',
        },
      ],
      status: [{ clustername: 'local-cluster', clusternamespace: 'local-cluster', compliant: 'NonCompliant' }],
    }
    mockReplPolicy.status = {
      compliant: 'NonCompliant',
      details: [
        {
          compliant: 'NonCompliant',
          history: [
            {
              eventName: 'test.policy-set-with-1-placement-policy.16d459c516462fbf',
              lastTimestamp: '2022-02-16T19:07:46Z',
              message:
                'NonCompliant; template-error; failed to parse the template JSON string ... {{hub some hub}} ' +
                'template: tmpl:12: function "some" not defined',
            },
          ],
          templateMeta: { creationTimestamp: null, name: 'policy-set-with-1-placement-policy-1' },
        },
      ],
    }

    const context: PolicyDetailsContext = { policy: mockRootPolicy }
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [mockRootPolicy, mockReplPolicy])
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    const row = within(screen.getByRole('row', { name: /local-cluster/ }))
    expect(row.getByText('Violations')).toBeVisible()
    expect(row.getByText(/template-error; failed .+/i)).toBeVisible()
    expect(screen.queryByRole('heading', { name: /Policy inactive/ })).not.toBeInTheDocument()
    await waitForNotText('View details')

    // Verify there is no link on the template
    expect(container.querySelector('td[data-label="Template"] a')).not.toBeInTheDocument()
  })
})

describe('Policy results of policy of a hosted cluster', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  test('Should display the cluster name and not namespace', async () => {
    const mockReplicatedPolicyCopy = JSON.parse(JSON.stringify(mockPolicy[1]))
    mockReplicatedPolicyCopy.metadata.labels['policy.open-cluster-management.io/cluster-namespace'] =
      'klusterlet-local-cluster'
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [mockPolicy[0], mockReplicatedPolicyCopy, mockPolicy[2]])
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // wait page load
    await waitForText('Clusters')

    await waitForText('local-cluster')
    expect(screen.queryAllByText('klusterlet-local-cluster')).toHaveLength(0)
  })
})

describe('Policy Details Results with pending status', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  test.each([
    'template-error; Dependencies were not satisfied: 1 dependencies are still pending (Policy default.policy-pod)',
    'template-error; template policy-set-with-1-placement-policy-1; Dependencies were not met: ' +
      '1 dependency is still pending (Policy policies.restricted-security-baseline expects Compliant but is NonCompliant)',
  ])('shows the dependency warning and preserves the reported reason: %s', async (reason) => {
    const [policy, replica] = structuredClone(mockPendingPolicy)
    const history = replica.status!.details![0].history!
    history[0].message = `Pending; ${reason}`
    history.unshift({ eventName: 'older', lastTimestamp: '2020-01-01T00:00:00Z', message: 'Compliant; older report' })
    const context: PolicyDetailsContext = { policy }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [policy, replica])
          store.set(managedClustersState, [
            {
              ...mockManagedCluster,
              status: {
                ...mockManagedCluster.status!,
                conditions: [{ type: 'ManagedClusterConditionAvailable', status: 'True' }],
              },
            },
          ])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    expect(await screen.findByRole('heading', { name: 'Warning alert: Policy inactive on 1 cluster' })).toBeVisible()
    const row = within(screen.getByRole('row', { name: /local-cluster/ }))
    expect(row.getByText('Pending')).toBeVisible()
    expect(row.getByText(reason)).toBeVisible()
    expect(row.getByRole('link', { name: 'View history' })).toBeVisible()
  })
})

describe('Dependency-blocked Results', () => {
  beforeEach(() => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })

  test.each([
    ['cluster-1', { errorMessage: 'ConfigurationPolicy not found', errorKind: 'not-found' }],
    [
      'klusterlet-cluster-1',
      {
        errorMessage:
          'failed to get resource with err: configurationpolicies.policy.open-cluster-management.io "dependent-template" not found',
        errorReason: 'GetResourceFailed',
      },
    ],
  ] as const)(
    'opens the recorded history when the template is missing in %s',
    async (clusterNamespace, templateError) => {
      const { policy, replicas } = policyDependencyFixture(['blocked'])
      const [replica] = replicas
      policy.status!.status![0].clusternamespace = clusterNamespace
      replica.metadata.namespace = clusterNamespace
      replica.metadata.labels!['policy.open-cluster-management.io/cluster-namespace'] = clusterNamespace
      const request = jest.spyOn(fleet, 'fleetResourceRequest').mockResolvedValue(templateError)
      try {
        render(
          <StateProvider initializeStore={(store) => store.set(policiesState, [policy, replica])}>
            <MemoryRouter initialEntries={['/multicloud/governance/policies/details/policies/dependent/results']}>
              <Routes>
                <Route element={<Outlet context={{ policy }} />}>
                  <Route path={NavigationPath.policyDetailsResults} element={<PolicyDetailsResults />} />
                </Route>
                <Route element={<PolicyTemplateDetailsPage />}>
                  <Route path={NavigationPath.policyDetailsHistory} element={<PolicyDetailsHistory />} />
                </Route>
              </Routes>
            </MemoryRouter>
          </StateProvider>
        )
        await userEvent.click(await screen.findByRole('link', { name: 'View history' }))
        expect(request).toHaveBeenCalled()
        const history = await screen.findByRole('grid', { name: 'Policy history table' })
        expect(within(history).getByText('Pending')).toBeVisible()
        expect(within(history).getByText(/Dependencies were not satisfied/)).toBeVisible()
        expect(screen.queryByText(templateError.errorMessage)).not.toBeInTheDocument()
        expect(screen.queryByRole('tab', { name: 'Details' })).not.toBeInTheDocument()
        expect(screen.queryByRole('tab', { name: 'YAML' })).not.toBeInTheDocument()
      } finally {
        request.mockRestore()
      }
    }
  )

  test.each([
    'Pending; template-error; Dependencies were not met: 1 dependency is still pending',
    'Pending; Dependencies were not satisfied: 1 is still pending (Policy acm-49906-demo.prerequisite)',
  ])('preserves partial-access messaging and suppresses nonexistent template links: %s', async (message) => {
    const { policy, replicas } = policyDependencyFixture(['blocked', 'active'])
    replicas[0].status!.details![0].history![0].message = message
    const context: PolicyDetailsContext = { policy }
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [policy, replicas[0]])
          store.set(managedClustersState, [
            {
              ...mockManagedCluster,
              metadata: { name: 'cluster-1' },
              status: {
                ...mockManagedCluster.status!,
                conditions: [{ type: 'ManagedClusterConditionAvailable', status: 'True' }],
              },
            },
          ])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('Policy inactive on at least 1 cluster')
    await waitForText('Showing results for 1 of 2 clusters.')
    expect(screen.queryByText(/currently active/)).not.toBeInTheDocument()
    expect(container.querySelector('td[data-label="Template"] a')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View details' })).not.toBeInTheDocument()
  })

  test('shows the blocked-cluster alert alongside existing results', async () => {
    const { policy, replicas } = policyDependencyFixture(['blocked', 'active', 'active'])
    const context: PolicyDetailsContext = { policy }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [policy, ...replicas])
          store.set(
            managedClustersState,
            replicas.map((replica) => ({
              ...mockManagedCluster,
              metadata: { name: replica.metadata.labels!['policy.open-cluster-management.io/cluster-name'] },
              status: {
                ...mockManagedCluster.status!,
                conditions: [{ type: 'ManagedClusterConditionAvailable', status: 'True' }],
              },
            }))
          )
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('Policy inactive on 1 of 3 clusters')
    await waitForText(
      'Resolve the not met dependencies to run this policy on the cluster. 2 clusters are currently active.'
    )
    await waitForText('cluster-1')
    expect(screen.getAllByRole('link', { name: 'View history' })).toHaveLength(3)
  })
})

describe('Namespace-scoped user without cluster access', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  test('Should render cluster names as disabled links when managedClustersState is empty', async () => {
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
          store.set(managedClustersState, [])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Clusters')
    await waitForText('local-cluster')

    expect(container.querySelector('td[data-label="Cluster"] a')).not.toBeInTheDocument()
    expect(container.querySelector('td[data-label="Cluster"] .link-disabled')).toBeInTheDocument()
  })

  test('Should show Restricted Access empty state when policy is propagated but user sees no results', async () => {
    // Root policy reports local-cluster in status.status, but no propagated policy is visible
    // (simulates a namespace-scoped user who cannot access the cluster namespace)
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [mockPolicy[0]])
          store.set(managedClustersState, [])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Access permissions needed')
    await waitForText(
      'To view these results, ask your cluster administrator for additional access. You can also get a compliance summary in the Details tab.'
    )
  })

  test('Should show default empty state when policy has no propagation status', async () => {
    // Policy has no status.status entries — not propagated anywhere, so no RBAC restriction
    const rootPolicyNoStatus: Policy = {
      ...mockPolicy[0],
      status: { compliant: 'Compliant', placement: [], status: [] },
    }
    const context: PolicyDetailsContext = { policy: rootPolicyNoStatus }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [rootPolicyNoStatus])
          store.set(managedClustersState, [])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('No results found')
    await waitForText('No results available.')
  })

  test('Should show partial access alert when user can see some but not all cluster results', async () => {
    // Root policy reports 2 clusters in status.status, but only 1 propagated policy is visible
    const rootPolicyTwoClusters: Policy = {
      ...mockPolicy[0],
      status: {
        compliant: 'Compliant',
        placement: mockPolicy[0].status!.placement!,
        status: [
          { clustername: 'local-cluster', clusternamespace: 'local-cluster', compliant: 'Compliant' },
          { clustername: 'cluster-2', clusternamespace: 'cluster-2', compliant: 'Compliant' },
        ],
      },
    }
    // Only the local-cluster propagated policy is visible (cluster-2 is inaccessible)
    const context: PolicyDetailsContext = { policy: rootPolicyTwoClusters }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [rootPolicyTwoClusters, mockPolicy[1]])
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Clusters')
    await waitForText('Showing results for 1 of 2 clusters.')
    await waitForText("You don't have permission to view results for the remaining clusters.")
    // Results for the visible cluster are still shown
    await waitForText('local-cluster')
  })
})

describe('Export from policy details results table', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  test('export button should produce a file for download', async () => {
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // wait page load
    await waitForText('Clusters')

    window.URL.createObjectURL = jest.fn()
    window.URL.revokeObjectURL = jest.fn()

    const { blobConstructorSpy, createElementSpy } = getCSVExportSpies()

    await clickByLabel('export-search-result')
    await clickByText('Export all to CSV')

    expect(blobConstructorSpy).toHaveBeenCalledWith(
      [
        'Cluster,Violations,Template,Dependencies,Message,Remediation,Last report\n' +
          '"local-cluster","No violations","policy-set-with-1-placement-policy-1","-","notification - namespaces [test] found as specified, therefore this Object template is compliant","inform","2022-02-16T19:07:46.000Z"',
      ],
      { type: 'text/csv' }
    )
    expect(getCSVDownloadLink(createElementSpy)?.value.download).toMatch(
      /^policy-set-with-1-placement-policy-test-[\d]+\.csv$/
    )
  })
})

describe('Search prefill from URL query string', () => {
  beforeEach(async () => {
    localStorage.clear()
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })

  test('Should prefill search bar when location.search contains a search param', async () => {
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter initialEntries={['?search=local-cluster']}>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Clusters')

    const searchInput = screen.getByPlaceholderText('Find clusters')
    expect(searchInput).toHaveValue('local-cluster')
  })

  test('Should have empty search bar when location.search is empty', async () => {
    const context: PolicyDetailsContext = { policy: mockPolicy[0] }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
          store.set(managedClustersState, [mockManagedCluster])
        }}
      >
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<PolicyDetailsResults />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Clusters')

    const searchInput = screen.getByPlaceholderText('Find clusters')
    expect(searchInput).toHaveValue('')
  })
})
