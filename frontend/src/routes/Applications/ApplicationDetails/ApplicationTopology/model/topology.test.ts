/* Copyright Contributors to the Open Cluster Management project */

import { getTopology, getDiagramElements, processNodeData, getTopologyElements } from './topology'
import { t } from '~/lib/test-helpers'
import { AppSetModelType } from '~/resources'

import type {
  Topology,
  TopologyNode,
  TopologyResourceMap,
  ClusterGroupingState,
  ResourceStatuses,
  ManagedCluster,
  ArgoData,
  ApplicationModel,
} from '../types'
import type { ToolbarControl } from '../topology/components/TopologyToolbar'

// Mock the topology generator functions
jest.mock('./topologyArgo', () => ({
  getArgoTopology: jest.fn(),
}))

jest.mock('./topologyAppSet', () => ({
  getAppSetTopology: jest.fn(),
}))

jest.mock('./topologyOCPFluxApp', () => ({
  getOCPFluxAppTopology: jest.fn(),
}))

jest.mock('./topologyDetails', () => ({
  addDiagramDetails: jest.fn(),
}))

jest.mock('./computeStatuses', () => ({
  computeNodeStatus: jest.fn(),
}))

jest.mock('../helpers/diagram-helpers-utils', () => ({
  getClusterName: jest.fn().mockReturnValue('cluster1'),
  isDeployableResource: jest.fn().mockReturnValue(false),
}))

import { getArgoTopology } from './topologyArgo'
import { getAppSetTopology } from './topologyAppSet'
import { getOCPFluxAppTopology } from './topologyOCPFluxApp'
import { addDiagramDetails } from './topologyDetails'
import { computeNodeStatus } from './computeStatuses'
import { getClusterName, isDeployableResource } from '../helpers/diagram-helpers-utils'

// Test fixtures
const mockToolbarControl: ToolbarControl = {
  allClusters: undefined,
  activeClusters: undefined,
  setActiveClusters: jest.fn(),
  setAllClusters: jest.fn(),
  allApplications: undefined,
  activeApplications: undefined,
  setAllApplications: jest.fn(),
  setActiveApplications: jest.fn(),
  allTypes: undefined,
  activeTypes: undefined,
  setAllTypes: jest.fn(),
  setActiveTypes: jest.fn(),
}

const mockManagedClusters: ManagedCluster[] = [
  { name: 'local-cluster', status: 'ready' },
  { name: 'cluster1', status: 'ready' },
]

const mockArgoData: ArgoData = {
  topology: undefined,
  cluster: 'local-cluster',
}

const mockTopology: Topology = {
  nodes: [
    {
      name: 'test-app',
      namespace: 'default',
      type: 'application',
      id: 'application--test-app',
      uid: 'test-uid',
      specs: {},
    },
    {
      name: 'test-deployment',
      namespace: 'default',
      type: 'deployment',
      id: 'member--deployable--deployment--test-deployment',
      uid: 'deployment-uid',
      specs: {},
    },
  ],
  links: [
    {
      from: { uid: 'test-uid' },
      to: { uid: 'deployment-uid' },
      type: 'deploys',
    },
  ],
  hubClusterName: 'local-cluster',
}

const mockResourceStatuses: ResourceStatuses = {
  data: {
    searchResult: [
      {
        name: 'test-app',
        namespace: 'default',
        cluster: 'cluster1',
        kind: 'Application',
        related: [],
      },
    ],
  },
}

describe('topology', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  describe('getTopology', () => {
    it('should return undefined when application is null', async () => {
      const result = await getTopology(mockToolbarControl, null, mockManagedClusters, 'local-cluster', mockArgoData, [])

      expect(result).toBeUndefined()
    })

    it('should call getArgoTopology for Argo applications', async () => {
      const argoApp: ApplicationModel = {
        name: 'argo-app',
        namespace: 'default',
        app: {},
        isArgoApp: true,
        isAppSet: false,
        isOCPApp: false,
        isFluxApp: false,
        appSetModelType: AppSetModelType.manifestPushModel,
      }

      const expectedTopology: Topology = {
        nodes: [],
        links: [],
      }
      ;(getArgoTopology as jest.Mock).mockReturnValue(expectedTopology)

      const result = await getTopology(
        mockToolbarControl,
        argoApp,
        mockManagedClusters,
        'local-cluster',
        mockArgoData,
        []
      )

      expect(getArgoTopology).toHaveBeenCalledWith(
        mockToolbarControl,
        argoApp,
        mockArgoData,
        mockManagedClusters,
        'local-cluster',
        []
      )
      expect(result).toBeDefined()
      expect(result?.hubClusterName).toBe('local-cluster')
    })

    it('should call getAppSetTopology for ApplicationSet applications', async () => {
      const appSetApp: ApplicationModel = {
        name: 'appset-app',
        namespace: 'default',
        app: {},
        isArgoApp: false,
        isAppSet: true,
        isOCPApp: false,
        isFluxApp: false,
        appSetModelType: AppSetModelType.manifestPushModel,
      }

      const expectedTopology: Topology = {
        nodes: [],
        links: [],
      }
      ;(getAppSetTopology as jest.Mock).mockResolvedValue(expectedTopology)

      const result = await getTopology(
        mockToolbarControl,
        appSetApp,
        mockManagedClusters,
        'local-cluster',
        mockArgoData,
        []
      )

      expect(getAppSetTopology).toHaveBeenCalledWith(mockToolbarControl, appSetApp, 'local-cluster')
      expect(result).toBeDefined()
      expect(result?.hubClusterName).toBe('local-cluster')
    })

    it('should call getOCPFluxAppTopology for OCP applications', async () => {
      const ocpApp: ApplicationModel = {
        name: 'ocp-app',
        namespace: 'default',
        app: {},
        isArgoApp: false,
        isAppSet: false,
        isOCPApp: true,
        isFluxApp: false,
        appSetModelType: AppSetModelType.manifestPushModel,
      }

      const expectedTopology: Topology = {
        nodes: [],
        links: [],
      }
      ;(getOCPFluxAppTopology as jest.Mock).mockResolvedValue(expectedTopology)

      const result = await getTopology(
        mockToolbarControl,
        ocpApp,
        mockManagedClusters,
        'local-cluster',
        mockArgoData,
        []
      )

      expect(getOCPFluxAppTopology).toHaveBeenCalledWith(mockToolbarControl, ocpApp, 'local-cluster')
      expect(result).toBeDefined()
      expect(result?.hubClusterName).toBe('local-cluster')
    })

    it('should call getOCPFluxAppTopology for Flux applications', async () => {
      const fluxApp: ApplicationModel = {
        name: 'flux-app',
        namespace: 'default',
        app: {},
        isArgoApp: false,
        isAppSet: false,
        isOCPApp: false,
        isFluxApp: true,
        appSetModelType: AppSetModelType.manifestPushModel,
      }

      const expectedTopology: Topology = {
        nodes: [],
        links: [],
      }
      ;(getOCPFluxAppTopology as jest.Mock).mockResolvedValue(expectedTopology)

      const result = await getTopology(
        mockToolbarControl,
        fluxApp,
        mockManagedClusters,
        'local-cluster',
        mockArgoData,
        []
      )

      expect(getOCPFluxAppTopology).toHaveBeenCalledWith(mockToolbarControl, fluxApp, 'local-cluster')
      expect(result).toBeDefined()
      expect(result?.hubClusterName).toBe('local-cluster')
    })

    it('should not create topology for unsupported legacy application types', async () => {
      const legacyApp: ApplicationModel = {
        name: 'sub-app',
        namespace: 'default',
        app: {},
        isArgoApp: false,
        isAppSet: false,
        isOCPApp: false,
        isFluxApp: false,
        appSetModelType: AppSetModelType.manifestPushModel,
      }

      const result = await getTopology(
        mockToolbarControl,
        legacyApp,
        mockManagedClusters,
        'local-cluster',
        mockArgoData,
        []
      )

      expect(result).toBeUndefined()
    })
  })

  describe('getDiagramElements', () => {
    it('should return diagram elements with nodes and links', async () => {
      const { diagramElements } = getDiagramElements(mockTopology, null, false, t)

      expect(diagramElements).toBeDefined()
      expect(diagramElements.nodes).toBeDefined()
      expect(diagramElements.links).toBeDefined()
    })

    it('should call addDiagramDetails and computeNodeStatus when resourceStatuses provided', async () => {
      const { diagramElements, alertsPromise } = getDiagramElements(mockTopology, mockResourceStatuses, true, t)

      expect(addDiagramDetails).toHaveBeenCalled()
      expect(computeNodeStatus).toHaveBeenCalled()
      expect(diagramElements).toBeDefined()
      await alertsPromise
    })

    it('should not call status functions when resourceStatuses is null', async () => {
      const { diagramElements } = getDiagramElements(mockTopology, null, false, t)

      expect(addDiagramDetails).not.toHaveBeenCalled()
      expect(computeNodeStatus).not.toHaveBeenCalled()
      expect(diagramElements).toBeDefined()
    })
  })

  describe('processNodeData', () => {
    it('should add resource nodes with cluster-specific keys', () => {
      const deploymentNode: TopologyNode = {
        name: 'test-deployment',
        namespace: 'default',
        type: 'deployment',
        id: 'deployment--test-deployment',
        uid: 'deploy-uid',
        specs: {},
      }

      const resourceMap: TopologyResourceMap = {}
      const isClusterGrouped: ClusterGroupingState = { value: false }
      processNodeData(deploymentNode, resourceMap, isClusterGrouped, mockTopology)

      expect(resourceMap['deployment-default-test-deployment-cluster1']).toBe(deploymentNode)
    })

    it('should add nodes with resources using type-cluster key', () => {
      const nodeWithResources: TopologyNode = {
        name: 'grouped-pods',
        namespace: 'default',
        type: 'pod',
        id: 'pod--grouped-pods',
        uid: 'grouped-uid',
        specs: {
          resources: [{ name: 'pod1' }, { name: 'pod2' }],
        },
      }

      const resourceMap: TopologyResourceMap = {}
      const isClusterGrouped: ClusterGroupingState = { value: false }
      processNodeData(nodeWithResources, resourceMap, isClusterGrouped, mockTopology)

      expect(resourceMap['pod-cluster1']).toBe(nodeWithResources)
    })

    it('should detect cluster grouping from comma-separated cluster names', () => {
      ;(getClusterName as jest.Mock).mockReturnValue('cluster1, cluster2')

      const multiClusterNode: TopologyNode = {
        name: 'multi-cluster-deployment',
        namespace: 'default',
        type: 'deployment',
        id: 'deployment--multi-cluster',
        uid: 'multi-uid',
        specs: {},
      }

      const resourceMap: TopologyResourceMap = {}
      const isClusterGrouped: ClusterGroupingState = { value: false }
      processNodeData(multiClusterNode, resourceMap, isClusterGrouped, mockTopology)

      expect(isClusterGrouped.value).toBe(true)

      // Reset mock
      ;(getClusterName as jest.Mock).mockReturnValue('cluster1')
    })

    it('should skip cluster, application, and placements types in design mode', () => {
      ;(isDeployableResource as jest.Mock).mockReturnValue(false)

      const clusterNode: TopologyNode = {
        name: 'cluster1',
        namespace: 'default',
        type: 'cluster',
        id: 'cluster--cluster1',
        uid: 'cluster-uid',
        specs: {
          isDesign: true,
        },
      }

      const resourceMap: TopologyResourceMap = {}
      const isClusterGrouped: ClusterGroupingState = { value: false }
      processNodeData(clusterNode, resourceMap, isClusterGrouped, mockTopology)

      expect(Object.keys(resourceMap)).toHaveLength(0)
    })
  })

  describe('getTopologyElements', () => {
    it('should transform links from API format to D3 format', () => {
      const topology: Topology = {
        nodes: [
          { name: 'node1', namespace: 'ns', type: 'app', uid: 'uid1', specs: {} },
          { name: 'node2', namespace: 'ns', type: 'deploy', uid: 'uid2', specs: {} },
        ],
        links: [
          {
            from: { uid: 'uid1' },
            to: { uid: 'uid2' },
            type: 'deploys',
          },
        ],
      }

      const result = getTopologyElements(topology)

      expect(result.links).toHaveLength(1)
      expect(result.links[0]).toEqual({
        source: 'uid1',
        target: 'uid2',
        label: 'deploys',
        type: 'deploys',
        uid: 'uid1uid2',
      })
    })

    it('should handle missing from/to uids in links', () => {
      const topology: Topology = {
        nodes: [],
        links: [
          {
            from: undefined,
            to: { uid: 'uid2' },
            type: 'link1',
          },
          {
            from: { uid: 'uid1' },
            to: undefined,
            type: 'link2',
          },
        ],
      }

      const result = getTopologyElements(topology)

      expect(result.links).toHaveLength(2)
      expect(result.links[0].source).toBe('')
      expect(result.links[0].target).toBe('uid2')
      expect(result.links[1].source).toBe('uid1')
      expect(result.links[1].target).toBe('')
    })

    it('should filter out self-referencing links and store them as node properties', () => {
      const topology: Topology = {
        nodes: [{ name: 'node1', namespace: 'ns', type: 'app', uid: 'uid1', specs: {} }],
        links: [
          {
            from: { uid: 'uid1' },
            to: { uid: 'uid1' },
            type: 'self-link',
          },
        ],
      }

      const result = getTopologyElements(topology)

      expect(result.links).toHaveLength(0)
      expect(result.nodes[0].selfLink).toEqual({
        source: 'uid1',
        target: 'uid1',
        label: 'self-link',
        type: 'self-link',
        uid: 'uid1uid1',
      })
    })

    it('should handle empty topology', () => {
      const topology: Topology = {
        nodes: [],
        links: [],
      }

      const result = getTopologyElements(topology)

      expect(result.nodes).toEqual([])
      expect(result.links).toEqual([])
    })

    it('should handle topology with undefined nodes and links', () => {
      const topology = {} as Topology

      const result = getTopologyElements(topology)

      expect(result.nodes).toEqual([])
      expect(result.links).toEqual([])
    })

    it('should preserve all nodes from input topology', () => {
      const topology: Topology = {
        nodes: [
          { name: 'node1', namespace: 'ns1', type: 'app', uid: 'uid1', specs: { key: 'value1' } },
          { name: 'node2', namespace: 'ns2', type: 'deploy', uid: 'uid2', specs: { key: 'value2' } },
          { name: 'node3', namespace: 'ns3', type: 'service', uid: 'uid3', specs: { key: 'value3' } },
        ],
        links: [],
      }

      const result = getTopologyElements(topology)

      expect(result.nodes).toHaveLength(3)
      expect(result.nodes).toEqual(topology.nodes)
    })

    it('should handle multiple links correctly', () => {
      const topology: Topology = {
        nodes: [
          { name: 'node1', namespace: 'ns', type: 'app', uid: 'uid1', specs: {} },
          { name: 'node2', namespace: 'ns', type: 'deploy', uid: 'uid2', specs: {} },
          { name: 'node3', namespace: 'ns', type: 'pod', uid: 'uid3', specs: {} },
        ],
        links: [
          { from: { uid: 'uid1' }, to: { uid: 'uid2' }, type: 'link1' },
          { from: { uid: 'uid2' }, to: { uid: 'uid3' }, type: 'link2' },
          { from: { uid: 'uid1' }, to: { uid: 'uid3' }, type: 'link3' },
        ],
      }

      const result = getTopologyElements(topology)

      expect(result.links).toHaveLength(3)
      expect(result.links[0].uid).toBe('uid1uid2')
      expect(result.links[1].uid).toBe('uid2uid3')
      expect(result.links[2].uid).toBe('uid1uid3')
    })
  })
})
