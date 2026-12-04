/* Copyright Contributors to the Open Cluster Management project */
import { render, waitFor, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import {
  placementBindingsState,
  placementsState,
  policiesState,
  policyAutomationState,
  policySetsState,
  managedClustersState,
} from '../../../atoms'
import { nockIgnoreApiPaths, nockIgnoreRBAC } from '../../../lib/nock-util'
import { clickElement, getCSVDownloadLink, getCSVExportSpies, waitForText } from '~/lib/test-util'
import { ManagedCluster, Placement, PlacementBinding } from '../../../resources'
import PoliciesPage, { AddToPolicySetModal, DeletePolicyModal, PolicyTableItem } from './Policies'
import {
  mockPolicy,
  mockEmptyPolicy,
  mockPolicySets,
  mockPendingPolicy,
  mockPolicyBinding,
  mockPolicyAutomation,
  mockOrderPolicy,
  mockPolicyWithDeletePrune,
} from '../governance.sharedMocks'

describe('Policies Page', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  test('Should render empty Policies page correctly', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockEmptyPolicy)
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText("You don't have any policies yet")
  })

  test('Should render Policies page correctly', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText(mockPolicy[0].metadata.name!)

    // Sorting
    await clickElement(screen.getByRole('button', { name: 'Cluster violations' }))
    await clickElement(screen.getByRole('button', { name: 'Namespace' }))
    await clickElement(screen.getByRole('button', { name: 'Name' }))
    // Verify annotation dropdown
    await clickElement(screen.getAllByRole('button', { name: /details/i })[0])
    await waitForText('Add')
    await clickElement(screen.getAllByRole('button', { name: /details/i })[1])
    await waitForText('Test policy description')
  })

  test('Shows the dependency gate summary and links to Results', async () => {
    const policy = {
      ...mockPolicy[0],
      spec: {
        ...mockPolicy[0].spec,
        dependencies: [
          {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'Policy',
            name: 'prerequisite',
            compliance: 'NonCompliant' as const,
          },
        ],
      },
      status: {
        ...mockPolicy[0].status,
        status: [{ clustername: 'local-cluster', clusternamespace: 'local-cluster', compliant: 'Pending' }],
      },
    }
    const replica = {
      ...mockPolicy[1],
      metadata: {
        ...mockPolicy[1].metadata,
        name: `${policy.metadata.namespace}.${policy.metadata.name}`,
        labels: {
          ...mockPolicy[1].metadata.labels,
          'policy.open-cluster-management.io/cluster-name': 'local-cluster',
        },
      },
      spec: {
        ...policy.spec,
        dependencies: policy.spec.dependencies.map((dep) => ({
          ...dep,
          name: `${policy.metadata.namespace}.${dep.name}`,
        })),
      },
    }
    const prerequisite = {
      ...replica,
      metadata: { ...replica.metadata, name: `${policy.metadata.namespace}.prerequisite` },
      status: { compliant: 'Compliant' as const },
    }
    const availableCluster: ManagedCluster = {
      apiVersion: 'cluster.open-cluster-management.io/v1',
      kind: 'ManagedCluster',
      metadata: { name: 'local-cluster' },
      status: {
        allocatable: { cpu: '', memory: '' },
        capacity: { cpu: '', memory: '' },
        conditions: [{ type: 'ManagedClusterConditionAvailable', status: 'True' }],
        version: { kubernetes: '' },
        clusterClaims: [],
      },
    }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [policy, replica, prerequisite])
          store.set(managedClustersState, [availableCluster])
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )
    const link = await screen.findByRole('link', { name: /View dependency results.*1 not met/ })
    expect(link).toHaveAttribute(
      'href',
      `/multicloud/governance/policies/details/${policy.metadata.namespace}/${policy.metadata.name}/results`
    )
    expect(screen.getByRole('columnheader', { name: 'Dependencies' })).toBeInTheDocument()
  })

  test('Should render Policies page correctly with Default selected Columns', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPendingPolicy)
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText(mockPendingPolicy[0].metadata.name!)
    await waitForText('Name')
    await waitForText('Namespace')
    await waitForText('Remediation')
    await waitForText('Cluster violations')
    await waitForText('Source')
    await waitForText('Policy set')
    expect(screen.queryByRole('columnheader', { name: /Status/ })).not.toBeInTheDocument()
    // This is dot dot dot action button
    await screen.getAllByRole('button', { name: 'Actions' })

    // Add a non-default column
    await clickElement(screen.getByRole('button', { name: /columns-management/i }))
    await waitForText('Manage columns', true)
    await clickElement(screen.getByTestId('checkbox-status'))
    await clickElement(screen.getByRole('button', { name: /save/i }))
    expect(screen.getByRole('columnheader', { name: /Status/ })).toBeInTheDocument()

    await clickElement(screen.getByRole('button', { name: /columns-management/i }))
    await waitForText('Manage columns', true)
    await clickElement(screen.getByRole('button', { name: /restore defaults/i }))
    // Verify that the Status column was unchecked.
    expect(screen.getByTestId('checkbox-status')).not.toBeChecked()
    await clickElement(screen.getByRole('button', { name: /save/i }))
    // Verify that the Status column is no longer present
    expect(screen.queryByRole('columnheader', { name: /Status/ })).not.toBeInTheDocument()
  })

  test('Should sort Policy automation correctly', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockOrderPolicy)
          store.set(policyAutomationState, [mockPolicyAutomation])
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )
    // Add the automation column
    await clickElement(screen.getByRole('button', { name: /columns-management/i }))
    await waitForText('Manage columns', true)
    await clickElement(screen.getByTestId('checkbox-automation'))
    await clickElement(screen.getByRole('button', { name: /save/i }))
    expect(screen.getByRole('columnheader', { name: /Automation/i })).toBeInTheDocument()
    await clickElement(screen.getByRole('button', { name: 'Automation' }))
    expect(screen.getByRole('columnheader', { name: /Automation/i })).toHaveAttribute('aria-sort', 'ascending')

    // 'policy-set-with-1-placement-policy'
    const automationName = screen.getByRole('button', {
      name: mockPolicyAutomation.metadata.name,
    })
    const configure = screen.getByRole('link', {
      name: /configure/i,
    })

    // 'configure' comes before 'automationName'
    expect(configure.compareDocumentPosition(automationName)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  test('Should sort Policy status correctly', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockOrderPolicy)
          store.set(policyAutomationState, [mockPolicyAutomation])
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )
    // Add the status column
    await clickElement(screen.getByRole('button', { name: /columns-management/i }))
    await waitForText('Manage columns', true)
    await clickElement(screen.getByTestId('checkbox-status'))
    await clickElement(screen.getByRole('button', { name: /save/i }))
    expect(screen.getByRole('columnheader', { name: /Status/i })).toBeInTheDocument()
    await clickElement(screen.getByRole('button', { name: /Status/i }))
    expect(screen.getByRole('columnheader', { name: /Status/i })).toHaveAttribute('aria-sort', 'ascending')

    const enabled = screen.getByText('Enabled')
    const disabled = screen.getByText('Disabled')

    // 'disabled' comes before 'enabled'
    expect(disabled.compareDocumentPosition(enabled)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  test('Should sort Policy source correctly', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockOrderPolicy)
          store.set(policyAutomationState, [mockPolicyAutomation])
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )
    expect(screen.getByRole('columnheader', { name: /Source/i })).toBeInTheDocument()
    await clickElement(screen.getByRole('button', { name: /Source/i }))
    expect(screen.getByRole('columnheader', { name: /Source/i })).toHaveAttribute('aria-sort', 'ascending')

    const local = screen.getByText('Local')
    const me = screen.getByText('Managed externally')

    // 'Local' comes before 'Managed externally'
    expect(local.compareDocumentPosition(me)).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  test('Should have correct links to PolicySet & Policy detail results pages', async () => {
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy.slice(0, 2))
          store.set(policySetsState, [mockPolicySets[0]])
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for page load
    await waitForText(mockPolicy[0].metadata.name!)
    // Verify the PolicySet column has loaded correctly and has the correct link to PolicySets page
    await waitForText(mockPolicySets[0].metadata.name!)
    await waitFor(() =>
      // need to use index [1] because the name column is also an "a" element
      expect(container.querySelectorAll('a')[1]).toHaveAttribute(
        'href',
        '/multicloud/governance/policy-sets?search%3D%7B%22name%22%3A%5B%22policy-set-with-1-placement%22%5D%2C%22namespace%22%3A%5B%22test%22%5D%7D'
      )
    )
    // Verify the Cluster violations column has the correct link to policy details page
    await waitFor(() =>
      // need to use index [1] because the name column is also an "a" element
      expect(container.querySelectorAll('a')[2]).toHaveAttribute(
        'href',
        '/multicloud/governance/policies/details/test/policy-set-with-1-placement-policy/results?sort=-1'
      )
    )
  })

  test('should show enforce filter without (overridden)', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicyBinding)
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('enforce (overridden)')
    await waitForText('Filter')
    await clickElement(screen.getByRole('button', { name: 'Filter' }))
    await waitForText('Enforce')
    const enforceDiv = screen.getByText('Enforce').closest('div')
    within(enforceDiv!).getByText('1')
  })
})

describe('Add Policy to policy set', () => {
  test('should render AddToPolicySetModal', async () => {
    let isClosed = false
    const tableItem: PolicyTableItem = {
      policy: mockPolicy[2],
      source: 'Local',
    }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, [mockPolicy[2]])
          store.set(policySetsState, [mockPolicySets[1]])
        }}
      >
        <MemoryRouter>
          <AddToPolicySetModal
            policyTableItems={[tableItem]}
            onClose={() => {
              isClosed = true
            }}
          />
        </MemoryRouter>
      </StateProvider>
    )
    await clickElement(
      screen.getByRole('combobox', {
        name: 'Select a policy set',
      })
    )
    await clickElement(screen.getByRole('option', { name: 'policy-set-with-1-placement' }))
    await clickElement(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(isClosed).toBe(true))
  })
})

describe('Delete policy modal with shared placements and bindings', () => {
  test('should show two warnings', async () => {
    const tableItem: PolicyTableItem = {
      policy: {
        apiVersion: 'policy.open-cluster-management.io/v1',
        kind: 'Policy',
        metadata: {
          name: 'my-policy',
          namespace: 'test',
        },
        spec: {
          disabled: false,
        },
      },
      source: 'Local',
    }
    const placement: Placement = {
      apiVersion: 'cluster.open-cluster-management.io/v1beta1',
      kind: 'Placement',
      metadata: {
        name: 'all-clusters',
        namespace: 'test',
      },
      spec: {},
    }
    const placementLegacy: Placement = {
      apiVersion: 'cluster.open-cluster-management.io/v1beta1',
      kind: 'Placement',
      metadata: {
        name: 'all-clusters-legacy',
        namespace: 'test',
      },
      spec: {},
    }
    const placementBinding1: PlacementBinding = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'PlacementBinding',
      metadata: {
        name: 'all-clusters-placement',
        namespace: 'test',
      },
      placementRef: {
        apiGroup: 'cluster.open-cluster-management.io',
        kind: 'Placement',
        name: 'all-clusters',
      },
      subjects: [
        {
          apiGroup: 'policy.open-cluster-management.io',
          kind: 'Policy',
          name: 'my-policy',
        },
        {
          apiGroup: 'policy.open-cluster-management.io',
          kind: 'Policy',
          name: 'an-unrelated-policy',
        },
      ],
    }
    const placementBinding2: PlacementBinding = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'PlacementBinding',
      metadata: {
        name: 'all-clusters-legacy-placement',
        namespace: 'test',
      },
      placementRef: {
        apiGroup: 'cluster.open-cluster-management.io',
        kind: 'Placement',
        name: 'all-clusters-legacy',
      },
      subjects: [
        {
          apiGroup: 'policy.open-cluster-management.io',
          kind: 'Policy',
          name: 'my-policy',
        },
        {
          apiGroup: 'policy.open-cluster-management.io',
          kind: 'Policy',
          name: 'an-unrelated-policy',
        },
      ],
    }
    const placementBinding3: PlacementBinding = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'PlacementBinding',
      metadata: {
        name: 'other-placement',
        namespace: 'test',
      },
      placementRef: {
        apiGroup: 'cluster.open-cluster-management.io',
        kind: 'Placement',
        name: 'all-clusters',
      },
      subjects: [
        {
          apiGroup: 'policy.open-cluster-management.io',
          kind: 'Policy',
          name: 'an-unrelated-policy2',
        },
      ],
    }
    const placementBinding4: PlacementBinding = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'PlacementBinding',
      metadata: {
        name: 'other-legacy-placement',
        namespace: 'test',
      },
      placementRef: {
        apiGroup: 'cluster.open-cluster-management.io',
        kind: 'Placement',
        name: 'all-clusters-legacy',
      },
      subjects: [
        {
          apiGroup: 'policy.open-cluster-management.io',
          kind: 'Policy',
          name: 'an-unrelated-policy2',
        },
      ],
    }
    const onClose = () => {}

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(placementsState, [placement, placementLegacy])
          store.set(placementBindingsState, [
            placementBinding1,
            placementBinding2,
            placementBinding3,
            placementBinding4,
          ])
        }}
      >
        <DeletePolicyModal item={tableItem} onClose={onClose} />
      </StateProvider>
    )

    screen.getByRole('heading', { name: 'Warning alert: These PlacementBindings are in use elsewhere' })
    screen.getByText('all-clusters-placement, all-clusters-legacy-placement')
    screen.getByRole('heading', { name: 'Warning alert: These Placements are in use elsewhere' })
    screen.getByText('all-clusters, all-clusters-legacy')
  })
})
describe('Export from policy table', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })
  test('export button should produce a file for download', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
        }}
      >
        <MemoryRouter>
          <PoliciesPage />
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText(mockPolicy[0].metadata.name!)
    window.URL.createObjectURL = jest.fn()
    window.URL.revokeObjectURL = jest.fn()

    const { blobConstructorSpy, createElementSpy } = getCSVExportSpies()

    await clickElement(screen.getByLabelText('export-search-result'))
    await clickElement(screen.getByText('Export all to CSV'))
    expect(blobConstructorSpy).toHaveBeenCalledWith(
      [
        'Name,Namespace,Status,Remediation,Policy set,Cluster violations,Dependencies,Source,Automation,Created,Description,Standards,Controls,Categories\n' +
          '"policy-set-with-1-placement-policy","test","Enabled","inform","-","no violations: 1 cluster, violations: 0 clusters, pending: 0 clusters, unknown: 0 clusters","-","Local","-",-,"-","NIST SP 800-53","CM-2 Baseline Configuration","CM Configuration Management"\n' +
          '"policy1","test","Enabled","inform","-","-","-","Local","-",-,"Test policy description","NIST SP 800-53","CM-2 Baseline Configuration","CM Configuration Management"',
      ],
      { type: 'text/csv' }
    )
    expect(getCSVDownloadLink(createElementSpy)?.value.download).toMatch(/^rhacmallpolicies-[\d]+\.csv$/)
  })
})

describe('Delete policy modal with delete prune behavior', () => {
  test('should show delete prune warning when deleting policy with delete prune behavior', async () => {
    const tableItem: PolicyTableItem = {
      policy: mockPolicyWithDeletePrune,
      source: 'Local',
    }
    const onClose = () => {}

    render(
      <StateProvider>
        <DeletePolicyModal item={tableItem} onClose={onClose} />
      </StateProvider>
    )

    screen.getByRole('heading', { name: 'Warning alert: Some policies have the Prune parameter set.' })
    screen.getByText('Deleting this policy might delete some related objects on the managed cluster(s).')
  })

  test('should not show delete prune warning when deleting policy without delete prune behavior', async () => {
    const tableItem: PolicyTableItem = {
      policy: mockPolicy[0],
      source: 'Local',
    }
    const onClose = () => {}

    render(
      <StateProvider>
        <DeletePolicyModal item={tableItem} onClose={onClose} />
      </StateProvider>
    )

    expect(
      screen.queryByRole('heading', { name: 'Warning alert: Some policies have the Prune parameter set.' })
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText('Deleting this policy might delete some related objects on the managed cluster(s).')
    ).not.toBeInTheDocument()
  })
})
