/* Copyright Contributors to the Open Cluster Management project */

export interface PolicyBreadcrumbParent {
  namespace: string
  name: string
}

const parentPolicyNamespaceParam = 'parentPolicyNamespace'
const parentPolicyNameParam = 'parentPolicyName'

export function getPolicyBreadcrumbParent(search: string): PolicyBreadcrumbParent | undefined {
  const searchParams = new URLSearchParams(search)
  const namespace = searchParams.get(parentPolicyNamespaceParam)
  const name = searchParams.get(parentPolicyNameParam)
  if (!namespace || !name) return undefined
  return { namespace, name }
}

export function addPolicyBreadcrumbParent(path: string, parent?: PolicyBreadcrumbParent): string {
  if (!parent) return path

  const searchParams = new URLSearchParams({
    [parentPolicyNamespaceParam]: parent.namespace,
    [parentPolicyNameParam]: parent.name,
  })
  return `${path}?${searchParams.toString()}`
}
