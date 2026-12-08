/* Copyright Contributors to the Open Cluster Management project */
import { MockedProvider } from '@apollo/client/testing'
import { render, screen, waitFor } from '@testing-library/react'
import { GraphQLError } from 'graphql'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { v4 as uuidv4 } from 'uuid'
import { isFineGrainedRbacEnabledState, Settings, settingsState } from '../../../atoms'
import nock from 'nock'
import {
  nockCreate,
  nockIgnoreApiPaths,
  nockIgnoreClusterVersion,
  nockIgnoreRBAC,
  nockManagedClusterView,
  nockRequest,
} from '../../../lib/nock-util'
import { wait, waitForNocks } from '../../../lib/test-util'
import { SearchResultItemsDocument } from '../search-sdk/search-sdk'
import SnapshotsTab from './SnapshotsTab'

// Mock UUID v4 to return predictable values during testing
jest.mock('uuid', () => ({
  v4: jest.fn(),
}))

const mockUuidV4 = jest.mocked(uuidv4 as () => string)
const MOCKED_UUID = 'MOCKED_UUID'

const mockSettings: Settings = {
  SEARCH_RESULT_LIMIT: '1000',
}

const getCanUserCreateMCVReq = {
  apiVersion: 'authorization.k8s.io/v1',
  kind: 'SelfSubjectAccessReview',
  metadata: {},
  spec: {
    resourceAttributes: {
      resource: 'managedclusterviews',
      verb: 'create',
      group: 'view.open-cluster-management.io',
    },
  },
}

const getCanUserCreateMCVRes = {
  kind: 'SelfSubjectAccessReview',
  apiVersion: 'authorization.k8s.io/v1',
  spec: {
    resourceAttributes: {
      verb: 'create',
      group: 'view.open-cluster-management.io',
      resource: 'managedclusterviews',
    },
  },
  status: {
    allowed: true,
    reason:
      'RBAC: allowed by ClusterRoleBinding "cluster-admins" of ClusterRole "cluster-admin" to Group "system:cluster-admins"',
  },
}

const mcvScope = {
  name: 'centos-stream9',
  resource: 'virtualmachine.v1.kubevirt.io',
  namespace: 'openshift-cnv',
}

const mcvStatus = {
  conditions: [
    {
      message: 'Watching resources successfully',
      reason: 'GetResourceProcessing',
      status: 'True',
      type: 'Processing',
    },
  ],
  result: {
    result: {
      apiVersion: 'kubevirt.io/v1',
      kind: 'VirtualMachine',
      metadata: {
        creationTimestamp: '2024-10-02T20:02:14Z',
        finalizers: ['kubevirt.io/virtualMachineControllerFinalize'],
        name: 'centos-stream9',
        namespace: 'openshift-cnv',
        resourceVersion: '112564972',
        uid: '4d2cd231-0794-4a4b-89a3-90bb8b6ea89b',
      },
      status: {
        printableStatus: 'Running',
        ready: true,
      },
    },
  },
}

describe('SnapshotsTab', () => {
  beforeEach(() => {
    // Reset the mock before each test
    mockUuidV4.mockReset()

    nockIgnoreApiPaths()
    nockIgnoreClusterVersion()
    Object.defineProperty(window, 'location', {
      value: {
        pathname: '/multicloud/search/resources',
        search:
          '?cluster=local-cluster&kind=VirtualMachine&apiversion=kubevirt.io/v1&namespace=openshift-cnv&name=centos-stream9&_hubClusterResource=true',
      },
    })
  })
  it('should render tab in loading state', async () => {
    nockIgnoreRBAC()
    mockUuidV4.mockReturnValue(MOCKED_UUID)
    // Use raw nock (untracked by window.pendingNocks) so that MCV requests
    // fired by the component don't cause "unused nock" failures in afterEach.
    nock(process.env.JEST_DEFAULT_HOST as string)
      .persist()
      .post(/managedclusterviews/)
      .optionally()
      .reply(201, {})
      .get(/managedclusterviews/)
      .optionally()
      .reply(200, {})
      .delete(/managedclusterviews/)
      .optionally()
      .reply(200, {})
    const mocks = [
      {
        request: {
          query: SearchResultItemsDocument,
          variables: {
            input: [
              {
                keywords: [],
                filters: [
                  {
                    property: 'kind',
                    values: ['VirtualMachineSnapshot'],
                  },
                  { property: 'sourceName', values: ['centos-stream9'] },
                ],
                limit: 1000,
              },
            ],
          },
        },
        result: {
          data: {},
          loading: true,
        },
      },
    ]
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(settingsState, mockSettings)
        }}
      >
        <MemoryRouter>
          <MockedProvider mocks={mocks}>
            <SnapshotsTab />
          </MockedProvider>
        </MemoryRouter>
      </StateProvider>
    )
    // Test the loading state while  queries finish
    expect(screen.getByText('Loading')).toBeInTheDocument()
  })

  it('should render tab with errors', async () => {
    nockIgnoreRBAC()
    mockUuidV4.mockReturnValue(MOCKED_UUID)
    // Use raw persistent nocks for MCV requests since this test focuses on
    // GraphQL error rendering, not the MCV lifecycle sequence.
    nock(process.env.JEST_DEFAULT_HOST as string)
      .persist()
      .post(/managedclusterviews/)
      .optionally()
      .reply(201, {})
      .get(/managedclusterviews/)
      .optionally()
      .reply(200, {})
      .delete(/managedclusterviews/)
      .optionally()
      .reply(200, {})
    const mocks = [
      {
        request: {
          query: SearchResultItemsDocument,
          variables: {
            input: [
              {
                keywords: [],
                filters: [
                  {
                    property: 'kind',
                    values: ['VirtualMachineSnapshot'],
                  },
                  { property: 'sourceName', values: ['centos-stream9'] },
                ],
                limit: 1000,
              },
            ],
          },
        },
        result: {
          data: {},
          errors: [new GraphQLError('Error getting search data')],
        },
      },
    ]
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(settingsState, mockSettings)
        }}
      >
        <MemoryRouter>
          <MockedProvider mocks={mocks}>
            <SnapshotsTab />
          </MockedProvider>
        </MemoryRouter>
      </StateProvider>
    )
    // Wait for managed cluster view requests to finish
    await wait()
    // Test that the component has rendered errors correctly
    await waitFor(() => expect(screen.queryByText('An unexpected error occurred.')).toBeTruthy())
    await waitFor(() => expect(screen.queryByText('Error getting search data')).toBeTruthy())
  })

  it('should render tab with correct snapshot data from search', async () => {
    const getCanCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID, 'local-cluster', mcvScope, mcvStatus)
    const mocks = [
      {
        request: {
          query: SearchResultItemsDocument,
          variables: {
            input: [
              {
                keywords: [],
                filters: [
                  {
                    property: 'kind',
                    values: ['VirtualMachineSnapshot'],
                  },
                  { property: 'sourceName', values: ['centos-stream9'] },
                ],
                limit: 1000,
              },
            ],
          },
        },
        result: {
          data: {
            searchResult: [
              {
                items: [
                  {
                    _hubClusterResource: 'true',
                    _uid: 'local-cluster/5e719fee-24a1-44c7-b5bf-03f024d1dff3',
                    apigroup: 'snapshot.kubevirt.io',
                    apiversion: 'v1beta1',
                    cluster: 'local-cluster',
                    created: '2025-03-27T13:54:50Z',
                    indications: 'noguestagent; online',
                    kind: 'VirtualMachineSnapshot',
                    kind_plural: 'virtualmachinesnapshots',
                    name: 'centos-stream9-snapshot-20250327135448211',
                    namespace: 'openshift-cnv',
                    ready: 'True',
                    sourceName: 'centos-stream9',
                    _conditionReadyReason: 'Operation complete',
                  },
                  {
                    _hubClusterResource: 'true',
                    _uid: 'local-cluster/ebd2b806-ed5c-4651-8375-1ee3c1bd2829',
                    apigroup: 'snapshot.kubevirt.io',
                    apiversion: 'v1beta1',
                    cluster: 'local-cluster',
                    created: '2025-03-25T21:11:09Z',
                    kind: 'VirtualMachineSnapshot',
                    kind_plural: 'virtualmachinesnapshots',
                    name: 'centos-stream9-snapshot-20250325211107690',
                    namespace: 'openshift-cnv',
                    ready: 'True',
                    sourceName: 'centos-stream9',
                    _conditionReadyReason: 'Operation complete',
                  },
                ],
                __typename: 'SearchResult',
              },
            ],
          },
        },
      },
    ]
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(settingsState, mockSettings)
        }}
      >
        <MemoryRouter>
          <MockedProvider mocks={mocks}>
            <SnapshotsTab />
          </MockedProvider>
        </MemoryRouter>
      </StateProvider>
    )
    // Wait for managed cluster view requests to finish
    await wait()
    // Test that the component has rendered correctly with data
    await waitFor(() => expect(screen.queryByText('centos-stream9-snapshot-20250327135448211')).toBeTruthy())
    await waitFor(() => expect(screen.queryByText('centos-stream9-snapshot-20250325211107690')).toBeTruthy())
    await waitForNocks([getCanCreateMCVNock, ...mcvNocks])
  })

  it('should render tab with correct snapshot data using fine-grained RBAC', async () => {
    const mocks = [
      {
        request: {
          query: SearchResultItemsDocument,
          variables: {
            input: [
              {
                keywords: [],
                filters: [
                  {
                    property: 'kind',
                    values: ['VirtualMachineSnapshot'],
                  },
                  { property: 'sourceName', values: ['centos-stream9'] },
                ],
                limit: 1000,
              },
            ],
          },
        },
        result: {
          data: {
            searchResult: [
              {
                items: [
                  {
                    _hubClusterResource: 'true',
                    _uid: 'local-cluster/5e719fee-24a1-44c7-b5bf-03f024d1dff3',
                    apigroup: 'snapshot.kubevirt.io',
                    apiversion: 'v1beta1',
                    cluster: 'local-cluster',
                    created: '2025-03-27T13:54:50Z',
                    indications: 'noguestagent; online',
                    kind: 'VirtualMachineSnapshot',
                    kind_plural: 'virtualmachinesnapshots',
                    name: 'centos-stream9-snapshot-20250327135448211',
                    namespace: 'openshift-cnv',
                    ready: 'True',
                    sourceName: 'centos-stream9',
                    _conditionReadyReason: 'Operation complete',
                  },
                  {
                    _hubClusterResource: 'true',
                    _uid: 'local-cluster/ebd2b806-ed5c-4651-8375-1ee3c1bd2829',
                    apigroup: 'snapshot.kubevirt.io',
                    apiversion: 'v1beta1',
                    cluster: 'local-cluster',
                    created: '2025-03-25T21:11:09Z',
                    kind: 'VirtualMachineSnapshot',
                    kind_plural: 'virtualmachinesnapshots',
                    name: 'centos-stream9-snapshot-20250325211107690',
                    namespace: 'openshift-cnv',
                    ready: 'True',
                    sourceName: 'centos-stream9',
                    _conditionReadyReason: 'Operation complete',
                  },
                ],
                __typename: 'SearchResult',
              },
            ],
          },
        },
      },
    ]
    const getVMNock = nockRequest('/virtualmachines/get/local-cluster/centos-stream9/openshift-cnv', {
      apiVersion: 'kubevirt.io/v1',
      kind: 'VirtualMachine',
      metadata: {
        name: 'centos-stream9',
        namespace: 'openshift-cnv',
      },
    })
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(settingsState, mockSettings)
          store.set(isFineGrainedRbacEnabledState, true)
        }}
      >
        <MemoryRouter>
          <MockedProvider mocks={mocks}>
            <SnapshotsTab />
          </MockedProvider>
        </MemoryRouter>
      </StateProvider>
    )
    // Wait for vm requests to finish
    await wait()
    // Test that the component has rendered correctly with data
    await waitFor(() => expect(screen.queryByText('centos-stream9-snapshot-20250327135448211')).toBeTruthy())
    await waitFor(() => expect(screen.queryByText('centos-stream9-snapshot-20250325211107690')).toBeTruthy())
    await waitForNocks([getVMNock])
  })
})
