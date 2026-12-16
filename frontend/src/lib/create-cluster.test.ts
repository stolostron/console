/* Copyright Contributors to the Open Cluster Management project */

import {
  ClusterDeploymentApiVersion,
  ClusterDeploymentKind,
  clusterPoolNamespaceLabels,
  createProject,
  ManagedClusterApiVersion,
  ManagedClusterKind,
} from '../resources'
import { createResource, getResource } from '../resources/utils'
import { createCluster, standaloneNamespaceLabels } from './create-cluster'
import { deleteResources } from './delete-resources'

jest.mock('../resources/project', () => {
  const actual = jest.requireActual('../resources/project')
  return {
    ...actual,
    createProject: jest.fn((name: string) => ({ promise: Promise.resolve({ metadata: { name } }) })),
  }
})

jest.mock('../resources/utils/resource-request', () => {
  const actual = jest.requireActual('../resources/utils/resource-request')
  return {
    ...actual,
    createResource: jest.fn(() => ({ promise: Promise.resolve({}) })),
    getResource: jest.fn(() => ({ promise: Promise.reject(new Error('not found')) })),
  }
})

jest.mock('./delete-resources', () => ({
  deleteResources: jest.fn(() => ({ promise: Promise.resolve([]) })),
}))

const createProjectMock = createProject as jest.Mock
const createResourceMock = createResource as jest.Mock
const getResourceMock = getResource as jest.Mock
const deleteResourcesMock = deleteResources as jest.Mock

const resolvedResource = () => ({ promise: Promise.resolve({}) })
const rejectedResource = (message: string) => ({ promise: Promise.reject(new Error(message)) })
const resolvedProject = (name: string) => ({ promise: Promise.resolve({ metadata: { name } }) })
const rejectedProject = (message: string, code: number) => ({
  promise: Promise.reject(Object.assign(new Error(message), { code })),
})

describe('createCluster namespaces', () => {
  beforeEach(() => {
    createProjectMock.mockClear()
    createProjectMock.mockImplementation(resolvedProject)
    createResourceMock.mockClear()
    createResourceMock.mockImplementation(resolvedResource)
    getResourceMock.mockClear()
    getResourceMock.mockImplementation(() => ({ promise: Promise.reject(new Error('not found')) }))
    deleteResourcesMock.mockClear()
  })

  it('creates the CAPI namespace and the managed cluster namespace when they differ', async () => {
    const result = await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo-ns' } },
      { kind: 'Secret', metadata: { name: 'pull-secret', namespace: 'demo-ns' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
      {
        kind: 'KlusterletAddonConfig',
        metadata: { name: 'demo', namespace: 'demo' },
        spec: { clusterNamespace: 'demo' },
      },
    ])

    expect(result.status).toBe('DONE')
    expect(createProjectMock).toHaveBeenCalledTimes(2)
    expect(createProjectMock).toHaveBeenCalledWith('demo', undefined)
    expect(createProjectMock).toHaveBeenCalledWith('demo-ns', undefined)
    const kinds = createResourceMock.mock.calls.map((call) => call[0].kind)
    expect(kinds).toEqual(expect.arrayContaining(['Secret', 'ManagedCluster', 'KlusterletAddonConfig']))
    expect(kinds).not.toContain('Namespace')
  })

  it('marks a namespace created for a standalone cluster', async () => {
    await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo' } },
      { kind: 'KubevirtCluster', metadata: { name: 'demo', namespace: 'demo' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(createProjectMock).toHaveBeenCalledWith('demo', standaloneNamespaceLabels('demo'))
  })

  it('creates one project when the namespace matches the cluster name', async () => {
    await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(createProjectMock).toHaveBeenCalledTimes(1)
    expect(createProjectMock).toHaveBeenCalledWith('demo', undefined)
  })

  it('creates only the managed cluster namespace when the YAML has no Namespace resource', async () => {
    await createCluster([
      { kind: 'ClusterDeployment', metadata: { name: 'demo', namespace: 'demo' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(createProjectMock).toHaveBeenCalledTimes(1)
    expect(createProjectMock).toHaveBeenCalledWith('demo', undefined)
    const kinds = createResourceMock.mock.calls.map((call) => call[0].kind)
    expect(kinds).toEqual(expect.arrayContaining(['ManagedCluster', 'ClusterDeployment']))
  })

  it('applies cluster pool labels only to the managed cluster namespace', async () => {
    await createCluster([
      { kind: 'Namespace', metadata: { name: 'capi-ns' } },
      { kind: 'ClusterPool', metadata: { name: 'pool', namespace: 'pool-ns' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(createProjectMock).toHaveBeenCalledWith('demo', clusterPoolNamespaceLabels)
    expect(createProjectMock).toHaveBeenCalledWith('capi-ns', undefined)
    expect(createProjectMock).not.toHaveBeenCalledWith('pool-ns', expect.anything())
  })

  it('returns ERROR and skips resources when namespace creation fails', async () => {
    createProjectMock.mockImplementation(() => rejectedProject('forbidden', 403))

    const result = await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo-ns' } },
      { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'pull-secret', namespace: 'demo-ns' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(result.status).toBe('ERROR')
    expect(result.messages?.[0]).toEqual({ message: 'forbidden' })
    expect(createResourceMock).not.toHaveBeenCalled()
  })

  it('continues when the namespace already exists', async () => {
    createProjectMock.mockImplementation((name: string) => rejectedProject(`exists ${name}`, 409))

    const result = await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(result.status).toBe('DONE')
    expect(createResourceMock).toHaveBeenCalled()
    expect(getResourceMock).not.toHaveBeenCalled()
  })

  it('continues when a non-409 ProjectRequest failure still leaves a usable namespace', async () => {
    createProjectMock.mockImplementation(() => rejectedProject('forbidden', 403))
    getResourceMock.mockImplementation((resource: { metadata?: { name?: string } }) => ({
      promise: Promise.resolve({ metadata: { name: resource.metadata?.name }, status: { phase: 'Active' } }),
    }))

    const result = await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(result.status).toBe('DONE')
    expect(getResourceMock).toHaveBeenCalled()
    expect(createResourceMock).toHaveBeenCalled()
  })

  it('stops when a rejected ProjectRequest namespace is terminating', async () => {
    createProjectMock.mockImplementation(() => rejectedProject('forbidden', 403))
    getResourceMock.mockImplementation((resource: { metadata?: { name?: string } }) => ({
      promise: Promise.resolve({
        metadata: { name: resource.metadata?.name, deletionTimestamp: '2020-01-01T00:00:00Z' },
        status: { phase: 'Terminating' },
      }),
    }))

    const result = await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo' } },
      { kind: 'ManagedCluster', metadata: { name: 'demo' } },
    ])

    expect(result.status).toBe('ERROR')
    expect(result.messages).toEqual([{ message: 'forbidden' }])
    expect(createResourceMock).not.toHaveBeenCalled()
  })

  it('rolls back only standalone resources this attempt created', async () => {
    createResourceMock.mockImplementation((resource: { kind?: string }) => {
      if (resource.kind === 'KubevirtCluster' || resource.kind === 'ManagedCluster') {
        return rejectedResource(`${resource.kind} failed`)
      }
      return { promise: Promise.resolve({ metadata: { uid: `${resource.kind}-uid` } }) }
    })

    const result = await createCluster([
      { kind: 'Namespace', metadata: { name: 'demo-ns' } },
      { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'pull-secret', namespace: 'demo-ns' } },
      {
        apiVersion: 'cluster.x-k8s.io/v1beta2',
        kind: 'Cluster',
        metadata: { name: 'demo', namespace: 'demo-ns' },
      },
      {
        apiVersion: 'infrastructure.cluster.x-k8s.io/v1alpha1',
        kind: 'KubevirtCluster',
        metadata: { name: 'demo', namespace: 'demo-ns' },
      },
      {
        apiVersion: 'controlplane.cluster.x-k8s.io/v1alpha3',
        kind: 'OpenshiftAssistedControlPlane',
        metadata: { name: 'demo', namespace: 'demo-ns' },
      },
      {
        apiVersion: ManagedClusterApiVersion,
        kind: ManagedClusterKind,
        metadata: { name: 'demo' },
      },
    ])

    expect(result.status).toBe('ERROR')
    expect(deleteResourcesMock).toHaveBeenCalledWith([
      { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'pull-secret', namespace: 'demo-ns', uid: 'Secret-uid' } },
      {
        apiVersion: 'cluster.x-k8s.io/v1beta2',
        kind: 'Cluster',
        metadata: { name: 'demo', namespace: 'demo-ns', uid: 'Cluster-uid' },
      },
      {
        apiVersion: 'controlplane.cluster.x-k8s.io/v1alpha3',
        kind: 'OpenshiftAssistedControlPlane',
        metadata: { name: 'demo', namespace: 'demo-ns', uid: 'OpenshiftAssistedControlPlane-uid' },
      },
    ])
  })

  it('deletes a standalone managed cluster that this attempt created', async () => {
    createResourceMock.mockImplementation((resource: { kind?: string }) => {
      if (resource.kind === 'Secret') {
        return rejectedResource('secret already exists')
      }
      return { promise: Promise.resolve({ metadata: { uid: `${resource.kind}-uid` } }) }
    })

    await createCluster([
      { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'pull-secret', namespace: 'demo-ns' } },
      {
        apiVersion: 'infrastructure.cluster.x-k8s.io/v1alpha1',
        kind: 'KubevirtCluster',
        metadata: { name: 'demo', namespace: 'demo-ns' },
      },
      {
        apiVersion: ManagedClusterApiVersion,
        kind: ManagedClusterKind,
        metadata: { name: 'demo' },
      },
    ])

    expect(deleteResourcesMock).toHaveBeenCalledWith([
      {
        apiVersion: 'infrastructure.cluster.x-k8s.io/v1alpha1',
        kind: 'KubevirtCluster',
        metadata: { name: 'demo', namespace: 'demo-ns', uid: 'KubevirtCluster-uid' },
      },
      {
        apiVersion: ManagedClusterApiVersion,
        kind: ManagedClusterKind,
        metadata: { name: 'demo', uid: 'ManagedCluster-uid' },
      },
    ])
  })

  it('keeps managed cluster cleanup for non-standalone create failures', async () => {
    createResourceMock.mockImplementation((resource: { kind?: string }) => {
      if (resource.kind === 'Secret') {
        return rejectedResource('secret failed')
      }
      return resolvedResource()
    })

    const result = await createCluster([
      { apiVersion: 'v1', kind: 'Secret', metadata: { name: 'pull', namespace: 'demo' } },
      { apiVersion: ManagedClusterApiVersion, kind: ManagedClusterKind, metadata: { name: 'demo' } },
      {
        apiVersion: ClusterDeploymentApiVersion,
        kind: ClusterDeploymentKind,
        metadata: { name: 'demo', namespace: 'demo' },
      },
    ])

    expect(result.status).toBe('ERROR')
    expect(deleteResourcesMock).toHaveBeenCalledWith([
      {
        apiVersion: ManagedClusterApiVersion,
        kind: ManagedClusterKind,
        metadata: { name: 'demo' },
      },
      {
        apiVersion: ClusterDeploymentApiVersion,
        kind: ClusterDeploymentKind,
        metadata: { name: 'demo', namespace: 'demo' },
      },
    ])
  })
})
