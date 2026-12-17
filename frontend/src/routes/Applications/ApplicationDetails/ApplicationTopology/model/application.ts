/* Copyright Contributors to the Open Cluster Management project */

import { fetchAggregate, SupportedAggregate } from '../../../../../lib/useAggregates'
import {
  ApplicationSetApiVersion,
  ApplicationSetKind,
  ArgoApplicationApiVersion,
  ArgoApplicationKind,
  IAppSetData,
  IResource,
} from '../../../../../resources'
import { getResource } from '../../../../../resources/utils'
import { fleetResourceRequest } from '../../../../../resources/utils/fleet-resource-request'
import type { ApplicationModel, ManagedCluster } from '../types'
import { safeSet } from '../utils'
import { getArgoDestinationCluster } from './topologyArgo'
import { Service } from '../../../../../resources'

/**
 * Resolve an application model for Argo, ApplicationSet, OCP, or Flux app kinds.
 * The function inspects the requested apiVersion and returns a normalized ApplicationModel
 * used by Application Topology views.
 */
export const getApplication = async (
  namespace: string,
  name: string,
  backendUrl: string,
  cluster?: string,
  apiversion?: string,
  clusters?: ManagedCluster[],
  hubClusterName: string = 'local-cluster'
): Promise<ApplicationModel | undefined> => {
  // get application
  const apiVersion = apiversion || ''
  const isAppSet = apiVersion === 'applicationset.argoproj.io'
  const isArgoApp = apiVersion.indexOf('argoproj.io') > -1 && !isAppSet
  const isOCPApp = apiVersion === 'ocp'
  const isFluxApp = apiVersion === 'flux'
  let app: IResource | undefined

  const model: ApplicationModel = {
    name,
    namespace,
    app,
    isArgoApp,
    isAppSet,
    isOCPApp,
    isFluxApp,
  }

  ///////////////////////////////////////////
  //////// ARGO APP SET /////////////////////
  ///////////////////////////////////////////
  // appset data is in backend to prevent downloading lots of stuff
  // get argo app set
  if (!app && isAppSet) {
    // appset is not part of shared state
    app = {
      apiVersion: ApplicationSetApiVersion,
      kind: ApplicationSetKind,
      metadata: {
        name,
        namespace,
      },
    } as unknown as IResource
    // this stuff is from backend using polling (appsets too big)
    const appSetData: IAppSetData = await fetchAggregate(SupportedAggregate.appSetData, backendUrl, app)
    const appSetClusters = (appSetData?.clusterList ?? []).flatMap((clusterName: string) => {
      const c = (clusters ?? []).find((c) => c.name === clusterName)
      return c
        ? [
            {
              name: c.name,
              namespace: c.namespace,
              url: c.kubeApiServer,
              status: c.status,
              creationTimestamp: c.creationTimestamp,
            },
          ]
        : []
    })
    Object.assign(model as any, {
      ...appSetData,
      appSetClusters,
    })
    app = appSetData.appset as IResource
  }

  ///////////////////////////////////////////
  //////// ARGO APP (SINGLE) /////////////////////////
  ///////////////////////////////////////////
  if (!app && apiVersion === 'application.argoproj.io') {
    if (cluster) {
      // need to get resource using ManagedClusterView
      app = await getRemoteArgoApp(cluster, 'application', ArgoApplicationApiVersion, name, namespace)
      if (app) {
        safeSet(app as object, 'status.cluster', cluster)
      }
    } else {
      // get resource from local hub using kube
      app = (await getResource({
        apiVersion: ArgoApplicationApiVersion,
        kind: ArgoApplicationKind,
        metadata: {
          name,
          namespace,
        },
      }).promise) as IResource
    }
    ;(model as any).clusterList = [getArgoCluster(app as any, clusters ?? [], hubClusterName)]
  }

  ///////////////////////////////////////////
  //////// OCP APP ///////////////////////////
  ///////////////////////////////////////////
  if (!app && isOCPApp) {
    // accessed only by search api--just add enough details here to create a query
    const clusterInfo = findCluster(clusters ?? [], cluster, false)
    app = {
      apiVersion: 'ocp',
      kind: 'OCPApplication',
      metadata: {
        name,
        namespace,
      },
      cluster: clusterInfo,
    } as IResource
  }
  ///////////////////////////////////////////
  //////// FLUX APP //////////////////////////
  ///////////////////////////////////////////
  if (!app && isFluxApp) {
    // accessed only by search api--just add enough details here to create a query
    const clusterInfo = findCluster(clusters ?? [], cluster, false)
    app = {
      apiVersion: 'flux',
      kind: 'FluxApplication',
      metadata: {
        name,
        namespace,
      },
      cluster: clusterInfo,
    } as IResource
  }

  if (!app) {
    return undefined
  }

  ;(model as any).app = app
  ;(model as any).metadata = (app as any).metadata
  return model
}

/**
 * Find a managed cluster by name or by kubeApiServer URL.
 */
export const findCluster = (
  managedClusters: ManagedCluster[],
  searchValue: string | undefined,
  findByURL: boolean | undefined
): ManagedCluster | undefined => {
  for (let i = 0; i < managedClusters.length; i++) {
    if (!findByURL) {
      if (managedClusters[i].name === searchValue) {
        return managedClusters[i]
      }
    } else {
      const url = managedClusters[i].kubeApiServer
      if (url === searchValue) {
        return managedClusters[i]
      }
    }
  }

  return undefined
}

/**
 * Retrieve an Argo Application definition from a managed cluster via MCV.
 */
const getRemoteArgoApp = async (
  cluster: string,
  kind: string,
  apiVersion: string,
  name: string,
  namespace: string
): Promise<any> => {
  let response: any

  try {
    response = await fleetResourceRequest('GET', cluster, {
      apiVersion,
      kind,
      name,
      namespace,
    })
  } catch (err) {
    console.error('Error getting remote Argo app', err)
  }

  if (response) {
    return response
  }
}

function getArgoCluster(
  resource: IResource & { spec?: { destination?: { name?: string; server?: string } }; status?: { cluster?: string } },
  clusters: ManagedCluster[],
  hubClusterName: string
): string {
  if (resource.status?.cluster) {
    return resource.status.cluster
  }
  const destination = resource.spec?.destination
  if (
    destination?.name === 'in-cluster' ||
    destination?.name === hubClusterName ||
    destination?.server === 'https://kubernetes.default.svc'
  ) {
    return hubClusterName
  }
  return getArgoDestinationCluster(
    destination ?? { namespace: '' },
    clusters,
    resource.status?.cluster,
    hubClusterName,
    [] as Service[]
  )
}
export default getApplication
