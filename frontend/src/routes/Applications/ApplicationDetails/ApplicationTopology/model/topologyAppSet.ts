/* Copyright Contributors to the Open Cluster Management project */

// Lodash imports removed - using native TypeScript equivalents
import type { TFunction } from 'i18next'
import { AppSetModelType } from '../../../../../resources/resource'
import { Placement } from '../../../../../resources/placement'
import { PlacementDecision } from '../../../../../resources/placement-decision'
import { getResource, listNamespacedResources } from '../../../../../resources/utils'
import { fleetResourceRequest } from '../../../../../resources/utils/fleet-resource-request'
import { searchClient } from '../../../../Search/search-sdk/search-client'
import { SearchRelatedResult, SearchResultItemsAndRelatedItemsDocument } from '../../../../Search/search-sdk/search-sdk'
import { convertStringToQuery } from '../helpers/search-helper'
import { ToolbarControl } from '../topology/components/TopologyToolbar'
import {
  ApplicationModel,
  AppSetCluster,
  ExtendedTopology,
  ManagedClusterViewData,
  ProcessedDeployableResource,
  ResourceItem,
  RouteObject,
  SearchQuery,
  TopologyLink,
  TopologyNode,
} from '../types'
import {
  addClusters,
  addTopologyNode,
  areDestinationNamespacesUniform,
  areSourcesUniform,
  createControllerRevisionChild,
  createDataVolumeChild,
  createReplicaChild,
  createVirtualMachineInstance,
  fetchArgoAppStatusResources,
  getClusterName,
  getResourceTypes,
  processMultiples,
} from './topologyUtils'

/** Window after ApplicationSet creation during which `isCreating` is true on the topology node. */
const APP_SET_CREATION_GRACE_PERIOD_MS = 5 * 60 * 1000

/**
 * Module-level cache tracking, per ApplicationSet, the first time `appSetApps` was seen
 * non-empty. There is no server-side timestamp for this transition, so the client records it
 * locally the first time it observes apps present; the entry is cleared if apps disappear again.
 * Exposed for tests, which should pass their own cache instance rather than relying on this one.
 */
const appSetAppsFirstSeenAtCache = new Map<string, number>()

/**
 * Returns (recording on first call) the timestamp when `appSetApps` first became non-empty for
 * the ApplicationSet identified by `cacheKey`. Returns `undefined` while there are still no apps.
 */
export const getAppSetAppsFirstSeenAt = (
  cacheKey: string,
  hasApps: boolean,
  cache: Map<string, number> = appSetAppsFirstSeenAtCache,
  now: number = Date.now()
): number | undefined => {
  if (!hasApps) {
    cache.delete(cacheKey)
    return undefined
  }
  if (!cache.has(cacheKey)) {
    cache.set(cacheKey, now)
  }
  return cache.get(cacheKey)
}

/**
 * Generates topology data for ApplicationSet applications
 * Creates nodes and links representing the application structure including:
 * - ApplicationSet node
 * - Git repo node (design placeholder)
 * - Placement node (if applicable)
 * - Cluster nodes
 * - Deployed resource nodes
 *
 * @param application - The ApplicationSet application model
 * @param hubClusterName - Name of the hub cluster
 * @returns Topology structure with nodes and links
 */
export async function getAppSetTopology(
  toolbarControl: ToolbarControl,
  application: ApplicationModel,
  hubClusterName: string
): Promise<ExtendedTopology> {
  const links: TopologyLink[] = []
  const nodes: TopologyNode[] = []
  const {
    name,
    namespace,
    appSetClusters = [],
    appSetApps = [],
    appStatusByNameMap = {},
    appSetModelType = AppSetModelType.manifestPushModel,
  } = application
  const isPullModel =
    appSetModelType === AppSetModelType.manifestPullModel || appSetModelType === AppSetModelType.agentPullModel
  const allClusterNames = appSetClusters.map((cluster: AppSetCluster) => cluster.name)
  toolbarControl.setAllClusters?.(allClusterNames)
  const { activeTypes, activeClusters, activeApplications } = toolbarControl
  const clusterNames = activeClusters && activeClusters.length > 0 ? activeClusters : allClusterNames

  const creationTimestamp = application.app?.metadata?.creationTimestamp
  const createdAt = creationTimestamp ? new Date(creationTimestamp).getTime() : NaN
  const isCreating = Number.isFinite(createdAt) && Date.now() - createdAt < APP_SET_CREATION_GRACE_PERIOD_MS
  const appSetAppsFirstSeenAt = getAppSetAppsFirstSeenAt(`${namespace}/${name}`, appSetApps.length !== 0)

  /////////////////////////////////////////////
  ////  APPLICATION SET NODE /////////////////
  /////////////////////////////////////////////
  const appId = `application--${name}`
  const appSetNode: TopologyNode = {
    name,
    namespace,
    type: 'applicationset',
    id: appId,
    uid: appId,
    specs: {
      isDesign: true,
      raw: application.app,
      isCreating,
      allClusters: {
        isLocal: allClusterNames.includes(hubClusterName),
        remoteCount: allClusterNames.includes(hubClusterName) ? allClusterNames.length - 1 : allClusterNames.length,
      },
      clusterNames: allClusterNames,
      appSetApps,
      appSetAppsFirstSeenAt,
      appSetClusters,
      appStatusByNameMap,
      appSetModelType,
      showApplicationPicker: appSetApps.length > 1,
    },
  }
  nodes.push(appSetNode)

  /////////////////////////////////////////////
  ////  REPO (GIT) NODE /////////////////
  /////////////////////////////////////////////

  const repoId = `member--repo--${namespace}--${name}`

  const sources = application.app?.spec?.template?.spec?.sources
  const sourcesArray = Array.isArray(sources) ? sources : []
  const repoNodeType = sourcesArray.some((s: { chart?: string }) => s?.chart != null && String(s.chart).trim() !== '')
    ? 'chart'
    : 'git'

  nodes.push({
    name,
    namespace,
    type: repoNodeType,
    id: repoId,
    uid: repoId,
    specs: {
      isDesign: true,
      resources: sourcesArray,
      resourceCount: sourcesArray.length,
      raw: application.app,
      isPairedInLayoutWithParent: true,
    },
  })

  links.push({
    from: { uid: appId },
    to: { uid: repoId },
    type: '',
    specs: { isDesign: true },
  })

  /////////////////////////////////////////////
  ////  PLACEMENT DECISION NODE /////////////////
  /////////////////////////////////////////////

  // Create placementDecision node if placementDecision exists
  let isArgoCDPullModelTargetLocalCluster = false
  const placementDecision = application.placementDecision as PlacementDecision
  const placementDecisionId = `member--placement--decision--${namespace}--${name}`

  if (placementDecision) {
    const placementDecisionName = (placementDecision as any)?.metadata?.name || ''
    const placementDecisionNamespace = (placementDecision as any)?.metadata?.namespace || ''
    const clusterDecisions = (placementDecision as any)?.status?.decisions ?? []

    // Check if this is an ArgoCD pull model targeting the local cluster
    if (
      Array.isArray(clusterDecisions) &&
      clusterDecisions.find((cluster: any) => cluster.clusterName === hubClusterName) &&
      isPullModel
    ) {
      isArgoCDPullModelTargetLocalCluster = true
    }

    // Add placementDecision node to topology
    nodes.push({
      name: placementDecisionName,
      namespace: placementDecisionNamespace,
      type: 'placementDecision',
      id: placementDecisionId,
      uid: placementDecisionId,
      specs: {
        isDesign: true,
        raw: placementDecision,
      },
      placementDecision,
    })

    // Link ApplicationSet to PlacementDecision
    links.push({
      from: { uid: appId },
      to: { uid: placementDecisionId },
      type: '',
      specs: { isDesign: true },
    })
  }
  ;(nodes[0] as any).isArgoCDPullModelTargetLocalCluster = isArgoCDPullModelTargetLocalCluster

  /////////////////////////////////////////////
  ////  PLACEMENT NODE /////////////////
  /////////////////////////////////////////////

  // Create placementDecision node if placementDecision exists
  let isPlacementFound = false
  const placement = application.placement as Placement
  const placementId = `member--placement--${namespace}--${name}`

  if (placementDecision) {
    isPlacementFound = true
    const placementName = (placement as any)?.metadata?.name || ''
    const placementNamespace = (placement as any)?.metadata?.namespace || ''

    // Add placementDecision node to topology
    nodes.push({
      name: placementName,
      namespace: placementNamespace,
      type: 'placement',
      id: placementId,
      uid: placementId,
      specs: {
        isDesign: true,
        raw: placement,
        isPairedInLayoutWithParent: true,
      },
      placement,
    })

    // Link PlacewmentDecision to Placement
    links.push({
      from: { uid: placementDecisionId },
      to: { uid: placementId },
      type: '',
      specs: { isDesign: true },
    })
  }

  // Set placement-related flags on the ApplicationSet node
  ;(nodes[0] as any).isPlacementFound = isPlacementFound

  // Determine the parent node for clusters (placementDecision if exists, otherwise ApplicationSet)
  const clusterParentId = placementDecision ? placementDecisionId : appId

  /////////////////////////////////////////////
  ////  CLUSTER NODE /////////////////
  /////////////////////////////////////////////

  // Extract source path from ApplicationSet template or generators
  const templateSourcePath = (application.app as any)?.spec?.template?.spec?.source?.path ?? ''
  const source =
    templateSourcePath !== '{{path}}'
      ? templateSourcePath
      : ((Object.values((application.app as any)?.spec?.generators?.[0] ?? {})[0] as any)?.directories?.[0]?.path ?? '')

  const clusterId = addClusters(
    clusterParentId,
    undefined,
    source,
    activeClusters ?? allClusterNames,
    (appSetClusters || []) as any,
    links,
    nodes
  )

  ////////////////////////////////////////////////////////////////
  ////  USE SEARCH TO GET APPLICATION SET RESOURCES /////////////////
  ////////////////////////////////////////////////////////////////
  const { applicationResourceMap, applicationNames } = await getAppSetResources(application)

  ////  SET TOOLBAR FILTERS ///////////////////
  toolbarControl.setAllApplications(applicationNames.length > 0 ? applicationNames : [name])
  const allApplicationTypes = new Set<string>()

  /////////////////////////////////////////////
  ////  APPLICATION RESOURCE NODES /////////////////
  /////////////////////////////////////////////
  const visibleAppCount = Object.entries(applicationResourceMap).reduce(
    (count, [appName]) => count + (activeApplications && !activeApplications.includes(appName) ? 0 : 1),
    0
  )
  Object.entries(applicationResourceMap).forEach(([appName, clusterMap]) => {
    const isApplicationFiltered =
      applicationNames.length > 0 && activeApplications && !activeApplications.includes(appName)
    if (isApplicationFiltered) {
      return
    }
    // One TopologyNode per appName: clusters that have this app (optionally filtered by active)
    const appClusterNames = Object.keys(clusterMap).filter(
      (cn) => !clusterNames || clusterNames.length === 0 || clusterNames.includes(cn)
    )
    const parentNodeId =
      applicationNames.length > 0 && visibleAppCount > 1 ? `member--application--${namespace}--${appName}` : clusterId
    if (applicationNames.length > 0 && visibleAppCount > 1) {
      const healthStatus = appStatusByNameMap[`${name}-${appName}`]?.health.status || 'Healthy'
      const appNode: TopologyNode = {
        name: appName,
        namespace,
        type: 'application',
        id: parentNodeId,
        uid: parentNodeId,
        specs: {
          isDesign: false,
          useArgoApplicationIcon: true,
          clustersNames: clusterNames,
          ...(appClusterNames.length > 1 && {
            resources: appClusterNames,
            resourceCount: appClusterNames.length,
          }),
          applicationName: appName,
          raw: {
            apiVersion: 'argoproj.io/v1alpha1',
            kind: 'Application',
            status: {
              health: {
                status: healthStatus,
              },
            },
          },
          parent: {
            clusterId,
          },
        },
        detailsNode: appSetNode,
      }
      nodes.push(appNode)
      links.push({
        from: { uid: clusterId },
        to: { uid: parentNodeId },
        type: '',
      })
    }
    // Concatenate all resources from all clusters for this app (each resource gets its cluster)
    const allResourcesForApp: ResourceItem[] = []
    Object.entries(clusterMap).forEach(([clusterName, resources]) => {
      if (activeClusters?.length && !activeClusters.includes(clusterName)) {
        return
      }
      const types = getResourceTypes(resources as Record<string, unknown>[])
      types.forEach((type) => allApplicationTypes.add(type))
      resources.forEach((r: any) => allResourcesForApp.push({ ...r, cluster: clusterName, isChild: true }))
    })
    processResources(allResourcesForApp, parentNodeId, appName, appClusterNames, hubClusterName, activeTypes ?? [], {
      links,
      nodes,
    })
  })

  // Set all resource types in toolbar
  toolbarControl.setAllTypes?.([...allApplicationTypes])
  // Return complete topology with unique nodes and all links
  return {
    nodes: nodes.filter((node, index, array) => array.findIndex((n) => n.uid === node.uid) === index), // Remove duplicate nodes based on unique ID
    links,
  }
}

async function getAppSetResources(application: ApplicationModel) {
  const { name, namespace, appSetClusters = [], appSetApps = [], appSetModelType } = application
  const isPullModel =
    appSetModelType === AppSetModelType.manifestPullModel || appSetModelType === AppSetModelType.agentPullModel
  const allClusterNames = appSetClusters.map((cluster: AppSetCluster) => cluster.name)
  // first get all applications that belong to this appset
  if (appSetApps.length === 0) {
    return {
      applicationResourceMap: {},
      applicationNames: [],
    }
  }

  // Sort cluster names by length (longest first) to match longer names before shorter ones
  const sortedAllClusterNames = [...allClusterNames].sort((a, b) => b.length - a.length)

  const applicationNameSet = new Set<string>()
  const applicationResourceMap: Record<string, Record<string, ResourceItem[]>> = {}

  function mapRelatedResources(compositeName: string, resourceList: any) {
    // Remove appset name prefix to get namePart
    const namePart = compositeName.startsWith(name) ? compositeName.substring(name.length + 1) : compositeName

    // Find matching cluster name in namePart bounded by '-' (sorted longest first for correct matching)
    const clusterName = sortedAllClusterNames.find(
      (cluster: string) => namePart === cluster || namePart.includes(`-${cluster}`) || namePart.includes(`${cluster}-`)
    )

    // Extract application name by stripping cluster name from namePart
    const appName = clusterName ? namePart.replace(clusterName, '').replaceAll(/(?:^-)|(?:-$)/g, '') : namePart
    const keyAppName = appName || name
    if (appName) {
      applicationNameSet.add(appName)
    }
    if (!applicationResourceMap[keyAppName]) {
      applicationResourceMap[keyAppName] = {}
    }
    applicationResourceMap[keyAppName][clusterName ?? ''] = resourceList
  }

  if (isPullModel) {
    // local Application resources do not have status.resources; use search to find related resources
    const appsetSearchResult = await searchClient.query({
      query: SearchResultItemsAndRelatedItemsDocument,
      variables: {
        input: [
          {
            filters: [
              { property: 'name', values: appSetApps?.map((application: ResourceItem) => application.metadata?.name) },
              { property: 'namespace', values: [namespace] },
              { property: 'kind', values: ['Application'] },
              { property: 'cluster', values: allClusterNames },
              { property: 'apigroup', values: ['argoproj.io'] },
            ],
          },
        ],
        limit: 1000,
      },
      fetchPolicy: 'network-only',
    })

    const applications = appsetSearchResult.data?.searchResult?.[0]?.items
    // Filter out excluded kinds from related results
    const excludedKinds = new Set([
      'application',
      'applicationset',
      'cluster',
      'subscription',
      'namespace',
      'pod',
      'replicaset',
    ])
    const relatedResults = appsetSearchResult.data?.searchResult?.[0]?.related?.filter(
      (relatedResult: SearchRelatedResult | null) =>
        relatedResult && !excludedKinds.has(relatedResult.kind.toLowerCase())
    )

    // Fetch remote Application CRs to get status.resources for cluster-scoped resources
    // that may not appear in search "related" results when they don't exist yet
    const remoteAppResources = await fetchPullModelAppResources(
      applications,
      namespace,
      allClusterNames,
      appSetApps as ResourceItem[]
    )

    applications?.forEach((application: ResourceItem) => {
      const applicationUid = application._uid as string
      const applicationCluster = application.cluster as string

      // Find related resources for this application on this cluster (resources that exist)
      const searchRelatedList =
        relatedResults?.flatMap(
          (relatedResult: SearchRelatedResult | null) =>
            relatedResult?.items?.filter((item: ResourceItem) => item._relatedUids?.includes(applicationUid)) ?? []
        ) ?? []

      // Get status.resources from the remote Application CR (the expected resources)
      const appKey = `${application.name}/${applicationCluster}`
      const expectedResources = remoteAppResources.get(appKey)

      // Merge: use expected resources as the base, enriching with search data when available
      const resourceList = mergeExpectedWithSearchResults(expectedResources, searchRelatedList, applicationCluster)

      mapRelatedResources(application.name, resourceList)
    })
  } else {
    // push-model; use status.resources from local Application resource
    appSetApps.forEach((appSetApp) => {
      if (appSetApp.metadata?.name && (appSetApp.status as any)?.resources) {
        mapRelatedResources(appSetApp.metadata.name, (appSetApp.status as any).resources)
      }
    })
  }

  return {
    applicationResourceMap,
    applicationNames: [...applicationNameSet] as string[],
  }
}

/**
 * Fetches remote Application CRs for pull-model ApplicationSets to get their status.resources.
 * This provides the list of expected resources regardless of whether they currently exist on the cluster.
 *
 * Optimization: Determines whether all apps deploy the same manifests by comparing the
 * source specs and destination namespaces of the hub Application CRs (appSetApps). If all
 * sources and destination namespaces are identical, only one fleet request is made and the
 * result is reused for all apps. If either differs (matrix/merge generator varying paths
 * or namespaces), each app is fetched individually.
 *
 * @returns Map keyed by "appName/clusterName" → array of resources from status.resources
 */
async function fetchPullModelAppResources(
  applications: ResourceItem[] | undefined,
  namespace: string,
  allClusterNames: string[],
  appSetApps: ResourceItem[] = []
): Promise<Map<string, ResourceItem[]>> {
  const resourceMap = new Map<string, ResourceItem[]>()
  if (!applications || applications.length === 0) {
    return resourceMap
  }

  // Only fetch from clusters where search found an Application
  const validApps = applications.filter(
    (app: ResourceItem) => app.cluster && allClusterNames.includes(app.cluster as string)
  )
  if (validApps.length === 0) return resourceMap

  const getAppSpec = (app: ResourceItem) => (app as any).spec || (app as any).metadata?.spec || {}
  const uniform =
    areSourcesUniform(appSetApps, (app: ResourceItem) => {
      const spec = getAppSpec(app)
      return { source: spec.source, sources: spec.sources }
    }) && areDestinationNamespacesUniform(appSetApps, (app: ResourceItem) => getAppSpec(app).destination?.namespace)
  const appResources = await fetchAppResources(validApps, namespace, uniform)

  for (const app of validApps) {
    const resources = appResources.get(`${app.name}/${app.cluster}`)
    if (resources) {
      resourceMap.set(`${app.name}/${app.cluster}`, resources)
    }
  }

  return resourceMap
}

/**
 * Fetches status.resources from remote Application CRs.
 * When uniform is true, fetches once and reuses the result for all apps.
 * When uniform is false, fetches each app individually in parallel.
 */
async function fetchAppResources(
  apps: ResourceItem[],
  namespace: string,
  uniform: boolean
): Promise<Map<string, ResourceItem[]>> {
  const resourceMap = new Map<string, ResourceItem[]>()

  if (uniform) {
    let sharedResources: ResourceItem[] | null = null
    for (const app of apps) {
      sharedResources = await fetchArgoAppStatusResources(app.cluster as string, app.name as string, namespace)
      if (sharedResources) break
    }
    if (sharedResources) {
      for (const app of apps) {
        resourceMap.set(`${app.name}/${app.cluster}`, sharedResources)
      }
    }
  } else {
    const fetchPromises = apps.map(async (app: ResourceItem) => {
      const resources = await fetchArgoAppStatusResources(app.cluster as string, app.name as string, namespace)
      if (resources) {
        resourceMap.set(`${app.name}/${app.cluster}`, resources)
      }
    })
    await Promise.allSettled(fetchPromises)
  }

  return resourceMap
}

/**
 * Merges expected resources from the Application's status.resources with resources
 * found via search. Resources in status.resources that aren't in search results
 * are included as "expected" entries so they appear in topology regardless of
 * their current existence on the cluster.
 *
 * Resources found in search are enriched with actual cluster data.
 * Resources only in status.resources are synthesized with the target cluster,
 * using health.status from the Application CR to determine deployed state.
 */
function mergeExpectedWithSearchResults(
  expectedResources: ResourceItem[] | undefined,
  searchRelatedList: ResourceItem[],
  clusterName: string
): ResourceItem[] {
  if (!expectedResources || expectedResources.length === 0) {
    return searchRelatedList
  }

  // Build a lookup of resources found by search (keyed by kind/name/namespace)
  const searchResourceKeys = new Set<string>()
  searchRelatedList.forEach((item: ResourceItem) => {
    const key = `${(item.kind || '').toLowerCase()}/${item.name || ''}/${item.namespace || ''}`
    searchResourceKeys.add(key)
  })

  // Start with all search-found resources (these are confirmed to exist)
  const merged: ResourceItem[] = [...searchRelatedList]

  // Add expected resources that don't exist in search results
  expectedResources.forEach((resource: ResourceItem) => {
    const kind = (resource.kind || '').toLowerCase()
    const key = `${kind}/${resource.name || ''}/${resource.namespace || ''}`
    if (!searchResourceKeys.has(key)) {
      const healthStatus = resource.health?.status?.toLowerCase() || ''
      // Map ArgoCD health status to search-compatible status for topology display:
      // Healthy → running (green), Missing → not deployed (pending), Degraded → err (red)
      let mappedStatus = ''
      if (healthStatus === 'healthy') {
        mappedStatus = 'running'
      } else if (healthStatus === 'degraded') {
        mappedStatus = 'err'
      } else if (healthStatus === 'missing' || healthStatus === 'progressing' || healthStatus === 'suspended') {
        mappedStatus = 'pending'
      }

      merged.push({
        name: resource.name,
        namespace: resource.namespace,
        kind: resource.kind,
        version: resource.version,
        group: resource.group,
        cluster: clusterName,
        status: mappedStatus,
        _hubCell: '',
      })
    }
  })

  return merged
}

/**
 * Processes resources and creates topology nodes for deployable resources
 * Creates nodes for each resource including child nodes for replicas, controller revisions, etc.
 *
 * @param resources - Array of resources to process
 * @param parentId - ID of the parent node to link resources to
 * @param appName - Application name used to uniquify deployable member IDs
 * @param parentClusterNames - Array of cluster names where resources are deployed
 * @param hubClusterName - Name of the hub cluster
 * @param activeTypes - Active resource types from toolbar filter
 * @param topology - Topology links and nodes arrays to mutate
 */
function processResources(
  resources: ResourceItem[],
  parentId: string,
  appName: string,
  parentClusterNames: string[],
  hubClusterName: string,
  activeTypes: string[],
  topology: { links: TopologyLink[]; nodes: TopologyNode[] }
): void {
  const { links, nodes } = topology

  // Use resources as-is when each already has cluster set (e.g. concatenated from multiple clusters)
  const allResources: ResourceItem[] = []
  const resourcesHaveCluster = resources.length > 0 && resources.every((r: any) => r.cluster != null)
  if (resourcesHaveCluster) {
    allResources.push(...(resources as ResourceItem[]))
  } else {
    parentClusterNames.forEach((clusterName: string) => {
      resources.forEach((resource: any) => {
        allResources.push({ ...resource, cluster: clusterName })
      })
    })
  }

  // Map of VM UID -> ControllerRevision name for VM-owned controller revisions
  const vmControllerRevisions = new Map<string, string[]>()
  const vmOwnedCrNames = new Set<string>()

  // pre-emptively find controller revisions that are owned by a VirtualMachine
  allResources.forEach((deployable: Record<string, unknown>) => {
    const typedDeployable = deployable as unknown as ProcessedDeployableResource
    const { name: deployableName, kind } = typedDeployable
    const type = kind.toLowerCase()

    if (type === 'controllerrevision') {
      const uidMatch = deployableName.match(/.+-vm-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-\d+$/)
      if (uidMatch) {
        vmControllerRevisions.set(uidMatch[1], [...(vmControllerRevisions.get(uidMatch[1]) || []), deployableName])
        vmOwnedCrNames.add(deployableName)
      }
    }
  })

  // Filter out VM-owned ControllerRevisions before processMultiples merges them
  // into a single entry (which loses individual names and breaks the skip logic).
  // Also filter out resources that are marked for pruning.
  const resourcesToProcess = allResources.filter((deployable: Record<string, unknown>) => {
    const typedDeployable = deployable as unknown as ProcessedDeployableResource
    if (typedDeployable.requiresPruning === true) {
      return false
    }
    if (typedDeployable.kind.toLowerCase() === 'controllerrevision' && vmOwnedCrNames.has(typedDeployable.name)) {
      return false
    }
    return true
  })

  // create nodes for each resource
  processMultiples(resourcesToProcess).forEach((deployable: Record<string, unknown>) => {
    const typedDeployable = deployable as unknown as ProcessedDeployableResource
    const {
      name: deployableName,
      namespace: deployableNamespace,
      kind,
      version,
      group,
      resourceCount,
      resources: deployableResources,
    } = typedDeployable
    const type = kind.toLowerCase()

    // VirtualMachineInstance resources owned by a VirtualMachine (indicated by the
    // kubevirt.io/vm label) are already represented as child nodes created by
    // createVirtualMachineInstance — skip them to avoid duplicates.
    if (type === 'virtualmachineinstance') {
      const labelStr: string = (deployable as any).label || ''
      if (labelStr.split(';').some((entry: string) => entry.trim().startsWith('kubevirt.io/vm='))) {
        return
      }
    }

    // Use cluster from deployable when present (e.g. concatenated resources from multiple clusters)
    const deployableCluster =
      (typedDeployable as any).cluster ??
      (deployableResources as any)?.[0]?.cluster ??
      getClusterName(parentId, hubClusterName)

    // For cluster-scoped resources, use a stable ID without cluster to prevent duplicates
    const clusterInId = deployableNamespace ? deployableCluster : parentClusterNames[0] || deployableCluster
    const memberId = `member--member--deployable--member--clusters--${clusterInId}--${appName}--${type}--${deployableNamespace}--${deployableName}`

    // Create raw resource object with metadata
    const raw: any = {
      metadata: {
        name: deployableName,
        namespace: deployableNamespace,
      },
      ...typedDeployable,
    }

    // Construct API version from group and version
    let apiVersion: string | null = null
    if (version) {
      apiVersion = group ? `${group}/${version}` : version
    }
    if (apiVersion) {
      raw.apiVersion = apiVersion
    }

    const nodeClusters = parentClusterNames

    // Create deployable resource node
    let deployableObj: TopologyNode = {
      name: deployableName,
      namespace: deployableNamespace,
      type,
      id: memberId,
      uid: memberId,
      specs: {
        isDesign: false,
        raw,
        clustersNames: nodeClusters,
        parent: {
          clusterId: parentId,
        },
        resources: deployableResources || [deployable as unknown as ResourceItem],
        resourceCount: resourceCount || nodeClusters.length,
      },
    }

    // Add deployable node and link to parent
    deployableObj = addTopologyNode(parentId, deployableObj, activeTypes, links, nodes)

    // Create replica child nodes (for Deployments, ReplicaSets, etc.)
    const template = { metadata: {} }
    createReplicaChild(deployableObj, parentClusterNames || [], template, activeTypes, links, nodes)

    // Create controller revision child nodes (for DaemonSets, StatefulSets)
    createControllerRevisionChild(
      deployableObj,
      parentClusterNames || [],
      activeTypes,
      links,
      nodes,
      vmControllerRevisions
    )

    // Create data volume child nodes (for KubeVirt)
    createDataVolumeChild(deployableObj, parentClusterNames || [], activeTypes, links, nodes)

    // Create virtual machine instance child nodes (for KubeVirt)
    createVirtualMachineInstance(deployableObj, parentClusterNames || [], activeTypes, links, nodes)
  })
}

/**
 * Opens the Argo CD editor for a specific application
 * Handles both local hub cluster and remote managed cluster scenarios
 *
 * @param cluster - Target cluster name
 * @param namespace - Application namespace
 * @param name - Application name
 * @param toggleLoading - Function to toggle loading state
 * @param t - Translation function
 * @param hubClusterName - Hub cluster name
 */
export const openArgoCDURL = (
  cluster: string,
  namespace: string,
  name: string,
  toggleLoading: () => void,
  t: TFunction,
  hubClusterName: string,
  targetPath?: string
): void => {
  if (cluster === hubClusterName) {
    // Handle local hub cluster
    toggleLoading()
    void getArgoRoute(name, namespace, cluster, undefined, hubClusterName, targetPath)
    toggleLoading()
  } else {
    // Handle remote managed cluster
    toggleLoading()
    void getArgoRouteFromSearch(name, namespace, cluster, t, hubClusterName, targetPath)
    toggleLoading()
  }
}

/**
 * Retrieves Argo CD route information and opens the editor
 * Supports both direct API calls for hub cluster and ManagedClusterView for remote clusters
 *
 * @param appName - Application name
 * @param appNamespace - Application namespace
 * @param cluster - Target cluster name
 * @param managedclusterviewdata - Optional ManagedClusterView data for remote clusters
 * @param hubClusterName - Hub cluster name
 */
const getArgoRoute = async (
  appName: string,
  appNamespace: string,
  cluster: string,
  managedclusterviewdata: ManagedClusterViewData | undefined,
  hubClusterName: string,
  targetPath?: string
): Promise<void> => {
  let routes: any[]
  let argoRoute: RouteObject | undefined

  // Handle hub cluster - direct API call
  if (cluster === hubClusterName) {
    try {
      routes = await listNamespacedResources({
        apiVersion: 'route.openshift.io/v1',
        kind: 'Route',
        metadata: { namespace: appNamespace },
      }).promise
    } catch (err) {
      console.error('Error listing resource:', err)
      return
    }

    if (routes && routes.length > 0) {
      // Filter routes to find Argo CD server routes
      const routeObjs = routes.filter(
        (route: any) =>
          (route.metadata?.labels?.['app.kubernetes.io/part-of'] ?? '') === 'argocd' &&
          (route.metadata?.labels?.['app.kubernetes.io/name'] ?? '').endsWith('-server') &&
          !(route.metadata?.name ?? '').toLowerCase().includes('grafana') &&
          !(route.metadata?.name ?? '').toLowerCase().includes('prometheus')
      )

      argoRoute = routeObjs[0]

      // Prefer routes with 'server' in the name if multiple routes exist
      if (routeObjs.length > 1) {
        const serverRoute = routeObjs.find((route: any) =>
          (route.metadata?.name ?? '').toLowerCase().includes('server')
        )
        if (serverRoute) {
          argoRoute = serverRoute
        }
      }

      if (argoRoute) {
        openArgoWindow(argoRoute, appName, targetPath)
      }
    }
  } else {
    // Handle remote cluster using ManagedClusterView
    if (!managedclusterviewdata) return

    const { cluster: clusterName, kind, apiVersion, name, namespace } = managedclusterviewdata
    fleetResourceRequest('GET', clusterName, {
      apiVersion,
      kind,
      name,
      namespace,
    })
      .then((res: any) => {
        if ('errorMessage' in res) {
          // Handle error case - could add error handling here
        } else {
          openArgoWindow(res, appName, targetPath)
        }
      })
      .catch((err) => {
        console.error('Error getting resource: ', err)
      })
  }
}

/**
 * Opens a route URL in a new browser window
 * Handles both hub cluster direct access and remote cluster ManagedClusterView access
 *
 * @param routeObject - Route object containing metadata and cluster information
 * @param toggleLoading - Function to toggle loading state
 * @param hubClusterName - Hub cluster name
 */
export const openRouteURL = (
  routeObject: {
    name?: string
    namespace?: string
    cluster?: string
    kind?: string
    apigroup?: string
    apiversion?: string
  },
  toggleLoading: () => void,
  hubClusterName: string
): void => {
  const name = routeObject.name ?? ''
  const namespace = routeObject.namespace ?? ''
  const cluster = routeObject.cluster ?? ''
  const kind = routeObject.kind ?? ''
  const apigroup = routeObject.apigroup ?? ''
  const apiversion = routeObject.apiversion ?? ''
  const apiVersion = `${apigroup}/${apiversion}`

  toggleLoading()

  if (cluster === hubClusterName) {
    // Handle hub cluster - direct API access
    const route = getResource({ apiVersion, kind, metadata: { namespace, name } }).promise
    route
      .then((result: RouteObject) => {
        toggleLoading()
        openRouteURLWindow(result)
      })
      .catch((err: any) => {
        toggleLoading()
        console.error('Error getting resource: ', err)
      })
  } else {
    // Handle remote cluster using ManagedClusterView
    fleetResourceRequest('GET', cluster, {
      apiVersion,
      kind,
      name,
      namespace,
    })
      .then((res: any) => {
        if ('errorMessage' in res) {
          // Handle error case - could add error handling here
        } else {
          openRouteURLWindow(res)
        }
      })
      .catch((err) => {
        toggleLoading()
        console.error('Error getting resource: ', err)
      })
  }
}

/**
 * Searches for Argo CD routes using the search API
 * Used when accessing Argo CD on remote managed clusters
 *
 * @param appName - Application name
 * @param appNamespace - Application namespace
 * @param cluster - Target cluster name
 * @param t - Translation function
 * @param hubClusterName - Hub cluster name
 */
const getArgoRouteFromSearch = async (
  appName: string,
  appNamespace: string,
  cluster: string,
  t: TFunction,
  hubClusterName: string,
  targetPath?: string
): Promise<void> => {
  // Build search query for Argo CD routes
  const query: SearchQuery = convertStringToQuery(
    `kind:Route namespace:${appNamespace} cluster:${cluster} label:app.kubernetes.io/part-of=argocd`
  )

  try {
    const result = await searchClient.query({
      query: SearchResultItemsAndRelatedItemsDocument,
      variables: {
        input: [{ ...query }],
        limit: 1000,
      },
      fetchPolicy: 'network-only',
    })

    if (result.errors) {
      console.log(`Error: ${result.errors[0].message}`)
      return
    }

    const searchResult = result.data?.searchResult ?? []
    if (searchResult.length > 0) {
      let route: any = null

      // Filter out Grafana and Prometheus routes
      const routes = (searchResult[0]?.items ?? []).filter(
        (routeObj: any) =>
          !(routeObj.name ?? '').toLowerCase().includes('grafana') &&
          !(routeObj.name ?? '').toLowerCase().includes('prometheus')
      )

      if (routes.length > 0) {
        // Prefer routes with 'server' in the name
        const serverRoute = routes.find((routeObj: any) => (routeObj.name ?? '').toLowerCase().includes('server'))
        if (serverRoute) {
          route = serverRoute
        } else {
          route = routes[0]
        }
      }

      if (!route) {
        const errMsg = t('No Argo route found for namespace {0} on cluster {1}', { 0: appNamespace, 1: cluster })
        console.log(errMsg)
        return
      }

      // Use the found route to get the actual route resource
      await getArgoRoute(
        appName,
        appNamespace,
        cluster,
        {
          cluster,
          name: route.name,
          namespace: route.namespace,
          kind: 'Route',
          apiVersion: 'route.openshift.io/v1',
        },
        hubClusterName,
        targetPath
      )
    }
  } catch (error) {
    console.error('Error searching for Argo route:', error)
  }
}

/**
 * Opens the Argo CD editor in a new browser window
 * Constructs the URL from the route specification
 *
 * @param route - Route object containing host and TLS information
 * @param appName - Application name to navigate to
 */
const openArgoWindow = (route: RouteObject, appName: string, targetPath?: string): void => {
  const hostName = route.spec?.host ?? 'unknown'
  const transport = route.spec?.tls ? 'https' : 'http'
  const url = targetPath
    ? `${transport}://${hostName}${targetPath}`
    : `${transport}://${hostName}/applications/${appName}`
  window.open(url, '_blank')
}

/**
 * Opens a route URL in a new browser window
 * Constructs the URL from the route specification
 *
 * @param route - Route object containing host and TLS information
 */
const openRouteURLWindow = (route: RouteObject): void => {
  const hostName = route.spec?.host ?? 'unknown'
  const transport = route.spec?.tls ? 'https' : 'http'
  const routeURL = `${transport}://${hostName}`
  window.open(`${routeURL}`, '_blank')
}
