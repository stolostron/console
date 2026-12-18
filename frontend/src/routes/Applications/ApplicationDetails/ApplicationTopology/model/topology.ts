/* Copyright Contributors to the Open Cluster Management project */
import { getClusterName, isDeployableResource } from '../helpers/diagram-helpers-utils'
import { addDiagramDetails } from './topologyDetails'
import { computeNodeStatus } from './computeStatuses'
import { getArgoTopology } from './topologyArgo'
import { getAppSetTopology } from './topologyAppSet'
import { getOCPFluxAppTopology } from './topologyOCPFluxApp'
import type {
  ApplicationModel,
  ManagedCluster,
  Topology,
  ExtendedTopology,
  ArgoData,
  TopologyNode,
  TopologyLink,
  TopologyResourceMap,
  DiagramElements,
  GetDiagramElementsResult,
  ClusterGroupingState,
  ResourceStatuses,
  Translator,
  ArgoApplicationTopologyData,
  OCPFluxApplicationModel,
} from '../types'
import { ToolbarControl } from '../topology/components/TopologyToolbar'
import { Service, type GitOpsCluster, type Placement } from '../../../../../resources'
import { analyzeTopology } from '../analysis/analyzeTopology'

/**
 * Main function to get topology data for different application types.
 * Routes to appropriate topology generator based on application type.
 *
 * @param application - The application model containing app details and type flags
 * @param managedClusters - Array of managed clusters available in the system
 * @param localHubName - Name of the local hub cluster
 * @param argoData - Argo-specific data including topology and cluster info
 * @returns Promise resolving to topology structure or undefined
 */
export const getTopology = async (
  toolbarControl: ToolbarControl,
  application: ApplicationModel | null,
  managedClusters: ManagedCluster[],
  localHubName: string,
  argoData: ArgoData,
  services: Service[]
): Promise<Topology | ExtendedTopology | undefined> => {
  let topology: Topology | ExtendedTopology | undefined
  if (application) {
    if (application.isArgoApp) {
      // Generate topology for Argo CD applications
      topology = getArgoTopology(
        toolbarControl,
        application as unknown as ArgoApplicationTopologyData,
        argoData,
        managedClusters,
        localHubName,
        services
      )
    } else if (application.isAppSet) {
      // Generate topology for ApplicationSets
      topology = await getAppSetTopology(toolbarControl, application, localHubName)
    } else if (application.isOCPApp || application.isFluxApp) {
      // Generate topology for OpenShift or Flux applications (async operation)
      topology = await getOCPFluxAppTopology(
        toolbarControl,
        application as unknown as OCPFluxApplicationModel,
        localHubName
      )
    }
  }

  // Set the hub cluster name on the topology if it exists
  if (topology) {
    topology.hubClusterName = localHubName
  }
  return topology
}

/**
 * Processes topology data to create diagram elements with status information.
 * Transforms raw topology into renderable diagram elements with computed statuses.
 *
 * @param appData - Application data (currently unused but kept for API compatibility)
 * @param topology - Raw topology data with nodes and links
 * @param resourceStatuses - Status information for resources from search queries
 * @param canUpdateStatuses - Whether status updates are allowed
 * @param t - Translation function for internationalization
 * @returns Diagram elements ready for rendering
 */
export const buildDiagramElements = (
  topology: Topology,
  resourceStatuses: ResourceStatuses | null,
  canUpdateStatuses: boolean,
  t: Translator
): DiagramElements => {
  // Extract and transform topology elements from raw API data
  const { links, nodes } = getTopologyElements(topology)

  // Resource map for linking search results to topology nodes
  const allResourcesMap: TopologyResourceMap = {}

  // State trackers for topology processing
  const isClusterGrouped: ClusterGroupingState = {
    value: false,
  }
  // Process each node to build resource mappings.
  nodes.forEach((node) => {
    // Build resource map for status processing
    processNodeData(node, allResourcesMap, isClusterGrouped, topology)
  })

  // Apply resource status information if available
  if (resourceStatuses) {
    // Merge search results into topology nodes
    addDiagramDetails(resourceStatuses, allResourcesMap, topology)

    // Compute status icons for each node based on resource health
    nodes.forEach((node) => {
      computeNodeStatus(node, canUpdateStatuses, t, topology.hubClusterName as string)
    })
  }

  return {
    links: links,
    nodes: nodes,
  }
}

export const getDiagramElements = (
  topology: Topology,
  resourceStatuses: ResourceStatuses | null,
  canUpdateStatuses: boolean,
  t: Translator,
  placements: Placement[] = [],
  gitOpsClusters: GitOpsCluster[] = []
): GetDiagramElementsResult => {
  const diagramElements = buildDiagramElements(topology, resourceStatuses, canUpdateStatuses, t)

  const alertsPromise = resourceStatuses
    ? analyzeTopology(diagramElements.nodes, t, placements, (topology.hubClusterName as string) ?? '', gitOpsClusters)
    : undefined

  return { diagramElements, alertsPromise }
}

/**
 * Processes individual topology nodes to build resource mappings.
 * Creates entries in the resource map for linking search results to nodes.
 *
 * @param node - Topology node to process
 * @param topoResourceMap - Resource map to populate with node references
 * @param isClusterGrouped - State tracker for cluster grouping detection
 * @param topology - Full topology context for cluster name resolution
 */
export const processNodeData = (
  node: TopologyNode,
  topoResourceMap: TopologyResourceMap,
  isClusterGrouped: ClusterGroupingState,
  topology: Topology
): void => {
  const { name, namespace, type } = node
  const isDesign = node.specs?.isDesign ?? false

  // Skip certain node types when in design mode
  if (
    !isDeployableResource(node) &&
    ['cluster', 'application', 'placements', 'placement', 'placementDecision'].includes(type) &&
    isDesign
  ) {
    return // ignore these types
  }

  // Resolve cluster name for this node
  const clusterName = getClusterName(node.id, node, undefined, topology?.hubClusterName as string)

  // Resource nodes use cluster-specific keys.
  const resources = node.specs?.resources
  if (resources) {
    // Nodes representing multiple resources use type-cluster key
    topoResourceMap[`${type}-${clusterName}`] = node
  } else {
    // Individual resources use type-name-cluster key
    topoResourceMap[`${type}-${namespace}-${name}-${clusterName}`] = node
  }

  // Detect cluster grouping (comma-separated cluster names)
  if (clusterName.indexOf(', ') > -1) {
    isClusterGrouped.value = true
  }

  // Store cluster information for route generation and node matching
  node['clusters'] = topology.nodes.find((n) => n.id === `member--clusters--${clusterName}`)
}

/**
 * Transforms topology data structure for D3 visualization.
 * Converts "from/to" link format to "source/target" format required by D3.
 *
 * @param resourceItem - Raw topology data with nodes and links
 * @returns Transformed topology elements ready for D3 rendering
 */
export const getTopologyElements = (resourceItem: Topology): { links: TopologyLink[]; nodes: TopologyNode[] } => {
  const { nodes = [], links = [] } = resourceItem

  // Transform links from API format to D3 format (from/to -> source/target)
  let modifiedLinks = links.map((l) => ({
    source: l.from?.uid || '',
    target: l.to?.uid || '',
    label: l.type,
    type: l.type,
    uid: (l.from?.uid || '') + (l.to?.uid || ''),
  }))

  // Handle self-referencing links by converting them to node properties
  const nodeMap = Object.fromEntries(nodes.map((node) => [node.uid, node]))
  modifiedLinks = modifiedLinks.filter((l) => {
    if (l.source !== l.target) {
      return true
    } else {
      // Store self-links as node properties for circular arrow rendering
      if (nodeMap[l.source]) {
        nodeMap[l.source].selfLink = l
      }
      return false
    }
  })

  return {
    links: modifiedLinks,
    nodes: nodes,
  }
}
