/* Copyright Contributors to the Open Cluster Management project */
import {
  AGENT_BMH_NAME_LABEL_KEY,
  AgentClusterInstallK8sResource,
  AgentK8sResource,
  BareMetalHostK8sResource,
  ClusterDeploymentK8sResource,
  InfraEnvK8sResource,
} from '@openshift-assisted/ui-lib/cim'
import {
  getDefault,
  getTemplateValue,
  getNetworkingPatches,
  getDeleteHostAction,
  setProvisionRequirements,
  onHostsNext,
  onEditProxy,
  onEditNtpSources,
  useProvisioningConfiguration,
  onEditFinish,
  onDiscoveryHostsNext,
} from './utils'
import { getUnbindHostAction } from './unbindHost'
import {
  AgentClusterInstallApiVersion,
  AgentClusterInstallKind,
  ClusterCurator,
  ClusterCuratorApiVersion,
  ClusterCuratorKind,
} from '../../../../../../../resources'
import * as React from 'react'

import * as resourceUtils from '../../../../../../../resources/utils'

describe('assisted-installer utils', () => {
  it('getDefault', () => {
    expect(getDefault([])).toBe('')
    expect(getDefault(['a', undefined, 'b'])).toBe('a')
    expect(getDefault([undefined, undefined, 'c'])).toBe('c')
    expect(getDefault([undefined, undefined, undefined])).toBe('')
  })
})

describe('getTemplateValue utils', () => {
  const templateYaml =
    'apiVersion: app.k8s.io/v1beta1\nkind: Application\nmetadata:\n  name:\n  namespace:\nspec:\n  componentKinds:\n  - group: apps.open-cluster-management.io\n    kind: Subscription\n  descriptor: {}\n  selector:\n    matchExpressions:\n      - key: app\n        operator: In\n        values: \n          - \n---\napiVersion: apps.open-cluster-management.io/v1\nkind: Channel\nmetadata:\n  annotations:\n    apps.open-cluster-management.io/reconcile-rate: medium\n  name: \n  namespace: -ns\nspec:\n  type: Git\n---\napiVersion: apps.open-cluster-management.io/v1\nkind: Subscription\nmetadata:\n  annotations:\n    apps.open-cluster-management.io/git-branch: \n    apps.open-cluster-management.io/git-path: \n    apps.open-cluster-management.io/reconcile-option: merge\n  labels:\n    app: \n  name: -subscription-1\n  namespace: \nspec:\n  channel: -ns/\n  placement:\n    placementRef:\n      kind: Placement\n      name: -placement-1\n---\napiVersion: cluster.open-cluster-management.io/v1beta1\nkind: Placement\nmetadata:\n  labels:\n    app: \n  name: -placement-1\n  namespace: \nspec:\n  predicates:\n    - requiredClusterSelector:\n        labelSelector:\n          matchExpressions:\n  clusterSets:\n'
  it('get index value', () => {
    expect(getTemplateValue(templateYaml, 'namespace', '', 0)).toBe('')
  })
})

describe('networking patch utils', () => {
  it('enables user networking', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: false,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
        apiVIP: '10.10.10.10',
        ingressVIP: '10.10.10.10',
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'userManaged',
      enableProxy: false,
      editProxy: false,
    })
    expect(patches).toHaveLength(4)
  })

  it('creates patches for clusterNetworks array', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: true,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'userManaged',
      enableProxy: false,
      editProxy: false,
      clusterNetworks: [
        { cidr: '10.128.0.0/14', hostPrefix: 23 },
        { cidr: 'fd01::/48', hostPrefix: 64 },
      ],
    })

    // Find the clusterNetwork patch
    const clusterNetworkPatch = patches.find((p: any) => p.path === '/spec/networking/clusterNetwork')
    expect(clusterNetworkPatch).toBeDefined()
    expect(clusterNetworkPatch.value).toEqual([
      { cidr: '10.128.0.0/14', hostPrefix: 23 },
      { cidr: 'fd01::/48', hostPrefix: 64 },
    ])
  })

  it('creates patches for serviceNetworks array', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: true,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'userManaged',
      enableProxy: false,
      editProxy: false,
      serviceNetworks: [{ cidr: '172.30.0.0/16' }, { cidr: 'fd02::/112' }],
    })

    // Find the serviceNetwork patch
    const serviceNetworkPatch = patches.find((p: any) => p.path === '/spec/networking/serviceNetwork')
    expect(serviceNetworkPatch).toBeDefined()
    // serviceNetworks maps to just the cidr values (not objects)
    expect(serviceNetworkPatch.value).toEqual(['172.30.0.0/16', 'fd02::/112'])
  })

  it('creates patches for machineNetworks array', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: true,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 3,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'userManaged',
      enableProxy: false,
      editProxy: false,
      machineNetworks: [{ cidr: '192.168.1.0/24' }, { cidr: 'fd03::/64' }],
    })

    const machineNetworkPatch = patches.find((p: any) => p.path === '/spec/networking/machineNetwork')
    expect(machineNetworkPatch).toBeDefined()
    expect(machineNetworkPatch.value).toEqual([{ cidr: '192.168.1.0/24' }, { cidr: 'fd03::/64' }])
  })

  it('creates patches for apiVIPs array', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: false,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'clusterManaged',
      enableProxy: false,
      editProxy: false,
      apiVips: [{ ip: '10.0.0.100' }, { ip: '2001:db8::100' }],
    })

    // apiVIPs should be an array of IP strings
    const apiVIPsPatch = patches.find((p: any) => p.path === '/spec/apiVIPs')
    expect(apiVIPsPatch).toBeDefined()
    expect(apiVIPsPatch.value).toEqual(['10.0.0.100', '2001:db8::100'])
  })

  it('creates patches for ingressVIPs array', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: false,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'clusterManaged',
      enableProxy: false,
      editProxy: false,
      ingressVips: [{ ip: '10.0.0.101' }, { ip: '2001:db8::101' }],
    })

    // ingressVIPs should be an array of IP strings
    const ingressVIPsPatch = patches.find((p: any) => p.path === '/spec/ingressVIPs')
    expect(ingressVIPsPatch).toBeDefined()
    expect(ingressVIPsPatch.value).toEqual(['10.0.0.101', '2001:db8::101'])
  })

  it('creates patches for ntpSources from InfraEnv exclusive NTP', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: true,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'userManaged',
      enableProxy: false,
      editProxy: false,
      ntpSources: ['0.pool.ntp.org', '1.pool.ntp.org'],
    })

    const ntpPatch = patches.find((p: any) => p.path === '/spec/ntpSources')
    expect(ntpPatch).toBeDefined()
    expect(ntpPatch.value).toEqual(['0.pool.ntp.org', '1.pool.ntp.org'])
  })

  it('does not create an ntpSources patch when none are provided', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: true,
        },
        platformType: 'BareMetal',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'userManaged',
      enableProxy: false,
      editProxy: false,
    })

    expect(patches.find((p: any) => p.path === '/spec/ntpSources')).toBeUndefined()
  })

  it('enables cluster networking', () => {
    const aci: AgentClusterInstallK8sResource = {
      spec: {
        networking: {
          userManagedNetworking: true,
        },
        platformType: 'None',
        provisionRequirements: {
          controlPlaneAgents: 0,
        },
      },
    }
    const patches = getNetworkingPatches(aci, {
      managedNetworkingType: 'clusterManaged',
      enableProxy: false,
      editProxy: false,
      apiVip: '10.10.10.10',
      ingressVip: '10.10.10.10',
    })
    expect(patches).toHaveLength(4)
  })
})

describe('getDeleteHostAction utils', () => {
  it('matches agent to bmh', () => {
    const bmh: BareMetalHostK8sResource = {
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
    }
    const agent: AgentK8sResource = {
      metadata: {
        namespace: 'bar',
        labels: {
          [AGENT_BMH_NAME_LABEL_KEY]: 'foo',
        },
      },
      spec: {
        approved: false,
        role: 'auto-assign',
      },
    }
    expect(getDeleteHostAction([bmh], undefined, agent)).toBeDefined()
  })
})

jest.mock('../../../../../../../resources/utils', () => {
  return {
    patchResource: jest.fn(() => {
      return {
        promise: undefined,
      }
    }),
  }
})

describe('setProvisionRequirements', () => {
  it('adds provision requirements if none are set', () => {
    const mockAgentClusterInstall = {
      apiVersion: AgentClusterInstallApiVersion,
      kind: AgentClusterInstallKind,
      spec: {
        provisionRequirements: undefined,
      },
    }
    setProvisionRequirements(
      mockAgentClusterInstall as unknown as AgentClusterInstallK8sResource,
      undefined,
      undefined,
      undefined
    )
    expect(resourceUtils.patchResource).toHaveBeenCalledWith(mockAgentClusterInstall, [
      { op: 'add', path: '/spec/provisionRequirements', value: {} },
    ])
  })

  it('updates provisioning requirements if some are already set', () => {
    const mockAgentClusterInstall = {
      apiVersion: AgentClusterInstallApiVersion,
      kind: AgentClusterInstallKind,
      spec: {
        provisionRequirements: {
          workerAgents: 3,
          controlPlaneAgents: 3,
        },
      },
    }
    setProvisionRequirements(mockAgentClusterInstall as unknown as AgentClusterInstallK8sResource, 4, 0, 3)
    expect(resourceUtils.patchResource).toHaveBeenCalledWith(mockAgentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          workerAgents: 4,
          arbiterAgents: 0,
          controlPlaneAgents: 3,
        },
      },
    ])
  })

  it('accounts for arbiter nodes when updating provisioning requirements if some are already set', () => {
    const mockAgentClusterInstall = {
      apiVersion: AgentClusterInstallApiVersion,
      kind: AgentClusterInstallKind,
      spec: {
        provisionRequirements: {
          arbiterAgents: 1,
          controlPlaneAgents: 2,
        },
      },
    }
    setProvisionRequirements(mockAgentClusterInstall as unknown as AgentClusterInstallK8sResource, 0, 1, 2)
    expect(resourceUtils.patchResource).toHaveBeenCalledWith(mockAgentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          workerAgents: 0,
          arbiterAgents: 1,
          controlPlaneAgents: 2,
        },
      },
    ])
  })

  it('does not update arbiterAgents when arbiterCount is undefined', () => {
    const mockAgentClusterInstall = {
      apiVersion: AgentClusterInstallApiVersion,
      kind: AgentClusterInstallKind,
      spec: {
        provisionRequirements: {
          workerAgents: 2,
          controlPlaneAgents: 3,
        },
      },
    }
    setProvisionRequirements(mockAgentClusterInstall as unknown as AgentClusterInstallK8sResource, 2, undefined, 3)
    expect(resourceUtils.patchResource).toHaveBeenCalledWith(mockAgentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          workerAgents: 2,
          controlPlaneAgents: 3,
        },
      },
    ])
  })
})

describe('getUnbindHostAction', () => {
  it('unbinds hosts', async () => {
    const mockAgent: AgentK8sResource = {
      apiVersion: 'agent-install.openshift.io/v1beta1',
      kind: 'Agent',
      metadata: {
        name: 'test-agent',
        namespace: 'test-namespace',
      },
      spec: {
        approved: true,
        role: 'auto-assign',
        clusterDeploymentName: {
          name: 'foo',
          namespace: 'test-namespace',
        },
      },
    }

    const mockAgentClusterInstall = {
      apiVersion: AgentClusterInstallApiVersion,
      kind: AgentClusterInstallKind,
      spec: {
        provisionRequirements: {
          workerAgents: 2,
          controlPlaneAgents: 3,
        },
      },
    } as AgentClusterInstallK8sResource

    getUnbindHostAction(mockAgent, mockAgentClusterInstall)()
    expect(resourceUtils.patchResource).toHaveBeenNthCalledWith(1, mockAgentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          arbiterAgents: 0,
          controlPlaneAgents: 3,
          workerAgents: 1,
        },
      },
    ])
  })
})

describe('onHostsNext', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('adds provision requirements if none are set', () => {
    const clusterDeployment: ClusterDeploymentK8sResource = {
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
    }
    const agentClusterInstall: AgentClusterInstallK8sResource = {}
    onHostsNext({
      values: { selectedHostIds: [], agentLabels: [], locations: [] },
      clusterDeployment,
      agents: [],
      agentClusterInstall,
    })
  })

  it('updates provision requirements when masterCount is set', async () => {
    const clusterDeployment: ClusterDeploymentK8sResource = {
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
    }
    const agentClusterInstall = {
      spec: {
        provisionRequirements: {
          controlPlaneAgents: 3,
        },
      },
    } as AgentClusterInstallK8sResource

    await onHostsNext({
      values: { selectedHostIds: ['host1', 'host2', 'host3', 'host4', 'host5'], agentLabels: [], locations: [] },
      clusterDeployment,
      agents: [],
      agentClusterInstall,
    })

    expect(resourceUtils.patchResource).toHaveBeenNthCalledWith(1, agentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          arbiterAgents: 0,
          controlPlaneAgents: 3,
          workerAgents: 2,
        },
      },
    ])
  })

  it('accounts for arbiter nodes when updating provision requirements', async () => {
    const clusterDeployment: ClusterDeploymentK8sResource = {
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
    }
    const agentClusterInstall = {
      spec: {
        provisionRequirements: {
          controlPlaneAgents: 2,
          arbiterAgents: 1,
        },
      },
    } as AgentClusterInstallK8sResource

    await onHostsNext({
      values: {
        selectedHostIds: ['host1', 'host2', 'host3'],
        agentLabels: [],
        locations: [],
      },
      clusterDeployment,
      agents: [],
      agentClusterInstall,
    })

    expect(resourceUtils.patchResource).toHaveBeenNthCalledWith(1, agentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          arbiterAgents: 1,
          controlPlaneAgents: 2,
          workerAgents: 0,
        },
      },
    ])
  })
})

describe('onDiscoveryHostsNext', () => {
  it('accounts for arbiter nodes when updating provision requirements', async () => {
    const clusterDeployment: ClusterDeploymentK8sResource = {
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
    }
    const agentClusterInstall = {
      spec: {
        provisionRequirements: {
          controlPlaneAgents: 2,
          arbiterAgents: 1,
        },
      },
    } as AgentClusterInstallK8sResource

    const agents: AgentK8sResource[] = [
      { metadata: { uid: 'agent1' } } as AgentK8sResource,
      { metadata: { uid: 'agent2' } } as AgentK8sResource,
      { metadata: { uid: 'agent3' } } as AgentK8sResource,
    ]

    await onDiscoveryHostsNext({
      clusterDeployment,
      agents,
      agentClusterInstall,
    })

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(agentClusterInstall, [
      {
        op: 'replace',
        path: '/spec/provisionRequirements',
        value: {
          arbiterAgents: 1,
          controlPlaneAgents: 2,
          workerAgents: 0,
        },
      },
    ])
  })
})

describe('onEditProxy', () => {
  it('enables proxy', () => {
    const infraEnv: InfraEnvK8sResource = {
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
    }
    onEditProxy(
      {
        httpProxy: 'foo',
        httpsProxy: 'bar',
        noProxy: 'baz',
      },
      infraEnv
    )
  })
})

describe('onEditNtpSources', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('patches exclusive ntpSources when none exist', () => {
    const infraEnv: InfraEnvK8sResource = {
      metadata: { name: 'foo', namespace: 'bar' },
      spec: {},
    }
    onEditNtpSources({ useNTPSources: true, ntpSources: '0.pool.ntp.org, 1.pool.ntp.org' }, infraEnv)

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(infraEnv, [
      { op: 'add', path: '/spec/ntpSources', value: ['0.pool.ntp.org', '1.pool.ntp.org'] },
    ])
  })

  it('removes additionalNTPSources when switching to exclusive ntpSources', () => {
    const infraEnv: InfraEnvK8sResource = {
      metadata: { name: 'foo', namespace: 'bar' },
      spec: { additionalNTPSources: ['old'] },
    }
    onEditNtpSources({ useNTPSources: true, ntpSources: 'a' }, infraEnv)

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(infraEnv, [
      { op: 'remove', path: '/spec/additionalNTPSources' },
      { op: 'add', path: '/spec/ntpSources', value: ['a'] },
    ])
  })

  it('patches additionalNTPSources and removes stale exclusive ntpSources', () => {
    const infraEnv: InfraEnvK8sResource = {
      metadata: { name: 'foo', namespace: 'bar' },
      spec: { ntpSources: ['stale'] },
    }
    onEditNtpSources({ useAdditionalNTPSources: true, additionalNTPSources: 'x , y , ' }, infraEnv)

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(infraEnv, [
      { op: 'remove', path: '/spec/ntpSources' },
      { op: 'add', path: '/spec/additionalNTPSources', value: ['x', 'y'] },
    ])
  })

  it('removes both when neither NTP option is selected', () => {
    const infraEnv: InfraEnvK8sResource = {
      metadata: { name: 'foo', namespace: 'bar' },
      spec: { ntpSources: ['n'], additionalNTPSources: ['a'] },
    }
    onEditNtpSources({}, infraEnv)

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(infraEnv, [
      { op: 'remove', path: '/spec/additionalNTPSources' },
      { op: 'remove', path: '/spec/ntpSources' },
    ])
  })

  it('does not patch and resolves to the infraEnv when there is nothing to change', async () => {
    const infraEnv: InfraEnvK8sResource = {
      metadata: { name: 'foo', namespace: 'bar' },
      spec: {},
    }
    const result = await onEditNtpSources({}, infraEnv)

    expect(resourceUtils.patchResource).not.toHaveBeenCalled()
    expect(result).toBe(infraEnv)
  })
})

describe('onEditFinish', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('patches ACI', async () => {
    const agentClusterInstall: AgentClusterInstallK8sResource = {}
    await onEditFinish(agentClusterInstall, undefined)

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(agentClusterInstall, [
      { op: 'add', path: '/spec/holdInstallation', value: false },
    ])
  })

  it('patches ACI and ClusterCurator', async () => {
    const clusterCurator: ClusterCurator = {
      apiVersion: ClusterCuratorApiVersion,
      kind: ClusterCuratorKind,
      metadata: {
        name: 'foo',
        namespace: 'bar',
      },
      spec: {
        install: {
          prehook: [
            {
              name: 'foo',
            },
          ],
        },
      },
    }
    const agentClusterInstall: AgentClusterInstallK8sResource = {}
    await onEditFinish(agentClusterInstall, clusterCurator)

    expect(resourceUtils.patchResource).toHaveBeenCalledWith(agentClusterInstall, [
      { op: 'add', path: '/spec/holdInstallation', value: false },
    ])
    expect(resourceUtils.patchResource).toHaveBeenLastCalledWith(clusterCurator, [
      { op: 'add', path: '/spec/desiredCuration', value: 'install' },
    ])
  })
})

const useContextMock = jest.spyOn(React, 'useContext')

jest.mock('react', () => ({
  ...jest.requireActual('react'), // use actual for all non-hook parts
  useContext: jest.fn(),
}))

describe('useProvisioningConfig', () => {
  afterEach(() => {
    jest.restoreAllMocks() // Restore all mocks after each test
  })

  it('should return provisioning config when load was successful', () => {
    const provisioningConfig = { metadata: { name: 'foo', namespace: 'bar' } }
    useContextMock.mockReturnValue({
      ocpApi: {
        useK8sWatchResource: () => [provisioningConfig, true, null],
      },
    })
    const ret = useProvisioningConfiguration()
    expect(ret).toEqual([provisioningConfig, true, null])
  })

  it('should return provisioning config null, error null and loaded true when error is NotFound', () => {
    useContextMock.mockReturnValue({
      ocpApi: {
        useK8sWatchResource: () => [null as any, false, { json: { reason: 'NotFound' } }],
      },
    })
    const ret = useProvisioningConfiguration()
    expect(ret).toEqual([null, true, null])
  })

  it('should return loaded true if there was any error', () => {
    useContextMock.mockReturnValue({
      ocpApi: {
        useK8sWatchResource: () => [null as any, false, 'some error'],
      },
    })
    const ret = useProvisioningConfiguration()
    expect(ret).toEqual([null, true, 'some error'])
  })
})
