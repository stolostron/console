/* Copyright Contributors to the Open Cluster Management project */

import * as jsonpatch from 'fast-json-patch'
import { noop, pick } from 'lodash'
import { getCookie } from './utils'
import { ApplicationKind, NamespaceKind, SubscriptionApiVersion, SubscriptionKind } from '../'
import { tokenExpired } from '../../logout'
import { getSubscriptionsFromAnnotation } from '../../routes/Applications/helpers/resource-helper'
import { isLocalSubscription } from '../../routes/Applications/helpers/subscriptions'
import { AnsibleTowerJobTemplate, AnsibleTowerJobTemplateList } from '../ansible-job'
import { getResourceApiPath, getResourceName, getResourceNameApiPath, IResource, ResourceList } from '../resource'
import { Status, StatusKind } from '../status'
import { AnsibleTowerInventory, AnsibleTowerInventoryList } from '../ansible-inventory'

// must match ansiblePaths in backend/src/routes/ansibletower.ts
const ansibleControllerPaths = ['/api/v2/job_templates/', '/api/v2/workflow_job_templates/']
// Ansible Automation Platform Operator v2.5 and later only supports the Gateway URL.
// For Gateway URLs, use the following path prefixes:
const ansibleGatewayPaths = ['/api/controller/v2/job_templates/', '/api/controller/v2/workflow_job_templates/']
export interface IRequestResult<ResultType = unknown> {
  promise: Promise<ResultType>
  abort: () => void
}

export function resultsSettled<T>(results: IRequestResult<T>[]): IRequestResult<PromiseSettledResult<T>[]> {
  return {
    promise: Promise.allSettled(results.map((result) => result.promise)),
    abort: () => results.forEach((result) => result.abort()),
  }
}

export enum ResourceErrorCode {
  BadRequest = 400,
  Unauthorized = 401,
  Forbidden = 403,
  NotFound = 404,
  Timeout = 408,
  Conflict = 409,
  UnprocessableEntity = 422,
  TooManyRequests = 429,
  InternalServerError = 500,
  NotImplemented = 501,
  BadGateway = 502,
  ServiceUnavailable = 503,
  GatewayTimeout = 504,
  NetworkError = 700,
  RequestAborted = 800,
  ConnectionReset = 900,
  Unknown = 999,
}
const ResourceErrorCodes = Object.keys(ResourceErrorCode).map((k) => Number(ResourceErrorCode[k as any]))

export class ResourceError extends Error {
  constructor(
    public code: ResourceErrorCode,
    message?: string,
    public reason?: string
  ) {
    super(message || ResourceErrorCode[code])
    Object.setPrototypeOf(this, ResourceError.prototype)
    this.name = 'ResourceError'
  }
}

class AnsiblePathNotFoundError extends ResourceError {
  constructor(message?: string) {
    super(ResourceErrorCode.NotFound, message)
    Object.setPrototypeOf(this, AnsiblePathNotFoundError.prototype)
    this.name = 'AnsiblePathNotFoundError'
  }
}

export function isRequestAbortedError(error: unknown) {
  return error instanceof ResourceError && error.code === ResourceErrorCode.RequestAborted
}

export function getBackendUrl() {
  if (process.env.NODE_ENV === 'test') {
    return process.env.JEST_DEFAULT_HOST ?? ''
  }
  if (process.env.MODE === 'plugin') {
    const proxyPath = process.env.PLUGIN_PROXY_PATH
    const value = proxyPath ? `${proxyPath}${process.env.REACT_APP_BACKEND_PATH}` : ''
    return value
  }
  /* istanbul ignore next */
  return process.env.REACT_APP_BACKEND_PATH ?? ''
}

function patchModifiedResources(
  modifiedResources: IResource[],
  existingResources: IResource[],
  options: { dryRun?: boolean; requireResourceVersion?: boolean } = {}
): Promise<void> {
  return modifiedResources.reduce(async (previous, resource) => {
    await previous
    const existing = existingResources.find((item) => item.metadata?.uid === resource.metadata?.uid)
    if (!existing) return
    const patch = jsonpatch.compare(existing, resource)
    if (patch.length === 0) return
    if (options.requireResourceVersion && existing.metadata?.resourceVersion) {
      patch.unshift({ op: 'test', path: '/metadata/resourceVersion', value: existing.metadata.resourceVersion })
    }
    await patchResource(existing, patch, options.dryRun ? { dryRun: true } : undefined).promise
  }, Promise.resolve())
}

export async function reconcileResources(
  desiredResources: IResource[],
  existingResources: IResource[],
  options?: { abortController?: AbortController; requireResourceVersion?: boolean; ignoreNotFound?: boolean }
) {
  const abortController = options?.abortController
  const namespaceResources = desiredResources
    .filter((desired) => !existingResources.find((existing) => existing.metadata?.uid === desired.metadata?.uid))
    .filter((resource) => resource.kind === NamespaceKind)

  const addedResources = desiredResources
    .filter((desired) => !existingResources.find((existing) => existing.metadata?.uid === desired.metadata?.uid))
    .filter((resource) => resource.kind !== NamespaceKind)

  const modifiedResources = desiredResources
    .filter((desired) => existingResources.find((existing) => existing.metadata?.uid === desired.metadata?.uid))
    .filter((resource) => resource.kind !== NamespaceKind)

  const deletedResources = existingResources.filter(
    (existing) => !desiredResources.find((desired) => desired.metadata?.uid === existing.metadata?.uid)
  )

  let namespaceCreated = false
  try {
    try {
      await createResources(namespaceResources)
      namespaceCreated = true
    } catch (err) {
      if (err instanceof ResourceError) {
        switch (err.code) {
          case 409: // Conflict - already exists
            // continue on as the namespace already exists
            break
          default:
            throw err
        }
      } else {
        throw err
      }
    }

    // Dry Run - Added Resources
    await createResources(addedResources, { dryRun: true, abortController })

    // Dry Run - Modified Resources
    await patchModifiedResources(modifiedResources, existingResources, {
      dryRun: true,
      requireResourceVersion: options?.requireResourceVersion,
    })

    // Dry Run - Deleted Resources
    await deleteResources(deletedResources, { dryRun: true, abortController, ignoreNotFound: options?.ignoreNotFound })

    // Create Resources
    await createResources(addedResources, { deleteCreatedOnError: true, abortController })

    // Update Resources
    try {
      await patchModifiedResources(modifiedResources, existingResources, {
        requireResourceVersion: options?.requireResourceVersion,
      })
    } catch (err) {
      // modifications failed, delete the previously created
      void deleteResources(addedResources).catch(noop)
      throw err
    }

    // Delete Resources
    await deleteResources(deletedResources, { abortController, ignoreNotFound: options?.ignoreNotFound })
  } catch (err) {
    if (namespaceCreated) {
      // Delete created namespaces as we have an error
      void deleteResources(namespaceResources).catch(noop)
    }
    throw err
  }
}

export async function createResources(
  resources: IResource[],
  options?: {
    dryRun?: boolean
    abortController?: AbortController
    deleteCreatedOnError?: boolean
  }
): Promise<void> {
  const abortController = options?.abortController
  const createdResources: IResource[] = []
  try {
    for (const resource of resources) {
      const requestResult = createResource(resource, options)
      abortController?.signal.addEventListener('abort', requestResult.abort)
      try {
        await requestResult.promise
        createdResources.push(resource)
      } finally {
        abortController?.signal.removeEventListener('abort', requestResult.abort)
      }
    }
  } catch (err) {
    if (options?.dryRun !== true && options?.deleteCreatedOnError) {
      for (const createdResource of createdResources) {
        deleteResource(createdResource).promise.catch(noop)
      }
    }
    throw err
  }
}

export async function updateResources(
  resources: IResource[],
  options?: {
    dryRun?: boolean
    abortController?: AbortController
  }
): Promise<void> {
  const abortController = options?.abortController
  for (const resource of resources) {
    const requestResult = replaceResource(resource, options)
    abortController?.signal.addEventListener('abort', requestResult.abort)
    try {
      await requestResult.promise
    } finally {
      abortController?.signal.removeEventListener('abort', requestResult.abort)
    }
  }
}

export async function deleteResources(
  resources: IResource[],
  options?: {
    dryRun?: boolean
    abortController?: AbortController
    ignoreNotFound?: boolean
  }
): Promise<void> {
  const abortController = options?.abortController
  for (const resource of resources) {
    const requestResult = deleteResource(resource, options)
    abortController?.signal.addEventListener('abort', requestResult.abort)
    try {
      await requestResult.promise
    } catch (error) {
      if (!(options?.ignoreNotFound && error instanceof ResourceError && error.code === ResourceErrorCode.NotFound)) {
        throw error
      }
    } finally {
      abortController?.signal.removeEventListener('abort', requestResult.abort)
    }
  }
}

export async function updateAppResources(resources: IResource[]): Promise<void> {
  const subscriptionResources = resources.filter((resource) => resource.kind === SubscriptionKind)
  let subscriptions: string[] = []
  for (const resource of resources) {
    try {
      const existingResource = await getResource(resource).promise
      if (existingResource.kind === ApplicationKind) {
        const existingSubscriptions = getSubscriptionsFromAnnotation(existingResource)

        subscriptions = existingSubscriptions.filter(
          (subscription) => !isLocalSubscription(subscription, existingSubscriptions)
        )
      }
      const patch = jsonpatch.compare(existingResource, resource)
      if (patch.length) {
        await patchResource(existingResource, patch)
      }
    } catch {
      // if the resource does not exist, create the resource
      await createResource(resource).promise
    }
  }
  if (subscriptionResources.length < subscriptions.length) {
    const subNames: string[] = []
    subscriptionResources.forEach((sub) => {
      const subName = sub.metadata?.namespace + '/' + sub.metadata?.name
      subNames.push(subName)
    })
    // delete any removed subscription resources
    subscriptions.forEach((sub) => {
      if (!subNames.includes(sub)) {
        const [namespace, name] = sub.split('/')
        deleteResource({
          apiVersion: SubscriptionApiVersion,
          kind: SubscriptionKind,
          metadata: {
            name,
            namespace,
          },
        })
      }
    })
  }
}

export function createResource<Resource extends IResource, ResultType = Resource>(
  resource: Resource | Promise<Resource>,
  options?: { dryRun?: boolean }
): IRequestResult<ResultType> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      if (options?.dryRun) url += '?dryRun=All'
      return url
    })
  })
  return postRequest<Resource, ResultType>(url, resource)
}

/**
 * Creates a resource using a custom base URL instead of the default backend URL.
 * This is useful for creating resources on a remote cluster via a proxy.
 *
 * @param resource The resource to create
 * @param baseUrl The base URL to use for the request (e.g., managed cluster proxy URL)
 * @param options Optional settings like dryRun
 * @returns IRequestResult with the created resource
 */
export function createResourceWithBaseUrl<Resource extends IResource, ResultType = Resource>(
  resource: Resource | Promise<Resource>,
  baseUrl: string,
  options?: { dryRun?: boolean }
): IRequestResult<ResultType> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceApiPath(resource).then((path) => {
      let url = baseUrl + path
      if (options?.dryRun) url += '?dryRun=All'
      return url
    })
  })
  return postRequest<Resource, ResultType>(url, resource)
}

export function replaceResource<Resource extends IResource, ResultType = Resource>(
  resource: Resource,
  options?: { dryRun?: boolean }
): IRequestResult<ResultType> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceNameApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      if (options?.dryRun) url += '?dryRun=All'
      return url
    })
  })
  return putRequest<Resource, ResultType>(url, resource)
}

export function patchResource<Resource extends IResource, ResultType = Resource>(
  resource: Resource | Promise<Resource>,
  data: unknown,
  options?: { dryRun?: boolean }
): IRequestResult<ResultType> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceNameApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      if (options?.dryRun) url += '?dryRun=All'
      return url
    })
  })

  const headers: Record<string, string> = {}
  if (Array.isArray(data)) {
    headers['Content-Type'] = 'application/json-patch+json'
  } else {
    headers['Content-Type'] = 'application/merge-patch+json'
  }
  return patchRequest<unknown, ResultType>(url, data, headers)
}

function checkForName<Resource extends IResource>(resource: Resource): void {
  if (getResourceName(resource) === undefined) {
    throw new ResourceError(ResourceErrorCode.BadRequest, 'Resource name is required.')
  }
}

export function deleteResource<Resource extends IResource>(
  resource: Resource,
  options?: { dryRun?: boolean }
): IRequestResult {
  checkForName(resource)
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceNameApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      if (options?.dryRun) url += '?dryRun=All'
      return url
    })
  })
  const uid = resource.metadata?.uid
  return deleteRequest(
    url,
    uid
      ? {
          apiVersion: 'v1',
          kind: 'DeleteOptions',
          preconditions: { uid },
        }
      : undefined
  )
}

export function getResource<Resource extends IResource>(
  resource: Resource,
  options?: {
    labelSelector?: Record<string, string>
    fieldSelector?: Record<string, unknown>
  }
): IRequestResult<Resource> {
  checkForName(resource)
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceNameApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      let queryString = undefined

      if (options?.labelSelector) {
        const labels: string[] = []
        for (const key in options.labelSelector) {
          const value = options.labelSelector[key] !== undefined ? options.labelSelector[key] : ''
          labels.push(`${key}=${value}`)
        }
        queryString = 'labelSelector=' + labels.map((label) => label).join(',')
      }

      if (options?.fieldSelector) {
        const fields: string[] = []
        for (const key in options.fieldSelector) {
          const value = options.fieldSelector[key] !== undefined ? options.fieldSelector[key] : ''
          fields.push(`${key}=${value}`)
        }
        if (queryString) queryString += '&'
        else queryString = ''
        queryString += 'fieldSelector=' + fields.map((field) => field).join(',')
      }

      if (queryString) url += '?' + queryString

      return url
    })
  })

  return getRequest<Resource>(url)
}

export function listResources<Resource extends IResource>(
  resource: { apiVersion: string; kind: string; metadata?: { namespace?: string } },
  labels?: string[],
  query?: Record<string, string>
): IRequestResult<Resource[]> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceApiPath(resource).then((resourcePath) => {
      let url = getBackendUrl() + resourcePath
      if (labels) {
        url += '?labelSelector=' + labels.join(',')
        if (query)
          url += `&${Object.keys(query)
            .map((key) => `${key}=${query[key]}`)
            .join('&')}`
      } else {
        if (query)
          url += `?${Object.keys(query)
            .map((key) => `${key}=${query[key]}`)
            .join('&')}`
      }
      return url
    })
  })

  const result = getRequest<ResourceList<Resource>>(url)
  return {
    promise: result.promise.then((result) => {
      if (Array.isArray(result.items)) {
        return (result.items as Resource[]).map((item) => ({
          ...item,
          ...{
            apiVersion: resource.apiVersion,
            kind: resource.kind,
          },
        }))
      } else {
        return []
      }
    }),
    abort: result.abort,
  }
}

export function listClusterResources<Resource extends IResource>(
  resource: { apiVersion: string; kind: string },
  labels?: string[]
): IRequestResult<Resource[]> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      if (labels) url += '?labelSelector=' + labels.join(',')
      return url
    })
  })
  const result = getRequest<ResourceList<Resource>>(url)
  return {
    promise: result.promise.then((result) => result.items as Resource[]),
    abort: result.abort,
  }
}

export function listNamespacedResources<Resource extends IResource>(
  resource: {
    apiVersion: string
    kind: string
    metadata: { namespace: string }
  },
  labels?: string[]
): IRequestResult<Resource[]> {
  const url = Promise.resolve(resource).then((resource) => {
    return getResourceApiPath(resource).then((path) => {
      let url = getBackendUrl() + path
      if (labels) url += '?labelSelector=' + labels.join(',')
      return url
    })
  })
  const result = getRequest<ResourceList<Resource>>(url)
  return {
    promise: result.promise.then((result) => result.items as Resource[]),
    abort: result.abort,
  }
}

interface AnsibleSecretRef {
  namespace: string
  name: string
}

interface AnsiblePaginatedResponse<T> {
  count?: number
  next?: string
  results: T[]
}

/**
 * Generic fetch function for Ansible resources.
 */
function fetchAnsibleResource<T>(
  backendUrlPath: string,
  secretRef: AnsibleSecretRef,
  ansiblePath: string,
  signal: AbortSignal
) {
  return fetchRetry<AnsiblePaginatedResponse<T>>({
    method: 'POST',
    url: backendUrlPath,
    signal,
    data: {
      secretNamespace: secretRef.namespace,
      secretName: secretRef.name,
      ansiblePath,
    },
    retries: process.env.NODE_ENV === 'production' ? 2 : 0,
    disableRedirectUnauthorizedLogin: true,
  })
}

/**
 * Generic function to fetch Ansible resources with pagination.
 * Tries all paths in the provided array and handles pagination for each.
 * Accumulates results from all paths that succeed.
 * Throws AnsiblePathNotFoundError if all paths return 404 on the first request.
 */
async function getAnsibleResourcesWithPagination<T>(
  backendURLPath: string,
  secretRef: AnsibleSecretRef,
  abortController: AbortController,
  paths: string[]
): Promise<T[]> {
  const resources: T[] = []
  let first404Error: ResourceError | undefined
  let anyPathSucceeded = false

  for (const path of paths) {
    let ansiblePath = path
    let isFirstRequest = true

    while (ansiblePath) {
      try {
        const result = await fetchAnsibleResource<T>(backendURLPath, secretRef, ansiblePath, abortController.signal)

        if (result.data.results) {
          resources.push(...result.data.results)
        }

        // We got a successful response from this path
        anyPathSucceeded = true
        isFirstRequest = false
        const { next } = result.data
        ansiblePath = next ?? ''
      } catch (error) {
        if (error instanceof ResourceError && error.code === ResourceErrorCode.NotFound) {
          // Only treat 404 as "path doesn't exist" on the first request
          // Later-page 404s are real errors (path exists but page is missing)
          if (isFirstRequest) {
            first404Error = error
            ansiblePath = ''
          } else {
            // 404 on pagination - this is a real error, re-throw
            throw error
          }
        } else {
          // Non-404 error (auth, network, etc.) should always be thrown
          throw error
        }
      }
    }
  }

  // If no paths succeeded and we encountered a 404 error, throw custom error
  // (Non-404 errors are thrown immediately above, so this only runs when all tried paths returned 404)
  if (!anyPathSucceeded && first404Error) {
    throw new AnsiblePathNotFoundError(first404Error.message)
  } else {
    return resources
  }
}

/**
 * Higher-order function that executes a primary function and falls back to a secondary function
 * if the primary throws an AnsiblePathNotFoundError.
 */
async function withAnsiblePathFallback<T>(primaryFn: () => Promise<T>, fallbackFn: () => Promise<T>): Promise<T> {
  try {
    return await primaryFn()
  } catch (error) {
    if (error instanceof AnsiblePathNotFoundError) {
      return await fallbackFn()
    }
    throw error
  }
}

async function getAnsibleTemplates(
  backendURLPath: string,
  secretRef: AnsibleSecretRef,
  abortController: AbortController
) {
  // Try gateway paths first (AAP 2.5+), then fall back to controller paths (AAP 2.4 and earlier)
  const ansibleJobs = await withAnsiblePathFallback(
    () =>
      getAnsibleResourcesWithPagination<AnsibleTowerJobTemplate>(
        backendURLPath,
        secretRef,
        abortController,
        ansibleGatewayPaths
      ),
    () =>
      getAnsibleResourcesWithPagination<AnsibleTowerJobTemplate>(
        backendURLPath,
        secretRef,
        abortController,
        ansibleControllerPaths
      )
  )

  // Filter to only the fields we need (Ansible Tower API returns many more fields)
  return {
    results: ansibleJobs.map((job) => pick(job, ['name', 'description', 'id', 'type'])),
  }
}

// TODO: validation for URL input
// Code assumes protocol is present & ansiblehosturl ends without a /
export function listAnsibleTowerJobs(secretRef: AnsibleSecretRef): IRequestResult<AnsibleTowerJobTemplateList> {
  const backendURLPath = getBackendUrl() + '/ansibletower'
  const abortController = new AbortController()
  return {
    promise: getAnsibleTemplates(backendURLPath, secretRef, abortController).then((item) => {
      return item as AnsibleTowerJobTemplateList
    }),
    abort: () => abortController.abort(),
  }
}

async function getAnsibleInventories(
  backendURLPath: string,
  secretRef: AnsibleSecretRef,
  abortController: AbortController
) {
  // Try gateway path first (AAP 2.5+), then fall back to controller path (AAP 2.4 and earlier)
  const ansibleInventories = await withAnsiblePathFallback(
    () =>
      getAnsibleResourcesWithPagination<AnsibleTowerInventory>(backendURLPath, secretRef, abortController, [
        '/api/controller/v2/inventories/',
      ]),
    () =>
      getAnsibleResourcesWithPagination<AnsibleTowerInventory>(backendURLPath, secretRef, abortController, [
        '/api/v2/inventories/',
      ])
  )

  // Filter to only the fields we need (Ansible Tower API returns many more fields)
  return {
    results: ansibleInventories.map((inventory) => pick(inventory, ['name', 'description', 'id', 'type'])),
  }
}

export function listAnsibleTowerInventories(secretRef: AnsibleSecretRef): IRequestResult<AnsibleTowerInventoryList> {
  const backendURLPath = getBackendUrl() + '/ansibletower'
  const abortController = new AbortController()
  return {
    promise: getAnsibleInventories(backendURLPath, secretRef, abortController).then((item) => {
      return item as AnsibleTowerInventoryList
    }),
    abort: () => abortController.abort(),
  }
}

export function getRequest<ResultT>(url: string | Promise<string>): IRequestResult<ResultT> {
  const abortController = new AbortController()
  return {
    promise: Promise.resolve(url).then((url) =>
      fetchGet<ResultT>(url, abortController.signal).then((result) => result.data)
    ),
    abort: () => abortController.abort(),
  }
}

export function putRequest<DataT, ResultT>(url: string | Promise<string>, data: DataT): IRequestResult<ResultT> {
  const abortController = new AbortController()
  return {
    promise: Promise.resolve(url).then((url) =>
      fetchPut<ResultT>(url, data, abortController.signal).then((result) => result.data)
    ),
    abort: () => abortController.abort(),
  }
}

export function postRequest<DataT, ResultT>(
  url: string | Promise<string>,
  data: DataT | Promise<DataT>
): IRequestResult<ResultT> {
  const abortController = new AbortController()
  return {
    promise: Promise.all([data, url]).then(([data, url]) =>
      fetchPost<ResultT>(url, data, abortController.signal).then((result) => result.data)
    ),
    abort: () => abortController.abort(),
  }
}

export function patchRequest<DataT, ResultT>(
  url: string | Promise<string>,
  data: DataT,
  headers?: Record<string, string>
): IRequestResult<ResultT> {
  const abortController = new AbortController()
  return {
    promise: Promise.resolve(url).then((url) => {
      return fetchPatch<ResultT>(url, data, abortController.signal, headers).then((result) => result.data)
    }),
    abort: () => abortController.abort(),
  }
}

export function deleteRequest(
  url: string | Promise<string>,
  data?: { apiVersion: 'v1'; kind: 'DeleteOptions'; preconditions: { uid: string } }
): IRequestResult {
  const abortController = new AbortController()
  return {
    promise: Promise.resolve(url).then((url) => fetchDelete(url, abortController.signal, data)),
    abort: () => abortController.abort(),
  }
}

// --- FETCH FUNCTIONS ---

export function fetchGet<T = unknown>(url: string, signal?: AbortSignal) {
  return fetchRetry<T>({
    method: 'GET',
    url,
    signal,
    retries: process.env.NODE_ENV === 'production' ? 2 : 0,
  })
}

export function fetchPut<T = unknown>(url: string, data: unknown, signal: AbortSignal) {
  return fetchRetry<T>({ method: 'PUT', url, signal, data })
}

export function fetchPost<T = unknown>(url: string, data?: unknown, signal?: AbortSignal) {
  return fetchRetry<T>({ method: 'POST', url, signal, data })
}

export function fetchPatch<T = unknown>(
  url: string,
  data: unknown,
  signal: AbortSignal,
  headers?: Record<string, string>
) {
  return fetchRetry<T>({ method: 'PATCH', url, signal, data, headers })
}

export function fetchDelete(url: string, signal: AbortSignal, data?: unknown) {
  return fetchRetry<unknown>({ method: 'DELETE', url, signal, data })
}

export async function fetchRetry<T>(options: {
  method?: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE'
  url: string
  signal?: AbortSignal
  data?: unknown
  retries?: number
  delay?: number
  headers?: Record<string, string>
  disableRedirectUnauthorizedLogin?: boolean
}): Promise<{ headers: Headers; status: number; data: T }> {
  let retries = options?.retries && Number.isInteger(options.retries) && options.retries >= 0 ? options.retries : 0
  let delay = options?.delay && Number.isInteger(options.delay) && options.delay > 0 ? options.delay : 100
  const headers: Record<string, string> = options.headers ?? {
    Accept: 'application/json',
  }
  let csrfRetried = false
  const method = options.method ?? 'GET'
  const sendsCsrf = method !== 'GET' && options.url.startsWith('/')

  let fetchBody: string | undefined
  if (options.data) {
    try {
      fetchBody = JSON.stringify(options.data)
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json'
      }
    } catch {
      throw new ResourceError(ResourceErrorCode.BadRequest)
    }
  }

  while (true) {
    if (sendsCsrf) {
      const csrfToken = getCookie('csrf-token')
      if (csrfToken) headers['X-CSRFToken'] = csrfToken
    }

    let response: Response | undefined
    try {
      response = await fetch(options.url, {
        method,
        credentials: 'include',
        headers,
        body: fetchBody,
        signal: options.signal,
        redirect: 'manual',
      })
    } catch (err) {
      if (options.signal?.aborted) {
        throw new ResourceError(ResourceErrorCode.RequestAborted)
      }

      if (retries === 0) {
        if (err instanceof Error) {
          if (typeof (err as any)?.code === 'string') {
            switch ((err as any)?.code) {
              case 'ETIMEDOUT':
                throw new ResourceError(ResourceErrorCode.Timeout)
              case 'ECONNRESET':
                throw new ResourceError(ResourceErrorCode.ConnectionReset)
              case 'ENOTFOUND':
                throw new ResourceError(ResourceErrorCode.NotFound)
            }
          } else if (typeof (err as any)?.code === 'number') {
            if (ResourceErrorCodes.includes((err as any)?.code)) {
              throw new ResourceError((err as any)?.code, err.message)
            }
          } else if (err.message === 'Network Error') {
            throw new ResourceError(ResourceErrorCode.NetworkError)
          }
        }
        console.log(err)
        throw new ResourceError(ResourceErrorCode.Unknown, `Unknown error code: ${(err as any)?.code}`)
      }
    }

    if (response) {
      let responseData: T | string | undefined = undefined
      if (
        // Logs query sometimes loses response Content-Type header - so specifically looking for that url as well
        response.headers.get('content-type')?.includes('text/plain') ||
        (response.url.includes('/apis/proxy.open-cluster-management.io/v1beta1') &&
          response.url.endsWith('tailLines=1000'))
      ) {
        try {
          responseData = await response.text()
        } catch {
          console.error('Error getting resource text response.')
        }
      } else {
        try {
          responseData = (await response.json()) as T
        } catch {
          console.error('Error getting resource json response.')
        }
      }

      if ((responseData as any)?.kind === StatusKind) {
        const status = responseData as unknown as Status
        if (status.status !== 'Success') {
          if (status.code === 401) {
            // 401 is returned from kubernetes in a Status object if token is not valid
            void tokenExpired()
            throw new ResourceError(status.code as number, status.message as string, status.reason)
          } else if (ResourceErrorCodes.includes(status.code as number)) {
            throw new ResourceError(status.code as number, status.message as string, status.reason)
          } else {
            throw new ResourceError(ResourceErrorCode.Unknown, status.message as string, status.reason)
          }
        }
      }

      if (
        response.status === 403 &&
        !csrfRetried &&
        typeof responseData === 'string' &&
        responseData.includes('CSRF token does not match')
      ) {
        const freshToken = getCookie('csrf-token')
        if (freshToken && freshToken !== headers['X-CSRFToken']) {
          csrfRetried = true
          continue
        }
      }

      if (response.status < 300) {
        return {
          headers: response.headers,
          status: response.status,
          data: responseData as T,
        }
      }

      switch (response.status) {
        case 302: // 302 is returned when token is valid but logged out
        case 401: // 401 is returned from the backend if no token cookie is on request
          if (!options.disableRedirectUnauthorizedLogin) {
            void tokenExpired()
          }
          throw new ResourceError(ResourceErrorCode.Unauthorized)
        case 404:
          throw new ResourceError(ResourceErrorCode.NotFound)
        case 408: // Request Timeout
        case 429: // Too Many Requests
        case 500: // Internal Server Error
        case 502: // Bad Gateway
        case 503: // Service Unavailable
        case 504: // Gateway Timeout
        case 522: // Connection timed out
        case 524: // A Timeout Occurred
          /* istanbul ignore if */
          if (process.env.NODE_ENV === 'development' && response.status === 504) {
            window.location.reload()
          } else {
            try {
              const retryAfter = Number(response.headers.get('retry-after'))
              if (Number.isInteger(retryAfter)) delay = retryAfter
            } catch {}
          }
          break

        default:
          retries = 0
          break
      }

      if (retries === 0) {
        if (ResourceErrorCodes.includes(response.status)) {
          throw new ResourceError(
            response.status,
            response.statusText,
            typeof responseData === 'string' ? responseData : undefined
          )
        } else {
          throw new ResourceError(ResourceErrorCode.Unknown, `Unknown error code: ${response.status}`)
        }
      }
    }

    const ms = delay
    await new Promise((resolve) => setTimeout(resolve, ms))
    delay *= 2
    retries--
  }
}
