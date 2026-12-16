/* Copyright Contributors to the Open Cluster Management project */

import {
  ClusterDeploymentApiVersion,
  ClusterDeploymentKind,
  createProject,
  IResource,
  ManagedClusterApiVersion,
  ManagedClusterKind,
  NamespaceApiVersion,
  NamespaceKind,
  clusterPoolNamespaceLabels,
  AgentClusterInstallKind,
} from '../resources'
import { createResource, getResource } from '../resources/utils'
import { deleteResources } from './delete-resources'

const isStandaloneCapiResource = (resource: { kind?: string }) =>
  resource?.kind === 'KubevirtCluster' || resource?.kind === 'OpenshiftAssistedControlPlane'

/** Present only on a namespace this console created for one standalone cluster. A reused namespace is not marked. */
export const STANDALONE_CLUSTER_NAMESPACE_LABEL = 'cluster.open-cluster-management.io/standalone-cluster'

export const standaloneNamespaceLabels = (clusterName: string) => ({
  [STANDALONE_CLUSTER_NAMESPACE_LABEL]: clusterName,
})

/** Identity safe to delete: name, namespace, type, and the created object's uid when the server returned one. */
const resourceIdentity = (resource: any): IResource | undefined => {
  const name = resource?.metadata?.name
  if (!resource?.apiVersion || !resource?.kind || !name) {
    return undefined
  }
  const metadata: { name: string; namespace?: string } = { name }
  if (resource.metadata.namespace) {
    metadata.namespace = resource.metadata.namespace
  }
  return { apiVersion: resource.apiVersion, kind: resource.kind, metadata }
}

/** A namespace can be used when it can be read and is not being deleted. */
const namespaceCanBeUsed = async (name: string): Promise<boolean> => {
  if (!name) {
    return false
  }
  try {
    const namespace = await getResource<IResource>({
      apiVersion: NamespaceApiVersion,
      kind: NamespaceKind,
      metadata: { name },
    }).promise
    if (namespace?.metadata?.deletionTimestamp) {
      return false
    }
    const phase = (namespace as { status?: { phase?: string } } | undefined)?.status?.phase
    return phase !== 'Terminating'
  } catch {
    return false
  }
}

const recordCreatedResources = (list: any[], settled: PromiseSettledResult<unknown>[], created: IResource[]) => {
  settled.forEach((result, index) => {
    if (result.status !== 'fulfilled') {
      return
    }
    const identity = resourceIdentity(list[index])
    if (!identity?.metadata) {
      return
    }
    const uid = (result.value as { metadata?: { uid?: unknown } } | undefined)?.metadata?.uid
    if (typeof uid === 'string' && uid) {
      identity.metadata.uid = uid
    }
    created.push(identity)
  })
}

type ProjectAttempt = { name: string; isProjectRequest: boolean; promise: Promise<unknown> }

/** 409 means the ProjectRequest already exists. Any other rejection is fatal unless that namespace can already be read and used. */
const rejectedNamespaceErrors = async (
  response: PromiseSettledResult<any>[],
  projectAttempts: ProjectAttempt[]
): Promise<{ message: string }[]> => {
  const namespaceErrors: { message: string }[] = []
  for (let index = 0; index < response.length; index++) {
    const result = response[index]
    if (result.status !== 'rejected' || result?.reason?.code === 409) {
      continue
    }
    const attempt = projectAttempts[index]
    if (attempt.isProjectRequest && (await namespaceCanBeUsed(attempt.name))) {
      continue
    }
    namespaceErrors.push({ message: result.reason.message })
  }
  return namespaceErrors
}

const resourcesToDeleteOnFailure = (
  resources: any[],
  standaloneCapi: boolean,
  createdThisAttempt: IResource[],
  managedClusterNamespace: string
): IResource[] => {
  if (standaloneCapi) {
    // Only objects this attempt created. A rejected create, including AlreadyExists
    // for something that predated the attempt, stays in place.
    return createdThisAttempt
  }
  let resourcesToDelete: IResource[] = []
  if (resources.some((resource) => resource.kind === ManagedClusterKind)) {
    resourcesToDelete = [
      {
        apiVersion: ManagedClusterApiVersion,
        kind: ManagedClusterKind,
        metadata: { name: managedClusterNamespace },
      },
      {
        apiVersion: ClusterDeploymentApiVersion,
        kind: ClusterDeploymentKind,
        metadata: { name: managedClusterNamespace, namespace: managedClusterNamespace },
      },
    ]
  }
  // if trying to create ClusterInstall, cleanup
  if (resources.some((resource) => resource.kind === AgentClusterInstallKind)) {
    resourcesToDelete = resources
      .filter(
        (resource) => resource.apiVersion && resource.kind && resource.metadata?.name && resource.metadata?.namespace
      )
      .map(
        (resource) =>
          ({
            apiVersion: resource.apiVersion,
            kind: resource.kind,
            metadata: { name: resource.metadata.name, namespace: resource.metadata.namespace },
          }) as IResource
      )
  }
  return resourcesToDelete
}

export async function createCluster(resources: any[]) {
  const standaloneCapi = resources.some(isStandaloneCapiResource)
  let errors: any[] = []

  // get namespace and filter out any namespace resource
  // get ClusterDeployment and filter it out to create at the very end
  let response
  let managedClusterNamespace = ''
  let labels: Record<string, string> | undefined
  const declaredNamespaces: string[] = []
  const clusterResources: any = []
  const projectResources: any = []
  resources = resources.filter((resource: any) => {
    const { kind, metadata = {}, spec = {} } = resource

    switch (kind) {
      case 'Namespace':
        // Standalone CAPI resources can live in a namespace other than the ManagedCluster name.
        // Remember it here; ManagedCluster / clusterNamespace may overwrite managedClusterNamespace below.
        if (metadata.name) {
          declaredNamespaces.push(metadata.name)
        }
        managedClusterNamespace = metadata.name
        return false

      case 'Project':
        projectResources.push(resource)
        return false

      case 'ClusterPool':
        clusterResources.push(resource)
        ;({ namespace: managedClusterNamespace } = metadata)
        labels = clusterPoolNamespaceLabels
        return false

      case 'ClusterDeployment':
        clusterResources.push(resource)
        ;({ namespace: managedClusterNamespace } = metadata)
        return false

      case 'ManagedCluster':
        ;({ name: managedClusterNamespace } = metadata)
        break

      case 'HostedCluster':
        ;({ name: managedClusterNamespace } = metadata)
        break

      default:
        if (spec && spec.clusterNamespace) {
          managedClusterNamespace = spec.clusterNamespace
        }
        break
    }

    return true
  })

  // Create the managed-cluster namespace and any Namespace resources from the YAML.
  // Pool labels apply only to the managed cluster namespace.
  const projectNames = [...new Set([managedClusterNamespace, ...declaredNamespaces].filter((name) => !!name))]
  const projectLabels = (name: string) => {
    if (standaloneCapi) {
      return standaloneNamespaceLabels(managedClusterNamespace)
    }
    if (name === managedClusterNamespace) {
      return labels
    }
    return undefined
  }
  const projectAttempts: { name: string; isProjectRequest: boolean; promise: Promise<unknown> }[] = [
    ...projectNames.map((name) => ({
      name,
      isProjectRequest: true,
      promise: createProject(name, projectLabels(name)).promise,
    })),
    ...projectResources.map((resource: any) => ({
      name: typeof resource?.metadata?.name === 'string' ? resource.metadata.name : '',
      isProjectRequest: false,
      promise: createResource(resource).promise,
    })),
  ]
  response = await Promise.allSettled(projectAttempts.map((attempt) => attempt.promise))
  const namespaceErrors = await rejectedNamespaceErrors(response, projectAttempts)
  if (namespaceErrors.length > 0) {
    return {
      status: 'ERROR',
      messages: namespaceErrors,
    }
  }

  // create resources
  errors = []
  const createdThisAttempt: IResource[] = []
  let results = resources.map((resource: any) => createResource(resource))
  response = await Promise.allSettled(results.map((result: any) => result.promise))
  response.forEach((result) => {
    if (result.status === 'rejected') {
      errors.push({ message: result.reason.message })
    }
  })
  if (standaloneCapi) {
    recordCreatedResources(resources, response, createdThisAttempt)
  }

  // create cluster resources
  if (errors.length === 0 && clusterResources.length > 0) {
    results = clusterResources.map((resource: any) => createResource(resource))
    response = await Promise.allSettled(results.map((result) => result.promise))
    response.forEach((result) => {
      if (result.status === 'rejected') {
        errors.push({ message: result.reason.message })
      }
    })
    if (standaloneCapi) {
      recordCreatedResources(clusterResources, response, createdThisAttempt)
    }
  }

  // if there were errors, delete any cluster resources
  if (errors.length > 0) {
    const resourcesToDelete = resourcesToDeleteOnFailure(
      resources,
      standaloneCapi,
      createdThisAttempt,
      managedClusterNamespace
    )

    try {
      await deleteResources(resourcesToDelete).promise
      return {
        status: 'ERROR',
        messages: errors,
      }
    } catch {
      return {
        status: 'ERROR',
        messages: errors,
      }
    }
  }

  return {
    status: errors.length > 0 ? 'ERROR' : 'DONE',
    messages: errors.length > 0 ? errors : null,
  }
}
