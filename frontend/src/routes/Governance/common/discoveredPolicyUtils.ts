/* Copyright Contributors to the Open Cluster Management project */
import type { Channel, HelmRelease, Subscription } from '../../../resources'

// UI-independent helpers shared by the discovered-policy UI and its Web Worker.
export interface ResolvedPolicySource {
  bucketPath?: string
  gitPath?: string
  gitBranch?: string
  gitCommit?: string
  type: string
  pathName?: string
  package?: string
  packageFilterVersion?: string
}

export type SourceTextKey = 'External' | 'Local'

type AnnotatedResource = { metadata?: { annotations?: Record<string, string> } }

export const resolveSource = (
  annotations: { [key: string]: string },
  helmReleases: HelmRelease[],
  channels: Channel[],
  subscriptions: Subscription[]
): ResolvedPolicySource | null => {
  function getHelmReleaseMap(helmReleases: HelmRelease[]) {
    const resourceMap = new Map<string, HelmRelease>()
    helmReleases.forEach((helmRelease: HelmRelease) => {
      resourceMap.set(`${helmRelease.metadata.namespace}/${helmRelease.metadata.name}`, helmRelease)
    })
    return resourceMap
  }

  function getSubscriptionMap(subscriptions: Subscription[]) {
    const resourceMap: Record<string, Subscription | undefined> = {}
    subscriptions.forEach((subscription: Subscription) => {
      resourceMap[`${subscription.metadata.namespace}/${subscription.metadata.name}`] = subscription
    })
    return resourceMap
  }

  function getChannelMap(channels: Channel[]) {
    const channelMap: Record<string, Channel | undefined> = {}
    channels.forEach((channel: Channel) => {
      channelMap[`${channel.metadata.namespace}/${channel.metadata.name}`] = channel
    })
    return channelMap
  }

  const getAnnotations = (item?: AnnotatedResource): Record<string, string> => item?.metadata?.annotations ?? {}
  const getHostingSubscription = (annotations: Record<string, string>): string | undefined =>
    annotations['apps.open-cluster-management.io/hosting-subscription']
  let hostingSubscription = getHostingSubscription(annotations)
  if (!hostingSubscription) {
    // check if this policy was deployed by a Helm release
    const releaseNamespace = annotations['meta.helm.sh/release-namespace']
    const releaseName = annotations['meta.helm.sh/release-name']
    if (releaseNamespace && releaseName) {
      const helmReleaseMap = getHelmReleaseMap(helmReleases)
      const helmRelease = helmReleaseMap.get(`${releaseNamespace}/${releaseName}`)
      const helmReleaseAnnotations = getAnnotations(helmRelease)
      hostingSubscription = getHostingSubscription(helmReleaseAnnotations)
    }
  }
  if (hostingSubscription) {
    const subscriptionMap = getSubscriptionMap(subscriptions)
    const channelMap = getChannelMap(channels)
    const subscription = subscriptionMap[hostingSubscription]
    const channel = channelMap[subscription?.spec.channel ?? '']
    if (subscription && channel) {
      const subscriptionAnnotations = getAnnotations(subscription)
      const getGitAnnotation = (annotations: Record<string, string>, name: string) =>
        annotations[`apps.open-cluster-management.io/git-${name}`] ||
        annotations[`apps.open-cluster-management.io/github-${name}`]
      return {
        bucketPath: subscriptionAnnotations['apps.open-cluster-management.io/bucket-path'],
        gitPath: getGitAnnotation(subscriptionAnnotations, 'path'),
        gitBranch: getGitAnnotation(subscriptionAnnotations, 'branch'),
        gitCommit: getGitAnnotation(subscriptionAnnotations, 'commit'),
        type: channel.spec.type ?? '',
        pathName: channel.spec.pathname ?? '',
        package: subscription.spec.name ?? '',
        packageFilterVersion: subscription.spec.packageFilter?.version ?? '',
      }
    }
  }
  return null
}

export const getSourceText = (
  policySource: ResolvedPolicySource | null,
  isExternal: boolean,
  t: (key: SourceTextKey) => string
): string => {
  if (policySource?.type) {
    const channelType = policySource.type.toLowerCase()
    const normalizedChannelType: string = channelType === 'github' ? 'git' : channelType
    return normalizedChannelType.charAt(0).toUpperCase() + normalizedChannelType.slice(1)
  } else if (isExternal) {
    return t('External')
  } else {
    return t('Local')
  }
}

export const parseStringMap = (anoString: string): { [key: string]: string } => {
  const parsed = anoString?.split('; ') ?? []
  const result: { [key: string]: string } = {}
  for (const keyEqualVal of parsed) {
    const kv = keyEqualVal.split('=')
    if (kv.length == 2) {
      result[kv[0]] = kv[1]
    }
  }

  return result
}

export const parseDiscoveredPolicies = <T>(data: T): T => {
  return JSON.parse(JSON.stringify(data), (k, v: string) => {
    if (['disabled', '_isExternal', '_hubClusterResource', 'deploymentAvailable', 'upgradeAvailable'].includes(k)) {
      if (v === 'true') return true
      return v === 'false' ? false : v
    }

    if (k === 'totalViolations') {
      return Number.parseInt(v)
    }

    return v
  }) as T
}
