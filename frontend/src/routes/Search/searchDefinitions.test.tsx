/* Copyright Contributors to the Open Cluster Management project */
// Copyright (c) 2021 Red Hat, Inc.
// Copyright Contributors to the Open Cluster Management project
import { MockedProvider, MockedResponse } from '@apollo/client/testing'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { t } from '~/lib/test-helpers'
import { clusterManagementAddonsState, configMapsState, managedClusterInfosState } from '../../atoms'
import { ConfigMapApiVersion, ConfigMapKind } from '../../resources'
import { ManagedClusterInfoApiVersion, ManagedClusterInfoKind } from '../../resources/managed-cluster-info'
import { SearchResultItemsDocument } from './search-sdk/search-sdk'
import {
  CreateApplicationTopologyLink,
  CreateDetailsLink,
  CreateExternalLink,
  CreateExternalVMLink,
  CreateGlobalSearchDetailsLink,
  FormatLabels,
  FormatPolicyReportCategories,
  FormatPolicyReportPolicies,
  GetAge,
  getSearchDefinitions,
  GetUrlSearchParam,
  VMLaunchLinks,
  VMSnapshotIndications,
} from './searchDefinitions'

describe('GetAge', () => {
  it('renders timestamp with ISO format', () => {
    const item = {
      name: 'testName',
      namespace: 'testNamespace',
      created: '2020-11-30T14:34:20Z',
    }

    const { container } = render(<div>{GetAge(item, 'created')}</div>)

    expect(container).toBeInTheDocument()
  })

  it('renders timestamp without T format', () => {
    const item = {
      name: 'testName',
      namespace: 'testNamespace',
      created: '2020-11-3014:34:20Z',
    }

    const { container } = render(<div>{GetAge(item, 'created')}</div>)

    expect(container).toBeInTheDocument()
  })

  it('renders dash for missing timestamp', () => {
    const item = {
      name: 'testName',
      namespace: 'testNamespace',
    }

    const { container } = render(<div>{GetAge(item, 'created')}</div>)

    expect(container).toHaveTextContent('-')
  })
})

test('Correctly returns CreateDetailsLink - Cluster', () => {
  const item = {
    name: 'testClusterName',
    namespace: 'testClusterNamespace',
    kind: 'Cluster',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateDetailsLink - Argo Application', () => {
  const item = {
    name: 'testApplicationName',
    namespace: 'testApplicationNamespace',
    kind: 'Application',
    apigroup: 'argoproj.io',
    cluster: 'cluster',
    apiversion: 'v1alpha1',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateDetailsLink - NON-Application', () => {
  const item = {
    name: 'testApplicationName',
    namespace: 'testApplicationNamespace',
    kind: 'Application',
    cluster: 'testCluster',
    selfLink: '/self/link',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateDetailsLink - HUB-Policy', () => {
  const item = {
    name: 'testPolicyName',
    namespace: 'testPolicyNamespace',
    kind: 'Policy',
    _hubClusterResource: true,
    apigroup: 'policy.open-cluster-management.io',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateDetailsLink - Managed-Policy', () => {
  const item = {
    name: 'testPolicyName',
    namespace: 'testPolicyNamespace',
    kind: 'Policy',
    cluster: 'testCluster',
    selfLink: '/self/link',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateDetailsLink - PolicyReport', () => {
  const item = {
    name: 'testPolicyReport',
    namespace: 'testPolicyReportNamespace',
    kind: 'PolicyReport',
    cluster: 'testCluster',
    selfLink: '/self/link',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateDetailsLink - Default', () => {
  const item = {
    name: 'testPodName',
    namespace: 'testPodNamespace',
    kind: 'Pod',
    cluster: 'testCluster',
    selfLink: '/self/link',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed hub default resource', () => {
  const item = {
    name: 'testPodName',
    namespace: 'testPodNamespace',
    kind: 'Pod',
    cluster: 'testCluster',
    selfLink: '/self/link',
    managedHub: 'global-hub',
  }
  const { baseElement } = render(
    <StateProvider
      initializeStore={(store) => {
        store.set(managedClusterInfosState, [
          {
            apiVersion: ManagedClusterInfoApiVersion,
            kind: ManagedClusterInfoKind,
            metadata: {
              name: 'testCluster',
              namespace: 'testCluster',
            },
            status: {
              consoleURL: 'https://testCluster.com',
              conditions: [],
              version: '1.17',
            },
          },
        ])
      }}
    >
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed cluster default resource', () => {
  const item = {
    name: 'testPodName',
    namespace: 'testPodNamespace',
    kind: 'Pod',
    cluster: 'testCluster',
    selfLink: '/self/link',
    managedHub: 'leaf-hub',
  }
  const { baseElement } = render(
    <StateProvider
      initializeStore={(store) => {
        store.set(managedClusterInfosState, [
          {
            apiVersion: ManagedClusterInfoApiVersion,
            kind: ManagedClusterInfoKind,
            metadata: {
              name: 'leaf-hub',
              namespace: 'leaf-hub',
            },
            status: {
              consoleURL: 'https://leaf-hub.com',
              conditions: [],
              version: '1.17',
            },
          },
        ])
      }}
    >
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed hub Cluster resource', () => {
  const item = {
    name: 'testClusterName',
    namespace: 'testClusterNamespace',
    kind: 'Cluster',
    managedHub: 'global-hub',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed cluster Cluster resource', () => {
  const item = {
    name: 'testClusterName',
    namespace: 'testClusterNamespace',
    kind: 'Cluster',
    managedHub: 'leaf-hub',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed hub Argo Application resource', () => {
  const item = {
    apigroup: 'argoproj.io',
    apiversion: 'v1alpha1',
    name: 'testClusterName',
    namespace: 'testClusterNamespace',
    kind: 'Application',
    managedHub: 'global-hub',
    cluster: 'local-cluster',
    _hubClusterResource: 'true',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed cluster Argo Application resource', () => {
  const item = {
    apigroup: 'argoproj.io',
    apiversion: 'v1alpha1',
    name: 'testClusterName',
    namespace: 'testClusterNamespace',
    kind: 'Application',
    managedHub: 'global-hub',
    cluster: 'leaf-cluster',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed hub Policy resource', () => {
  const item = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    cluster: 'leaf-hub',
    compliant: 'NonCompliant',
    kind: 'Policy',
    managedHub: 'global-hub',
    name: 'hub-a-policy-test',
    namespace: 'default',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed cluster Policy resource', () => {
  const item = {
    apigroup: 'policy.open-cluster-management.io',
    apiversion: 'v1',
    cluster: 'local-cluster',
    compliant: 'NonCompliant',
    kind: 'Policy',
    managedHub: 'global-hub',
    name: 'global-policy',
    namespace: 'default',
    _hubClusterResource: 'true',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed hub PolicyReport resource', () => {
  const item = {
    apigroup: 'wgpolicyk8s.io',
    apiversion: 'v1alpha2',
    name: 'local-cluster-policyreport',
    namespace: 'testClusterNamespace',
    kind: 'PolicyReport',
    managedHub: 'global-hub',
    cluster: 'local-cluster',
    _hubClusterResource: 'true',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateGlobalSearchDetailsLink managed cluster PolicyReport resource', () => {
  const item = {
    apigroup: 'wgpolicyk8s.io',
    apiversion: 'v1alpha2',
    name: 'leaf-cluster-policyreport',
    namespace: 'testClusterNamespace',
    kind: 'PolicyReport',
    managedHub: 'global-hub',
    cluster: 'leaf-cluster',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateGlobalSearchDetailsLink item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateApplicationTopologyLink', () => {
  const item = {
    name: 'testApp',
    namespace: 'testNamespace',
    kind: 'Application',
    apiversion: 'v1alpha1',
    apigroup: 'argoproj.io',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateApplicationTopologyLink item={item} t={t} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateApplicationTopologyLink - global search', () => {
  const item = {
    name: 'testApp',
    namespace: 'testNamespace',
    kind: 'Application',
    apiversion: 'v1alpha1',
    apigroup: 'argoproj.io',
    managedHub: 'global-hub',
    cluster: 'test-cluster',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateApplicationTopologyLink item={item} t={t} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('does not link unsupported Applications to a topology', () => {
  const item = {
    name: 'testApp',
    namespace: 'testNamespace',
    kind: 'Application',
    apiversion: 'v1beta1',
    apigroup: 'legacy.example.io',
  }

  render(
    <StateProvider>
      <MemoryRouter>
        <CreateApplicationTopologyLink item={item} t={t} />
      </MemoryRouter>
    </StateProvider>
  )

  expect(screen.queryByRole('link', { name: 'View topology' })).not.toBeInTheDocument()
})

test('Correctly returns empty CreateApplicationTopologyLink', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
    dashboard: '',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateApplicationTopologyLink item={item} t={t} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns CreateExternalLink from consoleURL', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
    consoleURL: 'http://consoleurl',
  }
  const result = CreateExternalLink(item, t)
  expect(result).toMatchSnapshot()
})

test('Correctly returns CreateExternalLink from clusterip', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
    clusterip: 'http://clusterip',
  }
  const result = CreateExternalLink(item, t)
  expect(result).toMatchSnapshot()
})

test('Correctly returns empty CreateExternalLink', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
  }
  const result = CreateExternalLink(item, t)
  expect(result).toMatchSnapshot()
})

test('Correctly returns label components', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
    label: 'testlabel=label1; testlabel=label2',
  }
  const result = FormatLabels(item)
  expect(result).toMatchSnapshot()
})

test('Correctly returns policyreport policies', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
    rules:
      'AUTH_OPERATOR_PROXY_ERROR; CONTAINER_ROOT_PARTITION_SIZE; MASTER_DEFINED_AS_MACHINESETS; NODES_MINIMUM_REQUIREMENTS_NOT_MET; UNSUPPORT_SDN_PLUGIN',
    category: 'testcategory=category1; testcategory=category2',
  }
  const result = FormatPolicyReportPolicies(item)
  expect(result).toMatchSnapshot()
})

test('Correctly returns category components', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
    category: 'testcategory=category1; testcategory=category2',
  }
  const result = FormatPolicyReportCategories(item.category)
  expect(result).toMatchSnapshot()
})

test('Correctly returns empty labels', () => {
  const item = {
    name: 'testName',
    namespace: 'testNamespace',
  }
  const result = FormatLabels(item)
  expect(result).toMatchSnapshot()
})

test('Correctly returns all resource definitions', () => {
  const testItem = {
    name: 'testName',
    namespace: 'testNamespace',
    kind: 'Pod',
    cluster: 'testCluster',
    label: 'testLabel=label; testLabel1=label1',
    selfLink: '/apigroup/cluster/name',
    created: '2021-01-01T00:00:00Z',
  }
  const searchDefinitions = getSearchDefinitions(t)
  const defKeys = Object.keys(searchDefinitions) as (keyof typeof searchDefinitions)[]
  defKeys.forEach((key) => {
    const definition = searchDefinitions[key].columns.map((col: any) => {
      if (typeof col.cell === 'function') {
        col.cell = col.cell(testItem)
      }
      return col
    })
    expect(definition).toMatchSnapshot(`SearchDefinitions-${key}`)
  })
})

test('Correctly returns Cluster resource definitions in global search', () => {
  const testItem = {
    name: 'test-cluster',
    namespace: 'test-cluster',
    kind: 'Cluster',
    cluster: 'test-cluster',
    managedHub: 'global-hub',
    label: 'testLabel=label; testLabel1=label1',
    created: '2021-01-01T00:00:00Z',
  }
  const searchDefinitions = getSearchDefinitions(t, true)
  const definition = searchDefinitions['cluster'].columns.map((col: any) => {
    if (typeof col.cell === 'function') {
      col.cell = col.cell(testItem)
    }
    return col
  })
  expect(definition).toMatchSnapshot(`SearchDefinitions-Cluster-globalhub`)
})

test('Correctly returns resource with managedHub column', () => {
  const testItem = {
    cluster: 'testCluster',
    managedHub: 'testManagedHub',
    kind: 'Node',
    apiversion: 'v1',
    name: 'node.1',
  }

  const nodeDefinition = getSearchDefinitions(t).node
  const definition = nodeDefinition.columns.map((col: any) => {
    if (typeof col.cell === 'function') {
      col.cell = col.cell(testItem)
    }
    return col
  })
  expect(definition).toMatchSnapshot('SearchDefinitions-global-node')
})

test('Correctly returns url search params with all params & apigroup', () => {
  const item = {
    cluster: 'testCluster',
    kind: 'Pod',
    apiversion: 'v1',
    name: 'testName',
    namespace: 'testNamespace',
  }
  const result = GetUrlSearchParam(item)
  expect(result).toMatchSnapshot()
})

test('Correctly returns url search params with all params without apigroup', () => {
  const item = {
    cluster: 'testCluster',
    kind: 'Pod',
    apiversion: 'v1',
    name: 'testName',
    namespace: 'testNamespace',
  }
  const result = GetUrlSearchParam(item)
  expect(result).toMatchSnapshot()
})

test('Correctly returns url search params with 0 params', () => {
  const item = {
    cluster: 'testCluster',
  }
  const result = GetUrlSearchParam(item)
  expect(result).toMatchSnapshot()
})

test('Correctly returns CreateExternalVMLink', () => {
  const item = {
    cluster: 'testCluster',
    name: 'testVM',
    namespace: 'testVM',
  }
  const { baseElement } = render(
    <StateProvider
      initializeStore={(store) => {
        store.set(managedClusterInfosState, [
          {
            apiVersion: ManagedClusterInfoApiVersion,
            kind: ManagedClusterInfoKind,
            metadata: {
              name: 'testCluster',
              namespace: 'testCluster',
            },
            status: {
              consoleURL: 'https://testCluster.com',
              conditions: [],
              version: '1.17',
            },
          },
        ])
      }}
    >
      <MemoryRouter>
        <CreateExternalVMLink item={item} t={t} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns empty CreateExternalVMLink', () => {
  const item = {
    cluster: 'testCluster',
    name: 'testVM',
    namespace: 'testVM',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <CreateExternalVMLink item={item} t={t} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

function clusterConsoleSearchMock(item: Record<string, string>, items: Record<string, string>[]): MockedResponse {
  return {
    request: {
      query: SearchResultItemsDocument,
      variables: {
        input: [
          {
            keywords: [],
            filters: [
              { property: 'kind', values: ['Cluster'] },
              { property: 'name', values: [item.cluster] },
              ...(item.managedHub ? [{ property: 'managedHub', values: [item.managedHub] }] : []),
            ],
            limit: 10,
          },
        ],
      },
    },
    result: {
      data: {
        searchResult: [
          {
            items,
            __typename: 'SearchResult',
          },
        ],
      },
    },
    maxUsageCount: Number.POSITIVE_INFINITY,
  }
}

function renderVMLaunchLinks(item: Record<string, string>, mocks: MockedResponse[] = []) {
  return render(
    <StateProvider>
      <MemoryRouter>
        <MockedProvider mocks={mocks}>
          <VMLaunchLinks item={item} t={t} />
        </MockedProvider>
      </MemoryRouter>
    </StateProvider>
  )
}

test('Correctly returns VMLaunchLinks', () => {
  const item = {
    cluster: 'testCluster',
    name: 'testVM',
    namespace: 'testVM',
  }
  const { baseElement } = render(
    <StateProvider
      initializeStore={(store) => {
        store.set(configMapsState, [
          {
            apiVersion: ConfigMapApiVersion,
            kind: ConfigMapKind,
            metadata: {
              name: 'grafana-dashboard-acm-openshift-virtualization-single-vm-view',
              namespace: 'open-cluster-management',
            },
            data: {
              'acm-openshift-virtualization-single-vm-view.json': '{ "uid": "dashboardID" }',
            },
          },
        ])
        store.set(clusterManagementAddonsState, [
          {
            apiVersion: 'addon.open-cluster-management.io/v1alpha1',
            kind: 'ClusterManagementAddOn',
            metadata: {
              annotations: {
                'console.open-cluster-management.io/launch-link': 'https://testURL.com',
              },
              labels: {
                'installer.name': 'multiclusterhub',
                'installer.namespace': 'open-cluster-management',
              },
              name: 'observability-controller',
            },
            spec: {},
          },
        ])
      }}
    >
      <MemoryRouter>
        <MockedProvider mocks={[clusterConsoleSearchMock(item, [])]}>
          <VMLaunchLinks item={item} t={t} />
        </MockedProvider>
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('VM launch links use the managed cluster console URL from search', async () => {
  const user = userEvent.setup()
  const item = {
    cluster: 'spoke-cluster',
    name: 'testVM',
    namespace: 'vm-ns',
    managedHub: 'leaf-hub',
  }
  renderVMLaunchLinks(item, [
    clusterConsoleSearchMock(item, [
      {
        name: 'spoke-cluster',
        managedHub: 'leaf-hub',
        consoleURL: 'https://spoke.example.com/',
      },
    ]),
  ])

  await user.click(screen.getByRole('button', { name: 'Launch links' }))

  const details = await screen.findByRole('link', { name: 'Virtual machine details' })
  const consoleLink = screen.getByRole('link', { name: 'Virtual machine console' })
  expect(details).toHaveAttribute('href', 'https://spoke.example.com/k8s/ns/vm-ns/kubevirt.io~v1~VirtualMachine/testVM')
  expect(consoleLink).toHaveAttribute(
    'href',
    'https://spoke.example.com/k8s/ns/vm-ns/kubevirt.io~v1~VirtualMachine/testVM/console'
  )
})

test('VM launch links fall back to the local cluster console URL when search has no match', async () => {
  const user = userEvent.setup()
  const item = {
    cluster: 'testCluster',
    name: 'testVM',
    namespace: 'testVM',
  }
  render(
    <StateProvider
      initializeStore={(store) => {
        store.set(managedClusterInfosState, [
          {
            apiVersion: ManagedClusterInfoApiVersion,
            kind: ManagedClusterInfoKind,
            metadata: {
              name: 'testCluster',
              namespace: 'testCluster',
            },
            status: {
              consoleURL: 'https://testCluster.com',
              conditions: [],
              version: '1.17',
            },
          },
        ])
      }}
    >
      <MemoryRouter>
        <MockedProvider mocks={[clusterConsoleSearchMock(item, [])]}>
          <VMLaunchLinks item={item} t={t} />
        </MockedProvider>
      </MemoryRouter>
    </StateProvider>
  )

  await user.click(screen.getByRole('button', { name: 'Launch links' }))

  expect(await screen.findByRole('link', { name: 'Virtual machine details' })).toHaveAttribute(
    'href',
    'https://testCluster.com/k8s/ns/testVM/kubevirt.io~v1~VirtualMachine/testVM'
  )
})

test('Correctly returns VirtualMachineSnapshot indications', () => {
  const item = {
    name: 'test-snapshot',
    namespace: 'testNamespace',
    indications: 'indication1; indication2',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <VMSnapshotIndications item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})

test('Correctly returns empty VirtualMachineSnapshot indications', () => {
  const item = {
    name: 'test-snapshot',
    namespace: 'testNamespace',
  }
  const { baseElement } = render(
    <StateProvider>
      <MemoryRouter>
        <VMSnapshotIndications item={item} />
      </MemoryRouter>
    </StateProvider>
  )
  expect(baseElement).toMatchSnapshot()
})
