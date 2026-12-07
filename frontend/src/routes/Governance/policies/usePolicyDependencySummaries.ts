/* Copyright Contributors to the Open Cluster Management project */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Policy } from '~/resources'
import { useSharedAtoms, useSharedValue } from '~/shared-atoms'
import { searchClient } from '../../Search/search-sdk/search-client'
import {
  SearchResultItemsDocument,
  type SearchResultItemsQuery,
  type SearchResultItemsQueryVariables,
  type SearchInput,
} from '../../Search/search-sdk/search-sdk'
import {
  batchSearchQueries,
  buildDependencySummaryPlan,
  summarizeDependencyPlan,
  summarizeDependencyPlanByClusterAndTemplate,
  type SearchObservation,
} from './policyDependencySummary'

type SearchResults = Array<(SearchObservation | null | undefined)[] | null | undefined>
const maxConcurrentSearchBatches = 4

export async function runBatchesWithConcurrency<T>(
  batches: readonly T[],
  isCancelled: () => boolean,
  requestBatch: (batch: T) => Promise<void>
): Promise<void> {
  const runWorker = async (batchIndex: number): Promise<void> => {
    if (isCancelled() || batchIndex >= batches.length) return
    await requestBatch(batches[batchIndex])
    return runWorker(batchIndex + maxConcurrentSearchBatches)
  }

  await Promise.all(
    Array.from({ length: Math.min(maxConcurrentSearchBatches, batches.length) }, (_, workerIndex) =>
      runWorker(workerIndex)
    )
  )
}

export interface SearchSnapshotKeys {
  queriesKey: string
  availabilityKey: string
}

export interface SearchSnapshot extends SearchSnapshotKeys {
  results: SearchResults
}

export function getSearchSnapshotKeys(
  queries: SearchInput[],
  availableClusters: ReadonlySet<string>
): SearchSnapshotKeys {
  return {
    queriesKey: JSON.stringify(queries),
    availabilityKey: JSON.stringify([...availableClusters].sort((left, right) => left.localeCompare(right))),
  }
}

export function getCurrentSearchResults(
  snapshot: SearchSnapshot | undefined,
  keys: SearchSnapshotKeys
): SearchResults | undefined {
  return snapshot?.queriesKey === keys.queriesKey && snapshot.availabilityKey === keys.availabilityKey
    ? snapshot.results
    : undefined
}

function usePolicyDependencySummaryData(policies: Policy[]) {
  const { managedClusterAddonsState, managedClustersState, policiesState, policySetsState } = useSharedAtoms()
  const allPolicies = useSharedValue(policiesState)
  const policySets = useSharedValue(policySetsState)
  const addons = useSharedValue(managedClusterAddonsState)
  const managedClusters = useSharedValue(managedClustersState)

  // Search rows have no index timestamp, and Policy status can remain cached; trust observations only for available clusters.
  const availableClusters = useMemo(
    () =>
      new Set(
        managedClusters
          .filter((cluster) =>
            cluster.status?.conditions?.some(
              (condition) => condition.type === 'ManagedClusterConditionAvailable' && condition.status === 'True'
            )
          )
          .map((cluster) => cluster.metadata.name)
          .filter((name): name is string => Boolean(name))
      ),
    [managedClusters]
  )

  const hostedClusters = useMemo(() => {
    const locations = new Map<string, { cluster: string; namespace: string }>()
    for (const [cluster, clusterAddons] of Object.entries(addons)) {
      const governance = clusterAddons.find((addon) => addon.metadata.name === 'governance-policy-framework')
      const host = governance?.metadata.annotations?.['addon.open-cluster-management.io/hosting-cluster-name']
      if (host) {
        locations.set(cluster, {
          cluster: host,
          namespace: governance?.spec.installNamespace ?? 'open-cluster-management-agent-addon',
        })
      }
    }
    return locations
  }, [addons])

  const plan = useMemo(
    () => buildDependencySummaryPlan(policies, allPolicies, policySets, hostedClusters),
    [policies, allPolicies, policySets, hostedClusters]
  )

  const { queriesKey, availabilityKey } = getSearchSnapshotKeys(plan.searchQueries, availableClusters)
  const latestSearchQueries = useRef(plan.searchQueries)

  useEffect(() => {
    latestSearchQueries.current = plan.searchQueries
  }, [plan.searchQueries])

  const [searchSnapshot, setSearchSnapshot] = useState<SearchSnapshot>()

  useEffect(() => {
    const queries = latestSearchQueries.current
    let cancelled = false
    let timeout: ReturnType<typeof setTimeout> | undefined

    const refresh = async () => {
      const results: SearchResults = new Array(queries.length).fill(undefined)
      let queryOffset = 0
      const batches = batchSearchQueries(queries).map((input) => {
        const batch = { input, queryOffset }
        queryOffset += input.length
        return batch
      })

      const requestBatch = async (input: SearchInput[], queryOffset: number): Promise<void> => {
        if (cancelled) return
        try {
          const response = await searchClient.query<SearchResultItemsQuery, SearchResultItemsQueryVariables>({
            query: SearchResultItemsDocument,
            variables: { input },
            fetchPolicy: 'network-only',
          })
          for (const [index, result] of (response.data.searchResult ?? []).entries()) {
            results[queryOffset + index] = result?.items as (SearchObservation | null | undefined)[] | null | undefined
          }
        } catch {
          // Failed batches stay undefined so their targets remain unknown; other batches can still be used.
        }
      }

      await runBatchesWithConcurrency(
        batches,
        () => cancelled,
        ({ input, queryOffset }) => requestBatch(input, queryOffset)
      )

      if (cancelled) return
      setSearchSnapshot({ queriesKey, availabilityKey, results })
      if (queries.length > 0) timeout = setTimeout(() => void refresh(), 30000)
    }

    void refresh()

    return () => {
      cancelled = true
      if (timeout) clearTimeout(timeout)
    }
  }, [availabilityKey, queriesKey])

  const searchResults = useMemo(
    () => getCurrentSearchResults(searchSnapshot, { queriesKey, availabilityKey }),
    [searchSnapshot, availabilityKey, queriesKey]
  )

  return { plan, searchResults, availableClusters }
}

export function usePolicyDependencySummaries(policies: Policy[]) {
  const { plan, searchResults, availableClusters } = usePolicyDependencySummaryData(policies)
  return useMemo(
    () => summarizeDependencyPlan(plan, searchResults, availableClusters),
    [plan, searchResults, availableClusters]
  )
}

export function usePolicyDependencySummariesByCluster(policies: Policy[], requestedClusters: string[]) {
  const { plan, searchResults, availableClusters } = usePolicyDependencySummaryData(policies)
  return useMemo(
    () => summarizeDependencyPlanByClusterAndTemplate(plan, searchResults, availableClusters, requestedClusters),
    [plan, searchResults, availableClusters, requestedClusters]
  )
}
