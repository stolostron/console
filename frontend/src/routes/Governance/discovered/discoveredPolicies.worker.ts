/* Copyright Contributors to the Open Cluster Management project */
import { grouping } from './grouping'
import type { DiscoveredPoliciesWorkerPayload } from './discoveredPolicyTypes'

const { createMessage } = grouping()

addEventListener('message', (event: MessageEvent) => {
  const { data: searchData, subscriptions, helmReleases, channels } = event.data as DiscoveredPoliciesWorkerPayload

  const result = createMessage(searchData, helmReleases, channels, subscriptions)

  postMessage(result)
})
