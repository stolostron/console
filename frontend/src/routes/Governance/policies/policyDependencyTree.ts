/* Copyright Contributors to the Open Cluster Management project */

import type { DependencyResourceLocation, NormalizedDependencyReference } from './policyDependencyEvaluation'

interface DependencyResourceIdentity {
  apiVersion: string
  kind: string
  lookup: Pick<NormalizedDependencyReference['lookup'], 'type' | 'clusterName' | 'namespace' | 'name'>
}

/** Cache identity for a read; required compliance and tree path are deliberately excluded. */
export function dependencyResourceKey(reference: NormalizedDependencyReference): string {
  return dependencyResourceIdentityKey(reference)
}

export function dependencyResourceIdentityKey(identity: DependencyResourceIdentity): string {
  return JSON.stringify([
    identity.apiVersion,
    identity.kind,
    identity.lookup.type,
    identity.lookup.clusterName,
    identity.lookup.namespace,
    identity.lookup.name,
  ])
}

export function policyDependencyResourceKey(policyName: string, location: DependencyResourceLocation): string {
  return dependencyResourceIdentityKey({
    apiVersion: 'policy.open-cluster-management.io/v1',
    kind: 'Policy',
    lookup: {
      type: 'policy',
      clusterName: location.hubClusterName,
      namespace: location.managedClusterName,
      name: policyName,
    },
  })
}

/** Appends encoded path segments while preserving the parent ID as-is, keeping IDs linear in tree depth. */
export function appendTreeNodeId(parentId: string, ...segments: Array<string | number>): string {
  return [parentId, ...segments.map((segment) => encodeURIComponent(String(segment)))].join('/')
}

/** A repeated resource on the current ancestry path is a cycle; repeats on other paths are shared descendants. */
export function isDependencyCycle(reference: NormalizedDependencyReference, ancestorResourceKeys: string[]): boolean {
  return ancestorResourceKeys.includes(dependencyResourceKey(reference))
}

/** Shares one in-flight request limit across independent tree expansions and retries. */
export function createConcurrencyLimiter(concurrency: number): <T>(operation: () => Promise<T>) => Promise<T> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Concurrency must be a positive integer')
  }

  let activeCount = 0
  const queue: Array<() => void> = []

  const startNext = () => {
    while (activeCount < concurrency && queue.length > 0) {
      activeCount++
      queue.shift()?.()
    }
  }

  return <T>(operation: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        void Promise.resolve()
          .then(operation)
          .then(resolve, reject)
          .finally(() => {
            activeCount--
            startNext()
          })
      })
      startNext()
    })
}

/**
 * Runs a bounded number of async operations while retaining input order. This is used for both
 * initial direct dependencies and user-triggered tree expansions.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Concurrency must be a positive integer')
  }

  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workerCount = Math.min(concurrency, items.length)

  const processNext = async (): Promise<void> => {
    const index = nextIndex++
    if (index >= items.length) return
    results[index] = await mapper(items[index], index)
    await processNext()
  }

  await Promise.all(Array.from({ length: workerCount }, () => processNext()))

  return results
}
