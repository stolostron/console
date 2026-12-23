/* Copyright Contributors to the Open Cluster Management project */
import { Metadata } from './metadata'
import { listResources } from './utils/resource-request'

export const NetworkAttachmentDefinitionApiVersion = 'k8s.cni.cncf.io/v1'
export type NetworkAttachmentDefinitionApiVersionType = 'k8s.cni.cncf.io/v1'

export const NetworkAttachmentDefinitionKind = 'NetworkAttachmentDefinition'
export type NetworkAttachmentDefinitionKindType = 'NetworkAttachmentDefinition'

export type NetworkAttachmentDefinition = {
  apiVersion: NetworkAttachmentDefinitionApiVersionType
  kind: NetworkAttachmentDefinitionKindType
  metadata: Metadata
  spec?: { config?: string }
}

export function listNetworkAttachmentDefinitions() {
  return listResources<NetworkAttachmentDefinition>({
    apiVersion: NetworkAttachmentDefinitionApiVersion,
    kind: NetworkAttachmentDefinitionKind,
  })
}
