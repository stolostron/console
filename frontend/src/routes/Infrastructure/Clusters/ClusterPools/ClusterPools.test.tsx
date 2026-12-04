/* Copyright Contributors to the Open Cluster Management project */

import {
  ClusterClaim,
  ClusterClaimApiVersion,
  ClusterClaimKind,
  ClusterImageSet,
  ClusterImageSetApiVersion,
  ClusterImageSetKind,
  ClusterPool,
  ClusterPoolApiVersion,
  ClusterPoolKind,
  Namespace,
  NamespaceApiVersion,
  NamespaceKind,
  SelfSubjectAccessReview,
} from '../../../../resources'
import { Cluster, ClusterStatus } from '../../../../resources/utils'

import { render, screen, waitFor, within } from '@testing-library/react'
import nock from 'nock'
import { Scope } from 'nock/types'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { clusterClaimsState, clusterImageSetsState, clusterPoolsState, namespacesState } from '../../../../atoms'
import {
  nockAnyNamespaceRBAC,
  nockCreate,
  nockDelete,
  nockGet,
  nockIgnoreApiPaths,
  nockIgnoreRBAC,
  nockPatch,
} from '../../../../lib/nock-util'
import {
  clickBulkAction,
  clickByLabel,
  clickByText,
  clickRowKebabAction,
  getCSVDownloadLink,
  getCSVExportSpies,
  selectTableRow,
  typeByTestId,
  typeByText,
  waitForNocks,
  waitForText,
  waitTimeout,
} from '../../../../lib/test-util'
import ClusterPoolsPage, { ClusterPoolName, ClusterPoolsTable, getClusterPoolLocation } from './ClusterPools'
import { Provider } from '../../../../ui-components'

const mockNamespace: Namespace = {
  apiVersion: NamespaceApiVersion,
  kind: NamespaceKind,
  metadata: { name: 'test-namespace-1' },
}

const createClusterPoolAccess = {
  verb: 'create',
  resource: 'clusterpools',
  group: 'hive.openshift.io',
}

function nockNonAdminAccess() {
  return nock(process.env.JEST_DEFAULT_HOST as string)
    .persist()
    .post('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', (body: SelfSubjectAccessReview) => {
      const resourceAttributes = body.spec?.resourceAttributes
      return resourceAttributes?.verb === '*' && resourceAttributes?.resource === '*'
    })
    .optionally()
    .reply(201, (_uri, requestBody: SelfSubjectAccessReview) => ({
      apiVersion: 'authorization.k8s.io/v1',
      kind: 'SelfSubjectAccessReview',
      metadata: {},
      spec: requestBody.spec,
      status: { allowed: false },
    }))
}

function nockCreateClusterPoolAccess(allowed: boolean) {
  nockNonAdminAccess()
  const createNock = nockAnyNamespaceRBAC(
    {
      verb: createClusterPoolAccess.verb,
      resource: createClusterPoolAccess.resource,
      group: createClusterPoolAccess.group,
    },
    [mockNamespace.metadata.name!],
    allowed
  )
  nockIgnoreRBAC()
  return [createNock]
}

const mockClusterImageSet: ClusterImageSet = {
  apiVersion: ClusterImageSetApiVersion,
  kind: ClusterImageSetKind,
  metadata: {
    name: 'test-cluster-image-set',
    labels: {
      visible: 'true',
    },
  },
  spec: {
    releaseImage: 'release-image',
  },
}

const mockClusterPool: ClusterPool = {
  apiVersion: ClusterPoolApiVersion,
  kind: ClusterPoolKind,
  metadata: {
    name: 'test-pool',
    namespace: 'test-pool-namespace',
    uid: 'abc',
    finalizers: ['hive.openshift.io/clusters'],
  },
  spec: {
    baseDomain: 'dev.test-pool.com',
    imageSetRef: {
      name: 'img4.7.4-x86-64',
    },
    installConfigSecretTemplateRef: {
      name: 'test-pool-install-config',
    },
    platform: {
      aws: {
        credentialsSecretRef: {
          name: 'test-pool-aws-creds',
        },
        region: 'us-east-1',
      },
    },
    pullSecretRef: {
      name: 'test-pool-pull-secret',
    },
    size: 2,
    runningCount: 2,
  },
  status: {
    conditions: [
      {
        message: 'There is capacity to add more clusters to the pool.',
        reason: 'Available',
        status: 'True',
        type: 'CapacityAvailable',
      },
      {
        message: 'Dependencies verified',
        reason: 'Verified',
        status: 'False',
        type: 'MissingDependencies',
      },
    ],
    ready: 1,
    standby: 1,
    size: 2,
  },
}

const mockClusterPoolStandbyOnly: ClusterPool = {
  apiVersion: ClusterPoolApiVersion,
  kind: ClusterPoolKind,
  metadata: {
    name: 'test-pool-standby',
    namespace: 'test-pool-namespace',
    uid: 'xyz',
    finalizers: ['hive.openshift.io/clusters'],
  },
  spec: {
    baseDomain: 'dev.test-pool.com',
    imageSetRef: {
      name: 'img4.7.4-x86-64',
    },
    installConfigSecretTemplateRef: {
      name: 'test-pool-install-config',
    },
    platform: {
      aws: {
        credentialsSecretRef: {
          name: 'test-pool-aws-creds',
        },
        region: 'us-east-1',
      },
    },
    pullSecretRef: {
      name: 'test-pool-pull-secret',
    },
    size: 2,
  },
  status: {
    conditions: [
      {
        message: 'There is capacity to add more clusters to the pool.',
        reason: 'Available',
        status: 'True',
        type: 'CapacityAvailable',
      },
      {
        message: 'Dependencies verified',
        reason: 'Verified',
        status: 'False',
        type: 'MissingDependencies',
      },
    ],
    standby: 2,
    size: 2,
  },
}

const mockClusterPoolPending: ClusterPool = {
  apiVersion: ClusterPoolApiVersion,
  kind: ClusterPoolKind,
  metadata: {
    name: 'test-pool-pending',
    namespace: 'test-pool-namespace',
    uid: 'xyz',
    finalizers: ['hive.openshift.io/clusters'],
  },
  spec: {
    baseDomain: 'dev.test-pool.com',
    imageSetRef: {
      name: 'img4.7.4-x86-64',
    },
    installConfigSecretTemplateRef: {
      name: 'test-pool-install-config',
    },
    platform: {
      aws: {
        credentialsSecretRef: {
          name: 'test-pool-aws-creds',
        },
        region: 'us-east-1',
      },
    },
    pullSecretRef: {
      name: 'test-pool-pull-secret',
    },
    size: 1,
  },
  status: {
    conditions: [
      {
        message: 'There is capacity to add more clusters to the pool.',
        reason: 'Available',
        status: 'True',
        type: 'CapacityAvailable',
      },
      {
        message: 'Dependencies verified',
        reason: 'Verified',
        status: 'False',
        type: 'MissingDependencies',
      },
    ],
    standby: 1,
    size: 1,
  },
}

const clusterName = 'test-cluster'

const mockCluster: Cluster = {
  name: clusterName,
  displayName: clusterName,
  namespace: clusterName,
  uid: clusterName,
  status: ClusterStatus.ready,
  distribution: {
    k8sVersion: '1.19',
    ocp: undefined,
    displayVersion: '1.19',
    isManagedOpenShift: false,
  },
  labels: undefined,
  kubeApiServer: '',
  consoleURL: '',
  hive: {
    isHibernatable: true,
    clusterPool: mockClusterPool.metadata.name,
    clusterClaimName: 'test',
    secrets: {
      installConfig: '',
    },
  },
  isHive: true,
  isManaged: true,
  isCurator: false,
  hasAutomationTemplate: false,
  isHostedCluster: false,
  isSNOCluster: false,
  isRegionalHubCluster: false,
  owner: {},
  kubeconfig: '',
  kubeadmin: '',
  isHypershift: false,
  provider: Provider.aws,
  nodes: {
    ready: 0,
    unhealthy: 0,
    unknown: 0,
    nodeList: [
      {
        name: 'ip-10-0-134-240.ec2.internal',
        labels: {
          'beta.kubernetes.io/instance-type': 'm5.xlarge',
          'failure-domain.beta.kubernetes.io/region': 'us-west-1',
          'failure-domain.beta.kubernetes.io/zone': 'us-east-1c',
          'node-role.kubernetes.io/worker': '',
          'node.kubernetes.io/instance-type': 'm5.xlarge',
        },
        conditions: [
          {
            status: 'True',
            type: 'Ready',
          },
        ],
      },
      {
        name: 'ip-10-0-134-241.ec2.internal',
        labels: {
          'beta.kubernetes.io/instance-type': 'm5.xlarge',
          'failure-domain.beta.kubernetes.io/region': 'us-west-1',
          'failure-domain.beta.kubernetes.io/zone': 'us-east-1c',
          'node-role.kubernetes.io/worker': '',
          'node.kubernetes.io/instance-type': 'm5.xlarge',
        },
        conditions: [
          {
            status: 'True',
            type: 'Ready',
          },
        ],
      },
      {
        name: 'ip-10-0-134-242.ec2.internal',
        labels: {
          'beta.kubernetes.io/instance-type': 'm5.xlarge',
          'failure-domain.beta.kubernetes.io/region': 'us-west-1',
          'failure-domain.beta.kubernetes.io/zone': 'us-east-1c',
          'node-role.kubernetes.io/worker': '',
          'node.kubernetes.io/instance-type': 'm5.xlarge',
        },
        conditions: [
          {
            status: 'True',
            type: 'Ready',
          },
        ],
      },
      {
        name: 'ip-10-0-130-30.ec2.internal',
        labels: {
          'beta.kubernetes.io/instance-type': 'm5.xlarge',
          'failure-domain.beta.kubernetes.io/region': 'us-east-1',
          'failure-domain.beta.kubernetes.io/zone': 'us-east-1a',
          'node-role.kubernetes.io/master': '',
          'node.kubernetes.io/instance-type': 'm5.xlarge',
        },
        capacity: {
          cpu: '4',
          memory: '15944104Ki',
        },
        conditions: [
          {
            status: 'Unknown',
            type: 'Ready',
          },
        ],
      },
      {
        name: 'ip-10-0-151-254.ec2.internal',
        labels: {
          'beta.kubernetes.io/instance-type': 'm5.xlarge',
          'failure-domain.beta.kubernetes.io/region': 'us-south-1',
          'failure-domain.beta.kubernetes.io/zone': 'us-east-1b',
          'node-role.kubernetes.io/master': '',
          'node.kubernetes.io/instance-type': 'm5.xlarge',
        },
        capacity: {
          cpu: '4',
          memory: '8194000Pi',
        },
        conditions: [
          {
            status: 'False',
            type: 'Ready',
          },
        ],
      },
    ],
  },
}

const mockClusterClaim: ClusterClaim = {
  apiVersion: ClusterClaimApiVersion,
  kind: ClusterClaimKind,
  metadata: {
    name: 'mycluster-claim',
    namespace: mockClusterPool.metadata.namespace!,
  },
  spec: {
    clusterPoolName: mockClusterPool.metadata.name!,
  },
}

const mockClusterClaimInProgress: ClusterClaim = {
  apiVersion: ClusterClaimApiVersion,
  kind: ClusterClaimKind,
  metadata: {
    name: mockClusterClaim.metadata.name!,
    namespace: mockClusterPool.metadata.namespace!,
  },
  spec: {
    clusterPoolName: mockClusterPool.metadata.name!,
  },
}

const mockClusterClaimFulfilled: ClusterClaim = {
  apiVersion: ClusterClaimApiVersion,
  kind: ClusterClaimKind,
  metadata: {
    name: mockClusterClaim.metadata.name!,
    namespace: mockClusterPool.metadata.namespace!,
  },
  spec: {
    clusterPoolName: mockClusterPool.metadata.name!,
    namespace: `${mockClusterPool.metadata.name!}-XXXXX`,
  },
}

const mockClusterClaimStandbyOnly: ClusterClaim = {
  apiVersion: ClusterClaimApiVersion,
  kind: ClusterClaimKind,
  metadata: {
    name: 'mycluster-standby-claim',
    namespace: mockClusterPoolStandbyOnly.metadata.namespace!,
  },
  spec: {
    clusterPoolName: mockClusterPoolStandbyOnly.metadata.name!,
  },
}

const mockClusterClaimPending: ClusterClaim = {
  apiVersion: ClusterClaimApiVersion,
  kind: ClusterClaimKind,
  metadata: {
    name: 'mycluster-pending-claim',
    namespace: mockClusterPoolPending.metadata.namespace!,
  },
  spec: {
    clusterPoolName: mockClusterPoolPending.metadata.name!,
  },
}

describe('ClusterPools page', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterPoolsState, [mockClusterPool, mockClusterPoolPending, mockClusterPoolStandbyOnly])
          store.set(clusterImageSetsState, [mockClusterImageSet])
          store.set(clusterClaimsState, [mockClusterClaim, mockClusterClaimPending, mockClusterClaimStandbyOnly])
        }}
      >
        <MemoryRouter>
          <ClusterPoolsPage />
        </MemoryRouter>
      </StateProvider>
    )
  })
  test('shows correct available clusters count', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await waitForText(mockClusterPoolStandbyOnly.metadata.name!)
    await waitForText('1 out of 2')
    await waitForText('0 out of 2')
    await waitForText('0 out of 1')
  })
  test('should be able to destroy a cluster pool using a row action', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await clickRowKebabAction(1, 'Destroy cluster pool', 'Cluster pools table')
    await typeByText(`Confirm by typing "${mockClusterPool.metadata.name!}" below:`, mockClusterPool.metadata.name!)
    const deleteNocks: Scope[] = [nockDelete(mockClusterPool)]
    await clickByText('Destroy')
    await waitForNocks(deleteNocks)
  })
  test('should be able to destroy cluster pools using bulk actions', async () => {
    await selectTableRow(1)
    await clickBulkAction('Destroy cluster pools')
    await typeByText('Confirm by typing "confirm" below:', 'confirm')
    const deleteNocks: Scope[] = [nockDelete(mockClusterPool)]
    await clickByText('Destroy')
    await waitForNocks(deleteNocks)
  })

  test('should be able to scale a cluster pool size', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await clickRowKebabAction(1, 'Scale cluster pool', 'Cluster pools table')
    await waitForText('Scale cluster pool')
    await clickByLabel('Plus', 0)
    const patchNocks: Scope[] = [
      nockPatch(mockClusterPool, [
        { op: 'replace', path: '/spec/size', value: 3 },
        { op: 'replace', path: '/spec/runningCount', value: 2 },
      ]),
    ]
    await clickByText('Scale')
    await waitForNocks(patchNocks)
  })

  test('should be able to scale a cluster pool running count', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await clickRowKebabAction(1, 'Scale cluster pool', 'Cluster pools table')
    await waitForText('Scale cluster pool')
    await clickByLabel('Minus', 1)
    const patchNocks: Scope[] = [
      nockPatch(mockClusterPool, [
        { op: 'replace', path: '/spec/size', value: 2 },
        { op: 'replace', path: '/spec/runningCount', value: 1 },
      ]),
    ]
    await clickByText('Scale')
    await waitForNocks(patchNocks)
  })

  test('should be able to change the release image for a cluster pool', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await clickRowKebabAction(1, 'Update release image', 'Cluster pools table')
    await waitForText('Update release images')
    await clickByText('Select release image')
    await clickByText(mockClusterImageSet.spec!.releaseImage)
    const patchNocks: Scope[] = [
      nockPatch(mockClusterPool, [
        {
          op: 'replace',
          path: '/spec/imageSetRef/name',
          value: mockClusterImageSet.metadata.name,
        },
      ]),
    ]
    await clickByText('Update')
    await waitForNocks(patchNocks)
  })

  test('should be able to claim a cluster', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await clickByText('Claim cluster', 0)
    await waitForText('Cluster claim name')
    await typeByTestId('clusterClaimName', mockClusterClaim.metadata.name!)
    const createNocks: Scope[] = [
      nockCreate(mockClusterClaim),
      nockGet(mockClusterClaimInProgress, mockClusterClaimInProgress, 200, false),
      nockGet(mockClusterClaimFulfilled),
    ]
    await clickByText('Claim')
    await waitForNocks(createNocks)
    await waitForText('View cluster')
    await clickByText('Close')
  })

  test('should be able to claim a cluster with only standby clusters', async () => {
    await waitForText(mockClusterPoolStandbyOnly.metadata.name!)
    await clickByText('Claim cluster', 2)
    await waitForText('Cluster claim name')
    await typeByTestId('clusterClaimName', mockClusterClaimStandbyOnly.metadata.name!)
    const createNocks: Scope[] = [nockCreate(mockClusterClaimStandbyOnly)]
    await clickByText('Claim')
    await waitForNocks(createNocks)
    await waitForText('Cluster claim name')
    await waitForText(mockClusterClaimStandbyOnly.metadata.name!, true)
    await clickByText('Close')
  })

  test('should be able to claim a cluster, view pending claim, and delete pending claim', async () => {
    await waitForText(mockClusterPoolPending.metadata.name!)
    await clickByText('Claim cluster', 1)
    await waitForText('Cluster claim name')
    await typeByTestId('clusterClaimName', mockClusterClaimPending.metadata.name!)
    const createNocks: Scope[] = [nockCreate(mockClusterClaimPending)]
    await clickByText('Claim')
    await waitForNocks(createNocks)
    await waitForText('Cluster claim name')
    await waitForText(mockClusterPoolPending.metadata.name!, true)
    await clickByText('Close')
    await clickByText('Delete claim', 1)
    await waitForText('You are about to delete a cluster claim.')
    await typeByTestId('confirm', mockClusterClaimPending.metadata.name!)
    const deleteNocks: Scope[] = [nockDelete(mockClusterClaimPending)]
    await clickByText('Delete')
    await waitForNocks(deleteNocks)
  })
})

describe('ClusterPoolsTable name cell', () => {
  test('renders provider icon and location column in the table', () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
    render(
      <StateProvider>
        <MemoryRouter>
          <ClusterPoolsTable clusterPools={[mockClusterPool]} clusters={[mockCluster]} emptyState={''} />
        </MemoryRouter>
      </StateProvider>
    )
    const row = screen.getByText('test-pool').closest('tr') as HTMLElement
    expect(within(row).getAllByRole('img', { name: 'Amazon Web Services' }).length).toBeGreaterThan(0)
    expect(within(row).getByText('us-east-1')).toBeInTheDocument()
  })
})

describe('Export from clusterpool table', () => {
  test('export button should produce a file for download', async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
    render(
      <StateProvider>
        <MemoryRouter>
          <ClusterPoolsTable clusterPools={[mockClusterPool]} clusters={[mockCluster]} emptyState={''} />
        </MemoryRouter>
      </StateProvider>
    )
    window.URL.createObjectURL = jest.fn()
    window.URL.revokeObjectURL = jest.fn()

    const { blobConstructorSpy, createElementSpy } = getCSVExportSpies()

    await clickByLabel('export-search-result')
    await clickByText('Export all to CSV')

    expect(blobConstructorSpy).toHaveBeenCalledWith(
      [
        'Name,Namespace,Cluster status,Available clusters,Infrastructure,Location,Distribution version\n' +
          '"test-pool","test-pool-namespace",-,"1 out of 2","Amazon Web Services","us-east-1","-"',
      ],
      { type: 'text/csv' }
    )
    expect(getCSVDownloadLink(createElementSpy)?.value.download).toMatch(/^clusterpool-[\d]+\.csv$/)
  })
})

describe('Destroy ClusterPool with claimed clusters', () => {
  beforeEach(async () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
    render(
      <StateProvider>
        <MemoryRouter>
          <ClusterPoolsTable clusterPools={[mockClusterPool]} clusters={[mockCluster]} emptyState={''} />
        </MemoryRouter>
      </StateProvider>
    )
  })

  test('should not be able to destroy a cluster pool using a row action due to related claim size', async () => {
    await waitForText(mockClusterPool.metadata.name!)
    await clickRowKebabAction(1, 'Destroy cluster pool', 'Cluster pools table')
    await typeByText(`Confirm by typing "${mockClusterPool.metadata.name!}" below:`, mockClusterPool.metadata.name!)
    expect(
      screen.getByRole('button', {
        name: /destroy/i,
      })
    ).toBeDisabled()
  })

  test('should not be able to destroy cluster pools using bulk actions due to related claim size', async () => {
    await selectTableRow(1)
    await clickBulkAction('Destroy cluster pools')
    await typeByText('Confirm by typing "confirm" below:', 'confirm')
    expect(
      screen.getByRole('button', {
        name: /destroy/i,
      })
    ).toBeDisabled()
  })
})

describe('ClusterPools page RBAC', () => {
  beforeEach(() => {
    nockIgnoreApiPaths()
  })

  function renderClusterPoolsPage(clusterPools: ClusterPool[]) {
    return render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterPoolsState, clusterPools)
          store.set(clusterImageSetsState, clusterPools.length ? [mockClusterImageSet] : [])
          store.set(clusterClaimsState, [])
          store.set(namespacesState, [mockNamespace])
        }}
      >
        <MemoryRouter>
          <ClusterPoolsPage />
        </MemoryRouter>
      </StateProvider>
    )
  }

  test('disables Create cluster pool in the table when create is not allowed', async () => {
    const accessNocks = nockCreateClusterPoolAccess(false)
    renderClusterPoolsPage([mockClusterPool])
    await waitForText(mockClusterPool.metadata.name!)
    await waitForNocks(accessNocks)
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Create cluster pool' })).toHaveAttribute('aria-disabled', 'true')
    )
  })

  test('enables Create cluster pool in the table when create is allowed', async () => {
    const accessNocks = nockCreateClusterPoolAccess(true)
    renderClusterPoolsPage([mockClusterPool])
    await waitForText(mockClusterPool.metadata.name!)
    await waitForNocks(accessNocks)
    await waitFor(
      () =>
        expect(screen.getByRole('button', { name: 'Create cluster pool' })).not.toHaveAttribute(
          'aria-disabled',
          'true'
        ),
      { timeout: waitTimeout }
    )
  })

  test('disables Create cluster pool in the empty state when create is not allowed', async () => {
    const accessNocks = nockCreateClusterPoolAccess(false)
    renderClusterPoolsPage([])
    await waitForText("You don't have any cluster pools yet")
    await waitForNocks(accessNocks)
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Create cluster pool' })).toHaveAttribute('aria-disabled', 'true')
    )
  })

  test('enables Create cluster pool in the empty state when create is allowed', async () => {
    const accessNocks = nockCreateClusterPoolAccess(true)
    renderClusterPoolsPage([])
    await waitForText("You don't have any cluster pools yet")
    await waitForNocks(accessNocks)
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Create cluster pool' })).not.toHaveAttribute('aria-disabled', 'true')
    )
  })
})

describe('ClusterPool location', () => {
  const vspherePool = {
    ...mockClusterPool,
    spec: { ...mockClusterPool.spec, platform: {} },
  } as ClusterPool

  test('getClusterPoolLocation reads region from spec.platform.aws.region when no label', () => {
    expect(getClusterPoolLocation(mockClusterPool)).toEqual({ region: 'us-east-1' })
  })

  test.each([
    ['gcp', 'us-central1'],
    ['azure', 'eastus'],
  ])('getClusterPoolLocation reads region from spec.platform.%s.region when no label', (platform, region) => {
    const pool = {
      ...mockClusterPool,
      spec: { ...mockClusterPool.spec, platform: { [platform]: { credentialsSecretRef: { name: 's' }, region } } },
    } as ClusterPool
    expect(getClusterPoolLocation(pool)).toEqual({ region })
  })

  test('getClusterPoolLocation prefers the region label over the spec region', () => {
    const labeled = { ...mockClusterPool, metadata: { ...mockClusterPool.metadata, labels: { region: 'eu-west-1' } } }
    expect(getClusterPoolLocation(labeled)).toEqual({ region: 'eu-west-1' })
  })

  test('getClusterPoolLocation combines label zone with the spec region', () => {
    const labeled = { ...mockClusterPool, metadata: { ...mockClusterPool.metadata, labels: { zone: 'us-east-1a' } } }
    expect(getClusterPoolLocation(labeled)).toEqual({ zone: 'us-east-1a', region: 'us-east-1' })
  })

  test('getClusterPoolLocation prefers the topology region label over the spec region', () => {
    const labeled = {
      ...mockClusterPool,
      metadata: { ...mockClusterPool.metadata, labels: { 'topology.kubernetes.io/region': 'eu-west-1' } },
    }
    expect(getClusterPoolLocation(labeled)).toEqual({ region: 'eu-west-1' })
  })

  test('getClusterPoolLocation returns empty location for an unsupported platform', () => {
    expect(getClusterPoolLocation(vspherePool)).toEqual({})
  })

  test('ClusterPoolName renders provider icon and name only for an AWS pool', () => {
    render(<ClusterPoolName clusterPool={mockClusterPool} />)
    expect(screen.getByRole('img', { name: 'Amazon Web Services' })).toBeInTheDocument()
    expect(screen.getByText('test-pool')).toBeInTheDocument()
    expect(screen.queryByText('us-east-1')).not.toBeInTheDocument()
  })

  test('Location column renders region, zone and datacenter from pool labels', () => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
    const labeled = {
      ...mockClusterPool,
      metadata: { ...mockClusterPool.metadata, labels: { region: 'USW1', zone: 'USW1B', datacenter: 'DC-East' } },
    }
    render(
      <StateProvider>
        <MemoryRouter>
          <ClusterPoolsTable clusterPools={[labeled]} clusters={[mockCluster]} emptyState={''} />
        </MemoryRouter>
      </StateProvider>
    )
    expect(screen.getByRole('columnheader', { name: 'Location' })).toBeInTheDocument()
    expect(screen.getByText('USW1 · USW1B')).toBeInTheDocument()
    expect(screen.getByLabelText('Datacenter: DC-East')).toBeInTheDocument()
  })

  test('ClusterPoolName renders only the name for an unsupported platform', () => {
    render(<ClusterPoolName clusterPool={vspherePool} />)
    expect(screen.getByText('test-pool')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
})
