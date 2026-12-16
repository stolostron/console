/* Copyright Contributors to the Open Cluster Management project */

import { set } from 'lodash'
import { IResource, ProviderConnection } from '../../../../../resources'

/** Marks a pull secret the user typed, so it is not labeled as a copy of the infrastructure credential. */
export const USER_DEFINED_PULL_SECRET_ANNOTATION = 'cluster.open-cluster-management.io/user-defined-pull-secret'

/**
 * Backup label on every Secret. copiedFrom* only when the secret was copied from the selected credential.
 * A user-entered pull secret carries USER_DEFINED_PULL_SECRET_ANNOTATION from the template; that marker is
 * removed before create so the stored Secret is not attributed to the infrastructure credential.
 */
export const stampClusterSecretLabels = (resource: IResource, selectedConnection?: ProviderConnection) => {
  if (resource.kind !== 'Secret') {
    return
  }
  set(resource, 'metadata.labels["cluster.open-cluster-management.io/backup"]', 'cluster')

  // Strip the create-time marker before name exclusions so a matching name cannot leave it behind.
  const annotations = resource.metadata?.annotations
  const isUserDefined = annotations != null && String(annotations[USER_DEFINED_PULL_SECRET_ANNOTATION]) === 'true'
  if (isUserDefined && annotations) {
    delete annotations[USER_DEFINED_PULL_SECRET_ANNOTATION]
    if (Object.keys(annotations).length === 0) {
      delete resource.metadata?.annotations
    }
  }

  const resourceName = resource.metadata?.name
  // install-config is not copied; toweraccess secrets already include these labels
  if (!resourceName || resourceName.includes('install-config') || resourceName.includes('toweraccess-')) {
    return
  }
  if (isUserDefined) {
    return
  }
  set(
    resource,
    'metadata.labels["cluster.open-cluster-management.io/copiedFromNamespace"]',
    selectedConnection?.metadata?.namespace
  )
  set(
    resource,
    'metadata.labels["cluster.open-cluster-management.io/copiedFromSecretName"]',
    selectedConnection?.metadata?.name
  )
}
