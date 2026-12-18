/* Copyright Contributors to the Open Cluster Management project */

import type { TFunction } from 'i18next'
import _ from 'lodash'
import queryString from 'query-string'
import { generatePath, Link } from 'react-router'
import { NavigationPath } from '../../../NavigationPath'
import {
  ApplicationSet,
  ApplicationSetApiVersion,
  ApplicationSetKind,
  ArgoApplication,
  ArgoApplicationApiVersion,
  ArgoApplicationKind,
  CronJobKind,
  DaemonSetKind,
  DeploymentConfigKind,
  DeploymentKind,
  IResource,
  IResourceDefinition,
  JobKind,
  StatefulSetKind,
} from '../../../resources'
import { Cluster } from '../../../resources/utils'
import { getArgoDestinationCluster } from '../ApplicationDetails/ApplicationTopology/model/topologyArgo'
import AcmTimestamp from '../../../lib/AcmTimestamp'
import { APPLICATION_SET_GITOPS_MODEL_ANNOTATION } from '~/resources/application-set'

export const APPLICATION_SOURCE_TYPES = ['git', 'helmrepo']

export function isArgoApp(item: IResource) {
  return item.apiVersion === ArgoApplicationApiVersion && item.kind === ArgoApplicationKind
}

export function isResourceTypeOf(resource: IResource, resourceType: IResourceDefinition | IResourceDefinition[]) {
  if (Array.isArray(resourceType)) {
    let isTypeOf = false
    resourceType.forEach((rt) => {
      if (rt.apiVersion === resource.apiVersion && rt.kind === resource.kind) {
        isTypeOf = true
      }
    })
    return isTypeOf
  } else {
    return resource.apiVersion === resourceType.apiVersion && resource.kind === resourceType.kind
  }
}

export type ClusterCount = {
  remoteCount: number
  localPlacement: boolean
}

export const getArgoClusterList = (
  resources: ArgoApplication[],
  localCluster: Cluster | undefined,
  managedClusters: Cluster[]
) => {
  const clusterSet = new Set<string>()

  resources.forEach((resource) => {
    const isRemoteArgoApp = resource.status?.cluster ? true : false

    if (
      (resource.spec.destination?.name === 'in-cluster' ||
        resource.spec.destination?.name === localCluster?.name ||
        isLocalClusterURL(resource.spec.destination?.server || '', localCluster)) &&
      !isRemoteArgoApp
    ) {
      clusterSet.add(localCluster?.name ?? '')
    } else {
      if (isRemoteArgoApp) {
        clusterSet.add(
          getArgoDestinationCluster(
            resource.spec.destination,
            managedClusters,
            resource.status?.cluster ?? '',
            localCluster?.name ?? '',
            []
          )
        )
      } else {
        clusterSet.add(
          getArgoDestinationCluster(resource.spec.destination, managedClusters, undefined, localCluster?.name ?? '', [])
        )
      }
    }
  })

  return Array.from(clusterSet)
}

export const isArgoPullModel = (resource: ApplicationSet) => {
  if (_.get(resource, 'spec.template.metadata.annotations["apps.open-cluster-management.io/ocm-managed-cluster"]')) {
    return true
  }
  return false
}

export type ApplicationGitOpsModel = 'agent' | 'manifestwork'

export const getApplicationModel = (resource: IResource): ApplicationGitOpsModel | undefined => {
  if (resource.apiVersion !== ApplicationSetApiVersion || resource.kind !== ApplicationSetKind) return undefined
  const applicationSet = resource as ApplicationSet
  // Propagation metadata identifies existing ManifestWork applications even after the hub switches modes.
  if (isArgoPullModel(applicationSet)) return 'manifestwork'
  if (applicationSet.metadata?.annotations?.[APPLICATION_SET_GITOPS_MODEL_ANNOTATION] === 'agent') return 'agent'
  // Unannotated Agent and Push manifests can both use a CDR generator and a
  // named destination. That shape alone cannot identify a deployment model.
  return undefined
}

export const getClusterCount = (clusterList: string[], hubClusterName: string): ClusterCount => {
  const localPlacement = clusterList.includes(hubClusterName)
  return { localPlacement, remoteCount: clusterList.length - (localPlacement ? 1 : 0) }
}

// Check if server URL matches hub URL
function isLocalClusterURL(url: string, localCluster: Cluster | undefined) {
  if (url === 'https://kubernetes.default.svc') {
    return true
  }

  let argoServerURL
  const localClusterURL = new URL(
    localCluster ? _.get(localCluster, 'consoleURL', 'https://localhost') : 'https://localhost'
  )

  try {
    argoServerURL = new URL(url)
  } catch {
    return false
  }

  const hostnameWithOutAPI = argoServerURL.hostname.substring(argoServerURL.hostname.indexOf('api.') + 4)

  if (localClusterURL.host.indexOf(hostnameWithOutAPI) > -1) {
    return true
  }
  return false
}

export const normalizeRepoType = (type: string) => {
  const repoType = (type && type.toLowerCase()) || ''
  return repoType === 'github' ? 'git' : repoType
}

export const groupByRepoType = (repos: any) => _.groupBy(repos, (repo) => normalizeRepoType(repo.type))

export function isOCPAppResourceKind(kind: string) {
  const ocpAppResourceKinds = [
    CronJobKind,
    DaemonSetKind,
    DeploymentKind,
    DeploymentConfigKind,
    JobKind,
    StatefulSetKind,
  ]

  return ocpAppResourceKinds.includes(kind)
}

export function getClusterCountString(
  t: TFunction,
  clusterCount: ClusterCount,
  clusterList?: string[],
  resource?: IResource
) {
  if (resource && (isArgoApp(resource) || isOCPAppResourceKind(resource.kind))) {
    return clusterList?.length ? clusterList[0] : t('None')
  } else if (clusterList && clusterList.length === 1 && clusterList[0] === '-') {
    return t('None')
  } else if (clusterCount.remoteCount && clusterCount.localPlacement) {
    return t('{{remoteCount}} Remote, 1 Local', { remoteCount: clusterCount.remoteCount })
  } else if (clusterCount.remoteCount) {
    return t('{{remoteCount}} Remote', { remoteCount: clusterCount.remoteCount })
  } else if (clusterCount.localPlacement) {
    return t('Local')
  } else {
    return t('None')
  }
}

export function getClusterCountSearchLink(resource: IResource, clusterCount: ClusterCount, clusterList?: string[]) {
  if (isOCPAppResourceKind(resource.kind)) {
    const cluster = clusterList ? clusterList[0] : ''
    return generatePath(NavigationPath.clusterDetails, { name: cluster, namespace: cluster })
  }
  if (
    (isArgoApp(resource) && !clusterList?.length) ||
    (!clusterCount.remoteCount && !clusterCount.localPlacement) ||
    (clusterList && clusterList.length === 1 && clusterList[0] === '-')
  ) {
    return undefined
  }
  return getSearchLink({
    properties: {
      name: clusterList,
      kind: 'cluster',
    },
  })
}

export function getClusterCountField(
  clusterCount: ClusterCount,
  clusterCountString: string,
  clusterCountSearchLink?: string
) {
  return clusterCountSearchLink && clusterCount.remoteCount ? (
    <Link className="cluster-count-link" to={clusterCountSearchLink}>
      {clusterCountString}
    </Link>
  ) : (
    clusterCountString
  )
}

export function getResourceType(type: string, t: TFunction) {
  switch (type) {
    case 'github':
      return t('Git')
    case 'git':
      return t('Git')
    case 'helmrepo':
      return t('Helm')
    case 'namespace':
      return t('Namespace')
    case 'objectbucket':
      return t('Object storage')
    default:
      return '-'
  }
}

export const getResourceLabel = (type: string, count: number, t: TFunction) => {
  const label = getResourceType(type, t)
  const optionalCount = count > 1 ? ` (${count})` : ''
  return label + optionalCount
}

export const getResourceTimestamp = (item: IResource, timestampKey: string) => {
  const key = timestampKey ? timestampKey : 'created'
  const createdTime = _.get(item, key)
  return <AcmTimestamp timestamp={createdTime} />
}

export const getSearchLink = (params: any) => {
  const { properties, showRelated } = params
  const queryParams: { filters?: string; showrelated?: string } = {}
  let textSearch = ''

  _.entries(properties).forEach(([key, value]) => {
    if (value) {
      textSearch = `${textSearch}${textSearch ? ' ' : ''}${key}:${Array.isArray(value) ? value.join() : value}`
    }
  })

  if (textSearch) {
    queryParams.filters = `{"textsearch":"${textSearch}"}`
  }
  if (showRelated) {
    queryParams.showrelated = showRelated
  }
  const query = queryString.stringify(queryParams, { strict: true })
  const search = query ? `?${query}` : ''
  return `${NavigationPath.search}${search}`
}

export const getEditLink = (params: {
  properties: {
    name: string
    namespace: string
    kind: string
    apiversion: string
    cluster: string
  }
}) => {
  const {
    properties: { name, namespace, kind, apiversion, cluster },
  } = params
  return `${NavigationPath.resourceYAML}?${queryString.stringify({
    cluster,
    name,
    namespace,
    kind,
    apiversion,
  })}`
}
