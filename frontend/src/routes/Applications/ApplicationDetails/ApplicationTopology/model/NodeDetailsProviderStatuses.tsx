/* Copyright Contributors to the Open Cluster Management project */

import type { TFunction } from 'i18next'
import AcmTimestamp from '../../../../../lib/AcmTimestamp'
import { ArgoApplication } from '../../../../../resources'
import { showAnsibleJobDetails } from '../helpers/ansible-task'
import { addDetails, addNodeServiceLocation, addOCPRouteLocation, createEditLink } from '../helpers/diagram-helpers'
import {
  getActiveFilterCodes,
  getClusterName,
  getTargetNsForNode,
  isDeployableResource,
  nodeMustHavePods,
  showMissingClusterDetails,
} from '../helpers/diagram-helpers-utils'
import type {
  ActiveFilters,
  ArgoApp,
  ArgoHealthStatus,
  ClusterInfo,
  DetailItem,
  PodInfo,
  ResourceItem,
  StateNames,
  StatusType,
  TopologyNodeWithStatus,
} from '../types'
import { safeGet } from '../utils'
import {
  apiVersionPath,
  argoAppHealthyStatus,
  argoAppProgressingStatus,
  argoAppUnknownStatus,
  checkmarkCode,
  checkmarkStatus,
  failureCode,
  failureStatus,
  getOnlineClusters,
  metadataName,
  pendingCode,
  pendingStatus,
  resErrorStates,
  showResourceYaml,
  warningCode,
  warningStatus,
} from './computeStatuses'

const specIsDesign = 'specs.isDesign'

///////////////////////////////////////////////////////////
//////////////////// NON-POD RESOURCES /////////////////////////
///////////////////////////////////////////////////////////
/**
 * Shows resource deployment status on remote clusters for resources
 * that don't produce pods (e.g., ConfigMaps, Secrets, Services).
 *
 * @param node - The resource node
 * @param details - Array to add detail items to
 * @param activeFilters - Active status filters
 * @param t - Translation function
 * @param hubClusterName - Name of the hub cluster
 * @returns Updated details array
 */

export const setResourceDeployStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  activeFilters: ActiveFilters,
  t: TFunction,
  hubClusterName: string
): DetailItem[] => {
  const { notDeployedStr, notDeployedNSStr, deployedStr, deployedNSStr, resNotDeployedStates, resSuccessStates } =
    getStateNames(t)
  const isDeployable = isDeployableResource(node)
  const isDesign = safeGet(node, specIsDesign, false)
  const { resourceStatuses = new Set() } = activeFilters
  const activeFilterCodes = getActiveFilterCodes(resourceStatuses)

  // Skip resources with pods or certain design-time resources
  if (
    nodeMustHavePods(node) ||
    (!isDeployable &&
      [
        'application',
        'applicationset',
        'placements',
        'placement',
        'placementDecision',
        'cluster',
        'ocpapplication',
        'fluxapplication',
      ].includes(node.type) &&
      isDesign)
  ) {
    return details
  }

  const nodeId = safeGet(node, 'id', '')
  const nodeType = safeGet<string>(node, 'type', '')
  const name = safeGet(node, 'name', '')
  const namespace = safeGet(node, 'namespace', '')
  const cluster = safeGet(node, 'cluster', '')

  const isHookNode = safeGet(node, 'specs.raw.hookType')
  const clusterNames = isHookNode
    ? [hubClusterName]
    : cluster
      ? [cluster]
      : getClusterName(nodeId, node, true, hubClusterName).split(',')
  const resourceMap = safeGet(node, `specs.${node.type}Model`, {})
  const onlineClusters = getOnlineClusters(node, hubClusterName)

  // Handle Ansible job hooks specially
  if (nodeType === 'ansiblejob' && isHookNode) {
    showAnsibleJobDetails(node, details, t)

    if (!safeGet(node, 'specs.raw.spec') || Object.keys(resourceMap).length === 0) {
      const res = {
        name: name,
        namespace: namespace,
        cluster: hubClusterName,
        kind: 'ansiblejob',
        apigroup: 'tower.ansible.com',
        apiversion: 'v1alpha1',
      }
      details.push({
        type: 'spacer',
      })
      details.push({
        type: 'link',
        value: {
          label: t('View resource YAML'),
          data: {
            action: showResourceYaml,
            cluster: res.cluster,
            editLink: createEditLink(res, hubClusterName),
          },
        },
        indent: true,
      })
      return details // No other status info available
    }
  } else {
    details.push({
      type: 'spacer',
    })
    details.push({
      type: 'label',
      labelValue: t('Cluster deploy status'),
    })
  }

  // Process each cluster
  clusterNames.forEach((clusterName) => {
    details.push({
      type: 'spacer',
    })
    clusterName = clusterName.trim()

    if (!onlineClusters.includes(clusterName)) {
      // Offline cluster or unmappable Argo destination server
      return showMissingClusterDetails(clusterName, node, details, t)
    }

    details.push({
      labelValue: t('Cluster name'),
      value: clusterName,
    })

    const resourcesForCluster = Object.values(resourceMap)
      .flat()
      .filter((obj: any) => safeGet(obj, 'cluster', '') === clusterName)
    const resourceNSString = !safeGet(node, 'namespace') ? 'name' : 'namespace'

    // Get cluster target namespaces
    const targetNSList = getTargetNsForNode(node, resourcesForCluster as ResourceItem[], clusterName, '*')

    targetNSList.forEach((targetNS) => {
      let res = resourcesForCluster.find((obj: any) => safeGet(obj, resourceNSString, '') === targetNS)

      if (node.type !== 'ansiblejob' || !isHookNode) {
        // Process regular resources (not ansible hooks)
        const deployedKey = res
          ? node.type === 'namespace'
            ? deployedNSStr
            : safeGet(res, 'status', deployedStr)
          : node.type === 'namespace'
            ? notDeployedNSStr
            : notDeployedStr
        const deployedKeyLower = deployedKey.toLowerCase()
        const statusStr: StatusType = resSuccessStates.includes(deployedKeyLower)
          ? checkmarkStatus
          : resNotDeployedStates.includes(deployedKeyLower)
            ? pendingStatus
            : resErrorStates.includes(deployedKeyLower as (typeof resErrorStates)[number])
              ? failureStatus
              : warningStatus

        let addItemToDetails = false
        if (resourceStatuses.size > 0) {
          if (
            (statusStr === checkmarkStatus && activeFilterCodes.has(checkmarkCode)) ||
            (statusStr === pendingStatus && (activeFilterCodes.has(pendingCode) || activeFilterCodes.has(warningCode)))
          ) {
            addItemToDetails = true
          }
        } else {
          addItemToDetails = true
        }

        if (addItemToDetails) {
          details.push({
            labelValue: targetNS,
            value: `${deployedKey}${res && typeof res === 'object' && 'desired' in res ? '  ' + (res as any).resStatus : ''}`,
            status: statusStr,
          })
        } else {
          res = null
        }
      }

      if (res) {
        // Add OpenShift route location info
        addOCPRouteLocation(node, clusterName, targetNS, details, t)

        // Add service location info
        addNodeServiceLocation(node, clusterName, targetNS, details, t)

        // Add apiversion if not present
        if (typeof res === 'object' && res !== null && !('apiversion' in res)) {
          Object.assign(res, { apiversion: safeGet(node, apiVersionPath) })
        }

        details.push({
          type: 'link',
          value: {
            label: t('View resource YAML'),
            data: {
              action: showResourceYaml,
              cluster:
                res && typeof res === 'object' && res !== null && 'cluster' in res
                  ? (res as Record<string, unknown>).cluster
                  : undefined,
              editLink: createEditLink(res as Record<string, unknown>, hubClusterName),
            },
          },
          indent: true,
        })
      }
    })
  })

  details.push({
    type: 'spacer',
  })

  return details
} ///////////////////////////////////////////////////////////
//////////////////// POD RESOURCES /////////////////////////
///////////////////////////////////////////////////////////
/**
 * Shows resource deployment status for resources that produce pods,
 * including detailed pod information per cluster.
 *
 * @param node - The node with pod resources
 * @param details - Array to add detail items to
 * @param activeFilters - Active status filters
 * @param t - Translation function
 * @param hubClusterName - Name of the hub cluster
 * @returns Updated details array
 */

export const setPodDeployStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  activeFilters: ActiveFilters,
  t: TFunction,
  hubClusterName: string
): DetailItem[] => {
  const { notDeployedStr } = getStateNames(t)
  const { resourceStatuses = new Set() } = activeFilters
  const activeFilterCodes = getActiveFilterCodes(resourceStatuses)

  if (!nodeMustHavePods(node)) {
    return details // Process only resources with pods
  }

  const podModel = safeGet(node, 'specs.podModel', [])
  const podObjects = Object.values(podModel).flat() as PodInfo[]
  const podDataPerCluster: Record<string, DetailItem[]> = {} // Pod details list for each cluster

  const clusterNames = getClusterName(node.id, node, true, hubClusterName).split(',')
  clusterNames.forEach((clusterName) => {
    podDataPerCluster[clusterName] = []
  })

  let addedDetails = false

  // Process each pod
  podObjects.forEach((pod: PodInfo) => {
    const { status, restarts, hostIP, podIP, startedAt, cluster } = pod
    const podError = [
      'Error',
      'Failed',
      'Terminating',
      'ImagePullBackOff',
      'CrashLoopBackOff',
      'RunContainerError',
    ].includes(status || '')
    const podWarning = ['Pending', 'Creating', 'Terminating'].includes(status || '')
    const clusterDetails = podDataPerCluster[cluster || '']

    if (clusterDetails) {
      addedDetails = true
      const statusStr: StatusType = podError ? failureStatus : podWarning ? warningStatus : checkmarkStatus

      let addPodDetails = false
      if (resourceStatuses.size > 0) {
        if (
          (statusStr === failureStatus && activeFilterCodes.has(failureCode)) ||
          (statusStr === warningStatus && activeFilterCodes.has(warningCode)) ||
          (statusStr === checkmarkStatus && activeFilterCodes.has(checkmarkCode))
        ) {
          addPodDetails = true
        }
      } else {
        addPodDetails = true
      }

      if (addPodDetails) {
        addDetails(clusterDetails, [
          {
            labelValue: t('Pod'),
            value: pod.name,
          },
          {
            labelValue: t('Namespace'),
            value: pod.namespace,
          },
          {
            labelValue: t('Status'),
            value: status,
            status: statusStr,
          },
        ])

        addDetails(clusterDetails, [
          {
            labelValue: t('Restarts'),
            value: `${restarts}`,
          },
          {
            labelValue: t('Host and Pod IP'),
            value: `${hostIP}, ${podIP}`,
          },
          {
            labelValue: t('Created'),
            value: <AcmTimestamp timestamp={startedAt} />,
          },
        ])

        clusterDetails.push({
          type: 'spacer',
        })
      }
    }
  })

  // Show "not deployed" message if no pod details were added
  if (!addedDetails && node.type !== 'pod') {
    details.push({
      type: 'spacer',
    })
    details.push({
      type: 'label',
      labelValue: t('Cluster deploy status for pods'),
    })
    clusterNames.forEach((clusterName) => {
      details.push({ labelValue: 'Cluster name', value: clusterName })
      details.push({ labelValue: 'default', status: 'pending', value: notDeployedStr })
      details.push({
        type: 'spacer',
      })
    })
  }

  // Add pod details for each cluster
  clusterNames.forEach((clusterName) => {
    clusterName = clusterName.trim()
    const clusterDetails = podDataPerCluster[clusterName]

    if (clusterDetails && clusterDetails.length > 0) {
      details.push({
        type: 'spacer',
      })

      details.push({
        type: 'label',
        labelValue: t('Pod details for {{0}}', { 0: clusterName }),
      })

      clusterDetails.forEach((podDetail) => {
        details.push(podDetail)
      })
    }
  })

  return details
} ///////////////////////////////////////////////////////////////////////////////////////
////////////////////////  SET STATUS IN DETAILS TAB ///////////////////////////////////
//////////////////////////////////////////////////////////////////////////////////////
///////////////////////////////////////////////////////////
//////////////////// APPLICATION /////////////////////////
///////////////////////////////////////////////////////////
/**
 * Sets deployment status details for Argo CD applications and ApplicationSets.
 *
 * @param node - The application node
 * @param details - Array to add detail items to
 * @param t - Translation function
 * @param hubClusterName - Name of the hub cluster
 * @returns Updated details array
 */

export const setApplicationDeployStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  t: TFunction,
  hubClusterName: string
): DetailItem[] => {
  const isDesign = safeGet<boolean>(node, 'specs.isDesign', false)
  if ((node.type !== 'application' || !isDesign) && (node.type !== 'applicationset' || !isDesign)) {
    return details
  }

  const apiVersion = safeGet<string>(node, apiVersionPath, '')
  if (node.type === 'applicationset') {
    setAppSetDeployStatus(node, details, t, hubClusterName)
  } else if (apiVersion && apiVersion.indexOf('argoproj.io') > -1) {
    setArgoApplicationDeployStatus(node, details, t)
  }

  return details
}
///////////////////////////////////////////////////////////
//////////////////// CLUSTER /////////////////////////
///////////////////////////////////////////////////////////
/**
 * Sets cluster status details showing all clusters associated with a node
 * and any clusters not selected by placement data.
 *
 * @param node - The cluster node
 * @param details - Array to add detail items to
 * @param t - Translation function
 * @param hubClusterName - Name of the hub cluster
 * @returns Updated details array
 */

export const setClusterStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  t: TFunction,
  hubClusterName: string
): DetailItem[] => {
  const { id } = node
  const specs = safeGet(node, 'specs', {})
  const {
    cluster,
    targetNamespaces = {},
    clusters = [],
    appClusters = [],
    clustersNames = [],
    searchClusters = [],
  } = specs as {
    cluster?: ClusterInfo
    targetNamespaces?: Record<string, unknown>
    clusters?: ClusterInfo[]
    appClusters?: string[]
    clustersNames?: string[]
    searchClusters?: ClusterInfo[]
  }

  const clusterArr = cluster ? [cluster] : clusters
  const appClustersList = appClusters.length > 0 ? appClusters : Object.keys(targetNamespaces)

  const searchClusterArr = Array.isArray(searchClusters) ? searchClusters.filter(Boolean) : []
  if (searchClusterArr.length > 0) {
    clusterArr.forEach((cls) => {
      if (!cls.consoleURL) {
        const clsName = cls.name || cls.metadata?.name || ''
        const match = searchClusterArr.find(
          (sc) => typeof sc === 'object' && (sc.name === clsName || sc.metadata?.name === clsName)
        )
        if (match?.consoleURL) {
          cls.consoleURL = match.consoleURL
        }
      }
    })
  }

  // Add Argo app clusters not covered by deployed resource clusters
  appClustersList.forEach((appCls: string) => {
    if (clusters.findIndex((obj: any) => safeGet(obj, 'name') === appCls) === -1) {
      const searchMatch = searchClusterArr.find(
        (sc) => typeof sc === 'object' && (sc.name === appCls || sc.metadata?.name === appCls)
      )
      clusterArr.push({
        name: appCls,
        _clusterNamespace: appCls === hubClusterName ? appCls : '_',
        status: appCls === hubClusterName ? 'ok' : '',
        consoleURL: searchMatch?.consoleURL,
      })
    }
  })

  // Find zombie clusters discovered by search but not selected by placement
  const zombieClusters: string[] = []
  clustersNames.forEach((searchCls: string) => {
    if (
      !clusters.find((prCls: any) => {
        if (prCls.metadata) {
          return prCls.metadata.name === searchCls
        }
        return prCls.name === searchCls
      })
    ) {
      zombieClusters.push(searchCls)
    }
  })

  details.push({
    type: 'label',
    labelValue: `${t('Clusters')} (${clusterArr.length})`,
  })

  details.push({
    type: 'clusterdetailcombobox',
    comboboxdata: {
      clusterList: clusterArr,
      clusterID: id,
    },
  })

  // Show clusters not selected by placement
  if (zombieClusters.length > 0) {
    details.push({
      type: 'spacer',
    })
    details.push({
      type: 'label',
      labelValue: `${t('Not selected by placement')} (${zombieClusters.length})`,
    })
    zombieClusters.forEach((cls) => {
      details.push({
        labelValue: t('Cluster name'),
        value: cls,
      })
    })
  }

  return details
}
/**
 * Sets deployment status details for placement nodes.
 *
 * @param node - The placement node
 * @param details - Array to add detail items to
 * @param t - Translation function
 */

export const setPlacementDeployStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  t: TFunction
): DetailItem[] => {
  if ((node.type !== 'placement' && node.type !== 'placementDecision') || !node.isPlacement) {
    return details
  }

  const placementStatus = safeGet(node, 'specs.raw.status') as { numberOfSelectedClusters?: number } | undefined
  if (placementStatus) {
    if (placementStatus.numberOfSelectedClusters === 0) {
      details.push({
        labelValue: t('Error'),
        value: t(
          'This Placement does not match any remote clusters. Make sure the requiredClusterSelector property is valid and match your clusters.'
        ),
        status: failureStatus,
      })
    }
  } else {
    details.push({
      labelValue: t('Error'),
      value: t(
        'This Placement does not have any status. Make sure the ManagedClusterSetBinding is created for the target namespace.'
      ),
      status: failureStatus,
    })
  }
  return details
}
///////////////////////////////////////////////////////////
//////////////////// ARGO APPLICATION /////////////////////////
///////////////////////////////////////////////////////////
/**
 * Sets deployment status details for Argo CD applications.
 *
 * @param node - The Argo application node
 * @param details - Array to add detail items to
 * @param t - Translation function
 */

export const setArgoApplicationDeployStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  t: TFunction
): void => {
  const relatedArgoApps = safeGet<ArgoApp[]>(node, 'specs.relatedApps', [])
  if (relatedArgoApps.length === 0) {
    return // Search is not available
  }

  // Show error if app is not healthy
  const appHealth = safeGet(node, 'specs.raw.status.health.status')
  const appStatusConditions = safeGet(node, 'specs.raw.status.conditions')

  if ((appHealth === 'Unknown' || appHealth === 'Degraded' || appHealth === 'Missing') && appStatusConditions) {
    details.push({
      labelValue: t('Health status'),
      value: t(
        'The health status for application {{0}} is {{1}}. Use the Launch Argo editor action below to view the application details.',
        { 0: safeGet(node, 'name', ''), 1: appHealth }
      ),
      status: failureStatus,
    })
  }

  // Related Argo apps section
  details.push({
    type: 'label',
    labelValue: t('Related applications ({{0}})', { 0: relatedArgoApps.length }),
  })

  details.push({
    type: 'spacer',
  })

  // Sort and display related Argo apps
  const sortedRelatedArgoApps = relatedArgoApps.sort((a, b) =>
    (safeGet(a, 'name', '') as string).toLowerCase().localeCompare((safeGet(b, 'name', '') as string).toLowerCase())
  )
  details.push({
    type: 'relatedargoappdetails',
    relatedargoappsdata: {
      argoAppList: sortedRelatedArgoApps as ArgoApp[],
    },
  })
}

/**
 * Sets deployment status details for ApplicationSet nodes.
 *
 * @param node - The ApplicationSet node
 * @param details - Array to add detail items to
 * @param t - Translation function
 * @param hubClusterName - Name of the hub cluster
 */

export const setAppSetDeployStatus = (
  node: TopologyNodeWithStatus,
  details: DetailItem[],
  t: TFunction,
  hubClusterName: string
): void => {
  const isPlacementFound = safeGet(node, 'isPlacementFound')
  if (!isPlacementFound) {
    details.push({
      labelValue: t('Error'),
      value: t(
        'The placement referenced in the ApplicationSet is not found. Make sure the placement is configured properly.'
      ),
      status: failureStatus,
    })
    return
  }

  const appSetApps = safeGet(node, 'specs.appSetApps', []) as ArgoApplication[]
  const isArgoCDPullModelTargetLocalCluster = safeGet(node, 'isArgoCDPullModelTargetLocalCluster')

  if (appSetApps.length === 0) {
    if (isArgoCDPullModelTargetLocalCluster) {
      details.push({
        labelValue: t('Error'),
        value: t(
          'The ArgoCD pull model does not support the hub cluster as a destination cluster. Filter out the hub cluster from the placement resource.'
        ),
        status: failureStatus,
      })
      return
    }

    details.push({
      labelValue: t('Error'),
      value: t(
        'There are no Argo applications created. Check the following resources and make sure they are configured properly: applicationset placement, gitopscluster, gitopscluster placement, managedclusterset. Also make sure the ApplicationSet feature is enabled if GitOps is deployed to a namespace other than openshift-gitops.'
      ),
      status: failureStatus,
    })
    return
  } else {
    if (isArgoCDPullModelTargetLocalCluster) {
      details.push({
        labelValue: t('Warning'),
        value: t(
          'The ArgoCD pull model does not support the hub cluster as a destination cluster. Filter out the hub cluster from the placement resource.'
        ),
        status: warningStatus,
      })
      details.push({
        type: 'spacer',
      })
    }
  }

  details.push({
    type: 'label',
    labelValue: t('Application deploy status'),
  })
  details.push({
    type: 'spacer',
  })

  // Display status for each ApplicationSet app
  appSetApps.forEach((argoApp: ArgoApplication) => {
    const appHealth = safeGet(argoApp, 'status.health.status', '') as ArgoHealthStatus
    const appSync = safeGet(argoApp, 'status.sync.status', '')
    const appName = safeGet(argoApp, metadataName, '') as string
    const appNamespace = safeGet(argoApp, 'metadata.namespace')
    const appStatusConditions = safeGet(argoApp, 'status.conditions', []) as Array<{ type: string; message: string }>

    details.push({
      labelValue: appName,
      value: appHealth,
    })
    details.push({
      labelValue: t('Sync status'),
      value: appSync,
    })

    appStatusConditions.forEach((condition: any) => {
      details.push({
        labelValue: condition.type,
        value: condition.message,
        status: failureStatus,
      })
    })

    details.push({
      type: 'link',
      value: {
        label: t('Launch Argo editor'),
        id: `argoapp-${appName}`,
        data: {
          action: 'open_argo_editor',
          name: appName,
          namespace: appNamespace,
          cluster: hubClusterName,
        },
      },
    })
    details.push({
      type: 'spacer',
    })
  })
}

/**
 * Gets the appropriate status type for an Argo application health status.
 *
 * @param healthStatus - The Argo health status
 * @returns The corresponding status type
 */

export const getStatusForArgoApp = (healthStatus: ArgoHealthStatus): StatusType => {
  if (healthStatus === argoAppHealthyStatus) {
    return checkmarkStatus
  }
  if (healthStatus === argoAppProgressingStatus) {
    return pendingStatus
  }
  if (healthStatus === argoAppUnknownStatus) {
    return failureStatus
  }
  return warningStatus
}

/**
 * Gets localized state names for resource deployment status.
 *
 * @param t - Translation function
 * @returns Object containing localized state names and arrays
 */

export const getStateNames = (t: TFunction): StateNames => {
  const notDeployedStr = t('Not Deployed')
  const notDeployedNSStr = t('Not Created')
  const deployedStr = t('Deployed')
  const deployedNSStr = t('Created')
  const resNotDeployedStates = [notDeployedStr.toLowerCase(), notDeployedNSStr.toLowerCase()]
  const resSuccessStates = [
    'run',
    'bound',
    deployedStr.toLowerCase(),
    deployedNSStr.toLowerCase(),
    'propagated',
    'healthy',
    'active',
    'available',
    'running',
  ]
  return { notDeployedStr, notDeployedNSStr, deployedStr, deployedNSStr, resNotDeployedStates, resSuccessStates }
}
