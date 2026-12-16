/* Copyright Contributors to the Open Cluster Management project */

import { InfraEnvK8sResource } from '@openshift-assisted/ui-lib/cim'
import {
  ClusterClaimApiVersion,
  ClusterClaimKind,
  ClusterDeploymentApiVersion,
  ClusterDeploymentKind,
  HostedClusterApiVersion,
  HostedClusterKind,
  InfraEnvApiVersion,
  InfraEnvKind,
  IResource,
  ManagedClusterApiVersion,
  ManagedClusterKind,
  NamespaceApiVersion,
  NamespaceKind,
  NodePoolApiVersion,
  NodePoolKind,
  SecretApiVersion,
  SecretKind,
} from '../resources'
import {
  Cluster,
  deleteResource,
  getResource,
  listNamespacedResources,
  patchResource,
  ResourceError,
  ResourceErrorCode,
} from '../resources/utils'
import { STANDALONE_CLUSTER_NAMESPACE_LABEL } from './create-cluster'
import { clusterDestroyable } from '../routes/Infrastructure/Clusters/ManagedClusters/utils/cluster-actions'
import { deleteResources } from './delete-resources'
import { Provider } from '../ui-components'

const CAPOA_KUBEVIRT_PROVISIONER = 'capoa-kubevirt'
const CLUSTER_API_VERSION = 'cluster.x-k8s.io/v1beta2'
const CLUSTER_API_KIND = 'Cluster'

function isStandaloneCapoaCluster(cluster: Cluster) {
  return cluster.annotations?.['cluster.open-cluster-management.io/provisioner'] === CAPOA_KUBEVIRT_PROVISIONER
}

export function deleteCluster({
  cluster,
  ignoreClusterDeploymentNotFound,
  infraEnvs,
  deletePullSecret,
  preserveOnDelete,
}: {
  cluster: Cluster
  ignoreClusterDeploymentNotFound: boolean
  infraEnvs: InfraEnvK8sResource[]
  deletePullSecret: boolean
  preserveOnDelete?: boolean
}) {
  let resources: IResource[] = []

  const standaloneCapoa = clusterDestroyable(cluster) && isStandaloneCapoaCluster(cluster)
  if (clusterDestroyable(cluster)) {
    resources = !(cluster.isHypershift || cluster.isHostedCluster)
      ? [
          standaloneCapoa
            ? {
                apiVersion: CLUSTER_API_VERSION,
                kind: CLUSTER_API_KIND,
                metadata: { name: cluster.name!, namespace: cluster.namespace! },
              }
            : {
                apiVersion: ClusterDeploymentApiVersion,
                kind: ClusterDeploymentKind,
                metadata: { name: cluster.name!, namespace: cluster.namespace! },
              },
        ]
      : []
    if (cluster.isManaged) {
      resources.push({
        apiVersion: ManagedClusterApiVersion,
        kind: ManagedClusterKind,
        metadata: { name: cluster.name! },
      })
    }
    if (cluster.hive?.clusterClaimName) {
      resources.push({
        apiVersion: ClusterClaimApiVersion,
        kind: ClusterClaimKind,
        metadata: {
          name: cluster.hive?.clusterClaimName!,
          namespace: cluster.hive.clusterPoolNamespace!,
        },
      })
    }

    if (deletePullSecret && cluster.hive?.secrets?.pullSecret) {
      resources.push({
        apiVersion: SecretApiVersion,
        kind: SecretKind,
        metadata: {
          name: cluster.hive.secrets.pullSecret,
          namespace: cluster.namespace,
        },
      })
    }

    // clean up Hypershift artifacts
    if (cluster.isHostedCluster || cluster.isHypershift) {
      resources.push({
        apiVersion: HostedClusterApiVersion,
        kind: HostedClusterKind,
        metadata: {
          name: cluster.name,
          namespace: cluster.namespace,
        },
      })

      cluster.hypershift?.nodePools?.forEach((np) => {
        resources.push({
          apiVersion: NodePoolApiVersion,
          kind: NodePoolKind,
          metadata: {
            name: np.metadata?.name,
            namespace: cluster.namespace,
          },
        })
      })

      cluster.hypershift?.secretNames?.forEach((name) => {
        resources.push({
          apiVersion: SecretApiVersion,
          kind: SecretKind,
          metadata: { name, namespace: cluster.namespace },
        })
      })
    }

    if (cluster.provider === Provider.hostinventory || cluster.provider === Provider.nutanix) {
      const infraEnv = infraEnvs.find((ie) => {
        const clusterRef = ie.spec?.clusterRef
        return clusterRef?.name === cluster.name && clusterRef?.namespace === cluster.namespace
      })

      if (infraEnv) {
        resources.push({
          apiVersion: InfraEnvApiVersion,
          kind: InfraEnvKind,
          metadata: {
            name: infraEnv.metadata?.name,
            namespace: infraEnv.metadata?.namespace,
          },
        })

        const pullSecretName = infraEnv.spec?.pullSecretRef?.name

        if (deletePullSecret && pullSecretName) {
          if (
            infraEnv.metadata?.namespace !== cluster.namespace ||
            pullSecretName !== cluster.hive.secrets?.pullSecret
          ) {
            resources.push({
              apiVersion: SecretApiVersion,
              kind: SecretKind,
              metadata: {
                name: pullSecretName,
                namespace: infraEnv.metadata?.namespace,
              },
            })
          }
        }
      }
    }
  }

  function resolveDeleteResult(deleteResourcesResult: ReturnType<typeof deleteResources>) {
    return {
      promise: new Promise((resolve, reject) => {
        void deleteResourcesResult.promise.then((promisesSettledResult) => {
          if (promisesSettledResult[0]?.status === 'rejected') {
            const error = promisesSettledResult[0].reason
            if (error instanceof ResourceError) {
              if (ignoreClusterDeploymentNotFound && error.code === ResourceErrorCode.NotFound) {
                // DO NOTHING
              } else {
                reject(promisesSettledResult[0].reason)
                return
              }
            }
          }
          if (promisesSettledResult[1]?.status === 'rejected') {
            reject(promisesSettledResult[1].reason)
            return
          }
          resolve(promisesSettledResult)
        })
      }),
      abort: deleteResourcesResult.abort,
    }
  }

  if (
    preserveOnDelete &&
    !(cluster.isHypershift || cluster.isHostedCluster) &&
    cluster.isHive &&
    !isStandaloneCapoaCluster(cluster)
  ) {
    const patchResult = patchResource(
      {
        apiVersion: ClusterDeploymentApiVersion,
        kind: ClusterDeploymentKind,
        metadata: { name: cluster.name!, namespace: cluster.namespace! },
      } as IResource,
      { spec: { preserveOnDelete: true } }
    )
    let abortFn = patchResult.abort
    return {
      promise: patchResult.promise.then(() => {
        const deleteResult = deleteResources(resources)
        abortFn = deleteResult.abort
        return resolveDeleteResult(deleteResult).promise
      }),
      abort: () => abortFn(),
    }
  }

  const deleteResourcesResult = deleteResources(resources)
  const resolved = resolveDeleteResult(deleteResourcesResult)
  if (!(standaloneCapoa && cluster.namespace)) {
    return resolved
  }

  const namespaceName = cluster.namespace
  let abortFn = resolved.abort
  return {
    promise: resolved.promise.then(async (result) => {
      const namespace = await getResource<IResource>({
        apiVersion: NamespaceApiVersion,
        kind: NamespaceKind,
        metadata: { name: namespaceName },
      }).promise.catch(() => undefined)
      const ownedByThisCluster = namespace?.metadata?.labels?.[STANDALONE_CLUSTER_NAMESPACE_LABEL] === cluster.name
      if (!ownedByThisCluster) {
        return result
      }
      const clustersInNamespace = await listNamespacedResources<IResource>({
        apiVersion: CLUSTER_API_VERSION,
        kind: CLUSTER_API_KIND,
        metadata: { namespace: namespaceName },
      }).promise.catch(() => undefined)
      const anotherCluster = clustersInNamespace?.some(
        (item) => item.metadata?.name && item.metadata.name !== cluster.name
      )
      if (!clustersInNamespace || anotherCluster) {
        return result
      }
      const namespaceDelete = deleteResource({
        apiVersion: NamespaceApiVersion,
        kind: NamespaceKind,
        metadata: { name: namespaceName },
      })
      abortFn = namespaceDelete.abort
      return namespaceDelete.promise.then(() => result)
    }),
    abort: () => abortFn(),
  }
}

export function detachCluster(cluster: Cluster) {
  if (cluster.isHypershift && !cluster.hypershift?.agent) {
    // remove annotations
    patchResource(
      {
        apiVersion: HostedClusterApiVersion,
        kind: HostedClusterKind,
        metadata: {
          name: cluster.name,
          namespace: cluster.hypershift?.hostingNamespace,
        },
      },
      [
        // ~1 jsonpatch spec escape /
        {
          op: 'remove',
          path: '/metadata/annotations/cluster.open-cluster-management.io~1hypershiftdeployment',
        },
        {
          op: 'remove',
          path: '/metadata/annotations/cluster.open-cluster-management.io~1managedcluster-name',
        },
      ]
    )
  }

  return deleteResource({
    apiVersion: ManagedClusterApiVersion,
    kind: ManagedClusterKind,
    metadata: { name: cluster.name },
  })
}
