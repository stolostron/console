/* Copyright Contributors to the Open Cluster Management project */
import { Namespace, NamespaceApiVersion, NamespaceKind } from '.'
import { Metadata } from './metadata'
import { IResource, IResourceDefinition } from './resource'
import { createResource, patchResource } from './utils/resource-request'
import { listResources } from '../resources/utils'

export const ProjectApiVersion = 'project.openshift.io/v1'
export type ProjectApiVersionType = 'project.openshift.io/v1'

export const ProjectKind = 'Project'
export type ProjectKindType = 'Project'

export interface Project extends IResource {
  apiVersion: ProjectApiVersionType
  kind: 'Project'
  metadata: Metadata
}

export const ProjectDefinition: IResourceDefinition = {
  apiVersion: ProjectApiVersion,
  kind: ProjectKind,
}

export const ProjectRequestApiVersion = 'project.openshift.io/v1'
export type ProjectRequestApiVersionType = 'project.openshift.io/v1'

export const ProjectRequestKind = 'ProjectRequest'
export type ProjectRequestKindType = 'ProjectRequest'

export const ProjectRequestDefinition: IResourceDefinition = {
  apiVersion: ProjectRequestApiVersion,
  kind: ProjectRequestKind,
}

export interface ProjectRequest extends IResource {
  apiVersion: ProjectRequestApiVersionType
  kind: ProjectRequestKindType
  metadata: Metadata
}

export interface ProjectProperties {
  displayName?: string
  description?: string
}

export const createProject = (
  name: string | undefined,
  labels?: Metadata['labels'],
  properties?: ProjectProperties
) => {
  if (!name) throw new Error('Project name is undefined')

  const response = createResource<ProjectRequest, Project>({
    apiVersion: ProjectRequestApiVersion,
    kind: ProjectRequestKind,
    metadata: { name },
    ...(properties?.displayName && properties.displayName.trim() !== '' && { displayName: properties.displayName }),
    ...(properties?.description && properties.description.trim() !== '' && { description: properties.description }),
  })

  if (labels) {
    // Merge-patch the labels. Replacing the namespace copies a stale resourceVersion from the
    // ProjectRequest and conflicts with controllers that update the new namespace immediately.
    response.promise
      .then((project) => {
        const namespaceName = project.metadata?.name
        if (!namespaceName) {
          return undefined
        }
        return patchResource<Namespace, Namespace>(
          {
            apiVersion: NamespaceApiVersion,
            kind: NamespaceKind,
            metadata: { name: namespaceName },
          },
          { metadata: { labels } }
        ).promise
      })
      .catch(() => undefined)
  }
  return response
}

export function listProjects() {
  return listResources<Project>({
    apiVersion: ProjectApiVersion,
    kind: ProjectKind,
  })
}
