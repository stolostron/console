/* Copyright Contributors to the Open Cluster Management project */

import { css } from '@emotion/css'
import {
  Button,
  Card,
  CardBody,
  CardTitle,
  Icon,
  Label,
  PageSection,
  Spinner,
  Tooltip,
  TreeView,
  type TreeViewDataItem,
} from '@patternfly/react-core'
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  QuestionCircleIcon,
} from '@patternfly/react-icons'
import type { TFunction } from 'i18next'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { generatePath, Link, useParams } from 'react-router'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { PluginDataContext } from '../../../../../lib/PluginDataContext'
import { NavigationPath } from '../../../../../NavigationPath'
import type { IResource, Policy } from '../../../../../resources'
import { ResourceErrorCode, getResource } from '../../../../../resources/utils/resource-request'
import { fleetResourceRequest } from '../../../../../resources/utils/fleet-resource-request'
import { managedClusterProxyRequest } from '../../../../../resources/utils/managed-cluster-proxy-request'
import { useSharedAtoms, useSharedValue } from '../../../../../shared-atoms'
import { AcmAlert } from '../../../../../ui-components'
import { addPolicyBreadcrumbParent } from '../../policyDetailsBreadcrumb'
import {
  evaluateDependency,
  normalizePolicyDependencyBranches,
  normalizePolicyTemplateDependencies,
  type DependencyEvaluation,
  type DependencyReadErrorKind,
  type DependencyResourceLocation,
  type NormalizedDependencyReference,
  type PolicyTemplateDependencyGroup,
} from '../../policyDependencyEvaluation'
import {
  appendTreeNodeId,
  createConcurrencyLimiter,
  dependencyResourceKey,
  isDependencyCycle,
  mapWithConcurrency,
  policyDependencyResourceKey,
} from '../../policyDependencyTree'
import { useTemplateDetailsContext } from './PolicyTemplateDetailsPage'

const HUB_CLUSTER_NAME = 'local-cluster'
const CLUSTER_LABEL = 'policy.open-cluster-management.io/cluster-name'
const MAX_CONCURRENT_READS = 4
const MAX_DEFAULT_EXPANDED_PROBLEM_POLICIES = 3
const VISIBLE_PROBLEM_DEPENDENCY_LIMIT = 3
const dependencyTreeClass = css({
  '& .pf-v6-c-tree-view__node': { flex: '0 1 auto', paddingInlineEnd: 0 },
  '& .pf-v6-c-tree-view__action': { marginInlineStart: '0.5rem', marginInlineEnd: 0 },
  // Keep the tree toggle direction consistent with the design: right when collapsed, down when expanded.
  '& .pf-v6-c-tree-view__list-item .pf-v6-c-tree-view__node-toggle-icon': {
    '--pf-v6-c-tree-view__node-toggle-icon--Rotate': '0deg',
    scale: '1 1',
  },
  '& .pf-v6-c-tree-view__list-item.pf-m-expanded > .pf-v6-c-tree-view__content .pf-v6-c-tree-view__node-toggle-icon': {
    '--pf-v6-c-tree-view__node-toggle-icon--Rotate': '90deg',
  },
})
const dependencyCardTitleClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
})

interface DependencyResourceRead {
  resource?: IResource
  errorKind?: DependencyReadErrorKind
}

interface EvaluatedDependencyRead extends DependencyResourceRead {
  evaluation: DependencyEvaluation
}

type DependencyReadCache = Map<string, Promise<DependencyResourceRead>>
type DependencyResourceReader = (
  reference: NormalizedDependencyReference,
  cache?: DependencyReadCache
) => Promise<DependencyResourceRead>

type DependencyNodeState =
  'reading' | 'ready' | 'loading-children' | 'loaded' | 'empty' | 'read-failed' | 'cycle' | 'leaf'

interface RootTreeNode {
  type: 'root'
  id: string
  name: string
  kind: string
  children: TreeNode[]
}

interface DependencyTreeNode {
  type: 'dependency'
  id: string
  reference: NormalizedDependencyReference
  ancestors: string[]
  state: DependencyNodeState
  evaluation?: DependencyEvaluation
  resource?: IResource
  errorKind?: DependencyReadErrorKind
  children: TreeNode[]
}

interface TemplateGroupTreeNode {
  type: 'template-group'
  id: string
  group: PolicyTemplateDependencyGroup
  ancestors: string[]
  state: 'unloaded' | 'loading' | 'loaded' | 'empty'
  children: TreeNode[]
}

interface MessageTreeNode {
  type: 'message'
  id: string
  message: 'expand' | 'loading' | 'empty' | 'cycle'
  children: TreeNode[]
}

type TreeNode = RootTreeNode | DependencyTreeNode | TemplateGroupTreeNode | MessageTreeNode

interface DependencySummaryTreeNode {
  type: 'summary'
  id: string
  summaryType: 'met' | 'additional'
  children: DependencyTreeNode[]
}

type DisplayTreeNode = TreeNode | DependencySummaryTreeNode

function getErrorKind(error: unknown): DependencyReadErrorKind {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (code === ResourceErrorCode.NotFound) return 'not-found'
    if (code === ResourceErrorCode.Forbidden) return 'forbidden'
  }
  return 'unknown'
}

function getKindAbbreviation(kind: string): string {
  return kind.match(/[A-Z]/g)?.join('') ?? kind.slice(0, 2).toUpperCase()
}

function renderKindBadge(kind: string) {
  return (
    <Tooltip content={kind} trigger="mouseenter">
      <span
        aria-label={kind}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: '1.5rem',
          height: '1.5rem',
          padding: '0 0.25rem',
          borderRadius: '999px',
          backgroundColor: kind === 'Policy' ? '#8b72d1' : '#3285f6',
          color: 'white',
          fontSize: '0.75rem',
          fontWeight: 600,
          lineHeight: 1,
        }}
      >
        {getKindAbbreviation(kind)}
      </span>
    </Tooltip>
  )
}

function getDependencyDisplayName(reference: NormalizedDependencyReference): string {
  if (reference.kind !== 'Policy') return reference.name

  const namespace = reference.declaredNamespace ?? reference.sourcePolicyNamespace
  if (!namespace) return reference.name

  const prefix = `${namespace}.`
  if (!reference.name.startsWith(prefix)) return reference.name
  return reference.name.slice(prefix.length)
}

function getResourceYAMLHref(reference: NormalizedDependencyReference): string {
  const query = new URLSearchParams({
    cluster: reference.lookup.clusterName,
    kind: reference.kind,
    apiversion: reference.apiVersion,
    name: reference.lookup.name,
  })
  if (reference.lookup.namespace) query.set('namespace', reference.lookup.namespace)
  return `${NavigationPath.resourceYAML}?${query.toString()}`
}

function getDependencyDetailsHref(
  reference: NormalizedDependencyReference,
  managedClusterName: string,
  currentPolicyNamespace: string,
  currentPolicyName: string,
  resource: IResource
): string | undefined {
  if (reference.lookup.type === 'policy') {
    return addPolicyBreadcrumbParent(
      generatePath(NavigationPath.policyDetails, {
        namespace: reference.declaredNamespace ?? reference.sourcePolicyNamespace ?? currentPolicyNamespace,
        name: getDependencyDisplayName(reference),
      }),
      {
        namespace: reference.ownerPolicyNamespace ?? currentPolicyNamespace,
        name: reference.ownerPolicyName ?? currentPolicyName,
      }
    )
  }
  if (reference.lookup.type !== 'resource') return undefined

  const versionSeparator = reference.apiVersion.indexOf('/')
  const apiGroup = versionSeparator < 0 ? undefined : reference.apiVersion.slice(0, versionSeparator)
  const apiVersion = versionSeparator < 0 ? reference.apiVersion : reference.apiVersion.slice(versionSeparator + 1)
  const owningPolicy = resource.metadata?.labels?.['policy.open-cluster-management.io/policy']
  const ownerSeparator = owningPolicy?.indexOf('.') ?? -1
  if (!owningPolicy || ownerSeparator <= 0 || ownerSeparator === owningPolicy.length - 1) {
    return getResourceYAMLHref(reference)
  }

  return generatePath(NavigationPath.policyTemplateDetails, {
    namespace: owningPolicy.slice(0, ownerSeparator),
    name: owningPolicy.slice(ownerSeparator + 1),
    clusterName: managedClusterName,
    apiGroup,
    apiVersion,
    kind: reference.kind,
    templateName: reference.lookup.name,
  })
}

async function requestDependencyResource(reference: NormalizedDependencyReference): Promise<DependencyResourceRead> {
  if (reference.lookup.type === 'unsupported') return { errorKind: 'unknown' }

  try {
    let resource: IResource | { errorMessage: string; errorKind?: DependencyReadErrorKind }
    if (reference.lookup.type === 'policy') {
      resource = await getResource<IResource>({
        apiVersion: reference.apiVersion,
        kind: reference.kind,
        metadata: { name: reference.lookup.name, namespace: reference.lookup.namespace },
      }).promise
    } else {
      resource = await fleetResourceRequest('GET', reference.lookup.clusterName, {
        apiVersion: reference.apiVersion,
        kind: reference.kind,
        name: reference.lookup.name,
        namespace: reference.lookup.namespace,
      })
    }

    if ('errorMessage' in resource) {
      if (
        reference.lookup.type !== 'resource' ||
        (resource.errorKind !== undefined && resource.errorKind !== 'not-found')
      ) {
        return { errorKind: resource.errorKind ?? 'unknown' }
      }

      // A ManagedClusterView create can itself fail with 404. Confirm the target through the proxy before
      // treating any fleet not-found result as a missing resource.
      const proxyRead = await managedClusterProxyRequest('GET', reference.lookup.clusterName, {
        apiVersion: reference.apiVersion,
        kind: reference.kind,
        name: reference.lookup.name,
        namespace: reference.lookup.namespace,
      })
      if ('errorMessage' in proxyRead) return { errorKind: proxyRead.errorKind ?? 'unknown' }
      return { resource: proxyRead }
    }
    return { resource }
  } catch (error) {
    return { errorKind: getErrorKind(error) }
  }
}

function evaluateResourceRead(
  reference: NormalizedDependencyReference,
  read: DependencyResourceRead
): EvaluatedDependencyRead {
  const observed = (read.resource?.status as { compliant?: string } | undefined)?.compliant
  const severity = (read.resource as { spec?: { severity?: string } } | undefined)?.spec?.severity
  return {
    ...read,
    evaluation: {
      reference,
      observed,
      result: evaluateDependency(reference, observed, read.errorKind),
      severity,
    },
  }
}

function getTranslatedSeverity(severity: string | undefined, t: TFunction): string | undefined {
  if (!severity) return undefined

  const severityLabels: Record<string, string> = {
    low: t('Low'),
    medium: t('Medium'),
    high: t('High'),
    critical: t('Critical'),
  }
  return severityLabels[severity.toLowerCase()] ?? severity
}

async function requestAndEvaluateDependency(
  reference: NormalizedDependencyReference,
  cache: DependencyReadCache,
  requestResource: DependencyResourceReader
): Promise<EvaluatedDependencyRead> {
  const resourceRead = await requestResource(reference, cache)
  return evaluateResourceRead(reference, resourceRead)
}

function dependencyName(node: DependencyTreeNode): string {
  return getDependencyDisplayName(node.reference)
}

function compareDependencyNames(left: DependencyTreeNode, right: DependencyTreeNode): number {
  return dependencyName(left).localeCompare(dependencyName(right))
}

function compareProblemDependencies(left: DependencyTreeNode, right: DependencyTreeNode): number {
  const priority: Record<DependencyEvaluation['result'], number> = { unmet: 0, missing: 1, unknown: 2, met: 3 }
  return (
    priority[left.evaluation?.result ?? 'unknown'] - priority[right.evaluation?.result ?? 'unknown'] ||
    compareDependencyNames(left, right)
  )
}

function getDependencyNodeState(cycle: boolean, read?: EvaluatedDependencyRead): DependencyNodeState {
  if (cycle) return 'cycle'
  if (read?.resource?.kind === 'Policy') return 'ready'
  if (read?.resource) return 'leaf'
  if (!read) return 'reading'
  if (read.errorKind === 'unknown' || read.errorKind === 'forbidden') return 'read-failed'
  return 'leaf'
}

function makeDependencyNodes(
  references: NormalizedDependencyReference[],
  results: EvaluatedDependencyRead[],
  parentId: string,
  ancestors: string[]
): DependencyTreeNode[] {
  return references.map((reference, index) =>
    makeDependencyNode(reference, appendTreeNodeId(parentId, index, reference.id), ancestors, results[index])
  )
}

function makePolicyDependencyChildren(
  branches: ReturnType<typeof normalizePolicyDependencyBranches>,
  results: EvaluatedDependencyRead[],
  parentId: string,
  ancestors: string[]
): TreeNode[] {
  const children: TreeNode[] = makeDependencyNodes(branches.policyWide, results, parentId, ancestors)
  branches.templates.forEach((group) => {
    children.push({
      type: 'template-group',
      id: appendTreeNodeId(parentId, group.id),
      group,
      ancestors,
      state: 'unloaded',
      children: [],
    })
  })
  return children
}

function markDependencyNodeLoading(node: TreeNode): TreeNode {
  if (node.type !== 'dependency') return node
  return { ...node, state: 'loading-children', children: [makeMessage(`${node.id}-loading`, 'loading')] }
}

function markTemplateGroupLoading(node: TreeNode): TreeNode {
  if (node.type !== 'template-group') return node
  return { ...node, state: 'loading', children: [makeMessage(`${node.id}-loading`, 'loading')] }
}

function markDependencyNodeEmpty(node: TreeNode): TreeNode {
  if (node.type !== 'dependency') return node
  return { ...node, state: 'empty', children: [makeMessage(`${node.id}-empty`, 'empty')] }
}

function markTreeNodeLoaded(node: TreeNode, parentId: string, children: TreeNode[]): TreeNode {
  const loadedChildren = children.length ? children : [makeMessage(`${parentId}-empty`, 'empty')]
  if (node.type === 'dependency') return { ...node, state: 'loaded', children: loadedChildren }
  if (node.type === 'template-group') return { ...node, state: 'loaded', children: loadedChildren }
  return node
}

function getDependencyPresentation(
  nodes: TreeNode[],
  showAll: boolean
): { nodes: DisplayTreeNode[]; hiddenCount: number } {
  const dependencies = nodes.filter((node): node is DependencyTreeNode => node.type === 'dependency')
  const otherNodes = nodes.filter((node) => node.type !== 'dependency')
  if (dependencies.length === 0) return { nodes, hiddenCount: 0 }

  const problems = dependencies.filter((node) => node.evaluation?.result !== 'met')
  problems.sort(compareProblemDependencies)
  const met = dependencies.filter((node) => node.evaluation?.result === 'met')
  met.sort(compareDependencyNames)
  const areEvaluationsReady = dependencies.every((node) => node.evaluation !== undefined)
  const isAtScale = areEvaluationsReady && dependencies.length > VISIBLE_PROBLEM_DEPENDENCY_LIMIT && problems.length > 0
  if (!isAtScale) {
    const alphabetizedDependencies = [...dependencies]
    alphabetizedDependencies.sort(compareDependencyNames)
    return { nodes: [...alphabetizedDependencies, ...otherNodes], hiddenCount: 0 }
  }

  const visibleProblems = problems.slice(0, VISIBLE_PROBLEM_DEPENDENCY_LIMIT)
  const additionalProblems = problems.slice(VISIBLE_PROBLEM_DEPENDENCY_LIMIT)
  const hiddenCount = additionalProblems.length + met.length
  if (showAll) {
    return {
      nodes: [...visibleProblems, ...additionalProblems, ...met, ...otherNodes],
      hiddenCount,
    }
  }

  const summaries: DependencySummaryTreeNode[] = []
  if (additionalProblems.length > 0) {
    summaries.push({
      type: 'summary',
      id: appendTreeNodeId(additionalProblems[0].id, 'additional-dependencies'),
      summaryType: 'additional',
      children: additionalProblems,
    })
  }
  if (met.length > 0) {
    summaries.push({
      type: 'summary',
      id: appendTreeNodeId(met[0].id, 'met-dependencies'),
      summaryType: 'met',
      children: met,
    })
  }
  return { nodes: [...visibleProblems, ...summaries, ...otherNodes], hiddenCount }
}

function countCollapsedDependencies(nodes: TreeNode[]): number {
  const { hiddenCount } = getDependencyPresentation(nodes, false)
  return hiddenCount + nodes.reduce((total, node) => total + countCollapsedDependencies(node.children as TreeNode[]), 0)
}

function getVisibleDependencyNodes(nodes: TreeNode[]): DependencyTreeNode[] {
  const { nodes: presentedNodes } = getDependencyPresentation(nodes, false)
  return presentedNodes.flatMap((node) => {
    if (node.type === 'summary') return []
    if (node.type === 'dependency') return [node, ...getVisibleDependencyNodes(node.children)]
    return getVisibleDependencyNodes(node.children as TreeNode[])
  })
}

function policyHasDependencies(
  policy: Policy,
  sourcePolicyNamespace: string,
  location: DependencyResourceLocation
): boolean {
  const branches = normalizePolicyDependencyBranches(policy, sourcePolicyNamespace, location, true)
  return branches.policyWide.length > 0 || branches.templates.some((group) => group.references.length > 0)
}

function makeMessage(id: string, message: MessageTreeNode['message']): MessageTreeNode {
  return { type: 'message', id, message, children: [] }
}

function makeDependencyNode(
  reference: NormalizedDependencyReference,
  id: string,
  ancestors: string[],
  read?: EvaluatedDependencyRead
): DependencyTreeNode {
  const cycle = isDependencyCycle(reference, ancestors)
  const state = getDependencyNodeState(cycle, read)

  return {
    type: 'dependency',
    id,
    reference,
    ancestors,
    state,
    evaluation: read?.evaluation,
    resource: read?.resource,
    errorKind: read?.errorKind,
    children: [],
  }
}

function syncWatchedPolicyResources(
  nodes: TreeNode[],
  watchedPolicies: Map<string, Policy>,
  cache: DependencyReadCache
): TreeNode[] {
  let changed = false
  const synchronizedNodes = nodes.map((node) => {
    const children = syncWatchedPolicyResources(node.children as TreeNode[], watchedPolicies, cache)
    const childrenChanged = children !== node.children
    if (node.type !== 'dependency') {
      if (!childrenChanged) return node
      changed = true
      return { ...node, children }
    }

    const key = dependencyResourceKey(node.reference)
    const watchedPolicy = watchedPolicies.get(key)
    if (!watchedPolicy) {
      if (!childrenChanged) return node
      changed = true
      return { ...node, children }
    }

    const resourceRead = { resource: watchedPolicy }
    const evaluation = evaluateResourceRead(node.reference, resourceRead).evaluation
    const state = node.state === 'reading' || node.state === 'read-failed' ? 'ready' : node.state
    cache.set(key, Promise.resolve(resourceRead))

    if (
      !childrenChanged &&
      node.resource === watchedPolicy &&
      node.evaluation?.observed === evaluation.observed &&
      node.evaluation?.result === evaluation.result &&
      node.evaluation?.severity === evaluation.severity &&
      node.state === state &&
      node.errorKind === undefined
    ) {
      return node
    }

    changed = true
    return { ...node, state, resource: watchedPolicy, evaluation, errorKind: undefined, children }
  })

  return changed ? synchronizedNodes : nodes
}

function findTreeNode(nodes: TreeNode[], id: string): TreeNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node
    const found = findTreeNode(node.children as TreeNode[], id)
    if (found) return found
  }
  return undefined
}

function updateTreeNode(nodes: TreeNode[], id: string, update: (node: TreeNode) => TreeNode): TreeNode[] {
  return nodes.map((node) => {
    if (node.id === id) return update(node)
    if (!node.children.length) return node
    const children = updateTreeNode(node.children as TreeNode[], id, update)
    return children.some((child, index) => child !== node.children[index]) ? { ...node, children } : node
  })
}

export function PolicyTemplateDependencies() {
  const { t } = useTranslation()
  const { policiesState } = useSharedAtoms()
  const policies = useSharedValue(policiesState)
  const { loadCompleted } = useContext(PluginDataContext)
  const { clusterName, templateClusterName, templateNamespace, policyFrameworkNamespace, hasParentPolicy } =
    useTemplateDetailsContext()
  const {
    namespace: policyNamespace = '',
    name: policyName = '',
    apiGroup = '',
    apiVersion = '',
    kind = '',
    templateName = '',
  } = useParams()
  const [treeNodes, setTreeNodes] = useState<TreeNode[]>([])
  const [showAllDependencies, setShowAllDependencies] = useState(false)
  const [defaultExpandedNodeIds, setDefaultExpandedNodeIds] = useState<Set<string>>(new Set())
  const [loadedReferenceSignature, setLoadedReferenceSignature] = useState('')
  const cacheRef = useRef<Map<string, Promise<DependencyResourceRead>>>(new Map())
  const generationRef = useRef(0)
  const defaultExpandedNodeIdsRef = useRef<Set<string>>(new Set())
  const requestLimiter = useMemo(() => createConcurrencyLimiter(MAX_CONCURRENT_READS), [])

  const propagatedPolicy = useMemo(
    () =>
      policies.find(
        (policy: Policy) =>
          policy.metadata.namespace === clusterName &&
          policy.metadata.name === `${policyNamespace}.${policyName}` &&
          (!policy.metadata.labels?.[CLUSTER_LABEL] || policy.metadata.labels[CLUSTER_LABEL] === clusterName)
      ),
    [policies, clusterName, policyNamespace, policyName]
  )

  const location = useMemo<DependencyResourceLocation>(
    () => ({
      managedClusterName: clusterName,
      hubClusterName: HUB_CLUSTER_NAME,
      resourceClusterName: templateClusterName ?? clusterName,
      resourceNamespace: templateNamespace ?? clusterName,
      policyFrameworkNamespace: policyFrameworkNamespace ?? clusterName,
    }),
    [clusterName, templateClusterName, templateNamespace, policyFrameworkNamespace]
  )
  const watchedPolicies = useMemo(() => {
    const policiesByResourceKey = new Map<string, Policy>()
    policies.forEach((policy: Policy) => {
      if (!policy.metadata.name || policy.metadata.namespace !== location.managedClusterName) return
      policiesByResourceKey.set(policyDependencyResourceKey(policy.metadata.name, location), policy)
    })
    return policiesByResourceKey
  }, [policies, location])
  const watchedPoliciesRef = useRef(watchedPolicies)
  watchedPoliciesRef.current = watchedPolicies

  const references = useMemo(
    () =>
      propagatedPolicy &&
      normalizePolicyTemplateDependencies(
        propagatedPolicy,
        policyNamespace,
        { apiVersion: apiGroup ? `${apiGroup}/${apiVersion}` : apiVersion, kind, name: templateName },
        location,
        true
      ),
    [propagatedPolicy, policyNamespace, apiGroup, apiVersion, kind, templateName, location]
  )
  const propagatedPolicyRef = useRef(propagatedPolicy)
  propagatedPolicyRef.current = propagatedPolicy
  const referencesRef = useRef(references)
  referencesRef.current = references
  const referencesSignature = JSON.stringify(references ?? null)

  const requestCachedResource = useCallback(
    async (reference: NormalizedDependencyReference, cache = cacheRef.current) => {
      const key = dependencyResourceKey(reference)
      let request = cache.get(key)
      if (!request) {
        request = requestLimiter(() => requestDependencyResource(reference))
        cache.set(key, request)
      }

      const result = await request
      if (!result.resource) cache.delete(key)
      return result
    },
    [requestLimiter]
  )

  useEffect(() => {
    const generation = ++generationRef.current
    cacheRef.current = new Map()
    setShowAllDependencies(false)
    defaultExpandedNodeIdsRef.current = new Set()
    setDefaultExpandedNodeIds(new Set())
    const currentPolicy = propagatedPolicyRef.current
    const currentReferences = referencesRef.current

    if (!currentPolicy || !currentReferences?.length) {
      setTreeNodes([])
      setLoadedReferenceSignature(referencesSignature)
      return () => {
        generationRef.current += 1
      }
    }

    const sourcePolicyName = `${policyNamespace}.${policyName}`
    const sourcePolicyKey = policyDependencyResourceKey(sourcePolicyName, location)
    const requestCache = cacheRef.current
    const initialChildren = currentReferences.map((reference, index) =>
      makeDependencyNode(reference, appendTreeNodeId('policy-root', index, reference.id), [sourcePolicyKey])
    )
    setTreeNodes([
      {
        type: 'root',
        id: 'policy-root',
        name: templateName,
        kind,
        children: initialChildren,
      },
    ])
    setLoadedReferenceSignature(referencesSignature)

    void mapWithConcurrency(currentReferences, MAX_CONCURRENT_READS, (reference) =>
      requestAndEvaluateDependency(reference, requestCache, requestCachedResource)
    ).then((results) => {
      if (generationRef.current !== generation) return
      setTreeNodes((current) => {
        const updatedTree = updateTreeNode(current, 'policy-root', (node) => {
          if (node.type !== 'root') return node
          return {
            ...node,
            children: makeDependencyNodes(currentReferences, results, 'policy-root', [sourcePolicyKey]),
          }
        })
        return syncWatchedPolicyResources(updatedTree, watchedPoliciesRef.current, requestCache)
      })
    })

    return () => {
      generationRef.current += 1
    }
  }, [referencesSignature, policyNamespace, policyName, kind, templateName, location, requestCachedResource])

  useEffect(() => {
    setTreeNodes((current) => syncWatchedPolicyResources(current, watchedPolicies, cacheRef.current))
  }, [treeNodes, watchedPolicies])

  const readBatch = useCallback(
    async (referencesToRead: NormalizedDependencyReference[], ancestors: string[], parentId: string) => {
      const generation = generationRef.current
      const requestCache = cacheRef.current
      const results = await mapWithConcurrency(referencesToRead, MAX_CONCURRENT_READS, (reference) =>
        requestAndEvaluateDependency(reference, requestCache, requestCachedResource)
      )
      if (generationRef.current !== generation) return

      const children = makeDependencyNodes(referencesToRead, results, parentId, ancestors)
      setTreeNodes((current) =>
        updateTreeNode(current, parentId, (node) => markTreeNodeLoaded(node, parentId, children))
      )
    },
    [requestCachedResource]
  )

  const loadPolicyChildren = useCallback(
    async (
      node: DependencyTreeNode,
      branches: ReturnType<typeof normalizePolicyDependencyBranches>,
      ancestors: string[]
    ) => {
      const generation = generationRef.current
      const requestCache = cacheRef.current
      const results = await mapWithConcurrency(branches.policyWide, MAX_CONCURRENT_READS, (reference) =>
        requestAndEvaluateDependency(reference, requestCache, requestCachedResource)
      )
      if (generationRef.current !== generation) return

      if (branches.policyWide.length === 0 && branches.templates.length === 0) {
        setTreeNodes((current) => updateTreeNode(current, node.id, markDependencyNodeEmpty))
        return
      }

      const children = makePolicyDependencyChildren(branches, results, node.id, ancestors)
      setTreeNodes((current) =>
        updateTreeNode(current, node.id, (candidate) => markTreeNodeLoaded(candidate, node.id, children))
      )
    },
    [requestCachedResource]
  )

  const expandTemplateGroup = useCallback(
    (node: TemplateGroupTreeNode) => {
      if (node.state !== 'unloaded') return
      setTreeNodes((current) => updateTreeNode(current, node.id, markTemplateGroupLoading))
      void readBatch(node.group.references, node.ancestors, node.id)
    },
    [readBatch]
  )

  const expandPolicyDependency = useCallback(
    (node: DependencyTreeNode) => {
      if (node.state !== 'ready' || node.resource?.kind !== 'Policy') return

      const referenceKey = dependencyResourceKey(node.reference)
      const ancestors = [...node.ancestors, referenceKey]
      setTreeNodes((current) => updateTreeNode(current, node.id, markDependencyNodeLoading))

      const branches = normalizePolicyDependencyBranches(
        node.resource as Policy,
        node.reference.sourcePolicyNamespace ?? node.reference.declaredNamespace ?? policyNamespace,
        location,
        true
      )
      void loadPolicyChildren(node, branches, ancestors)
    },
    [loadPolicyChildren, location, policyNamespace]
  )

  const handleExpand = useCallback(
    (_event: React.MouseEvent, item: TreeViewDataItem) => {
      if (!item.id) return
      const node = findTreeNode(treeNodes, item.id)
      if (!node) return

      if (node.type === 'template-group') {
        expandTemplateGroup(node)
        return
      }
      if (node.type === 'dependency') expandPolicyDependency(node)
    },
    [treeNodes, expandTemplateGroup, expandPolicyDependency]
  )

  useEffect(() => {
    if (loadedReferenceSignature !== referencesSignature) return
    const remaining = MAX_DEFAULT_EXPANDED_PROBLEM_POLICIES - defaultExpandedNodeIdsRef.current.size
    if (remaining <= 0) return

    const nodesToExpand = getVisibleDependencyNodes(treeNodes)
      .filter((node) => {
        if (
          node.evaluation?.result !== 'unmet' ||
          node.state !== 'ready' ||
          node.resource?.kind !== 'Policy' ||
          defaultExpandedNodeIdsRef.current.has(node.id)
        ) {
          return false
        }
        return policyHasDependencies(
          node.resource as Policy,
          node.reference.sourcePolicyNamespace ?? node.reference.declaredNamespace ?? policyNamespace,
          location
        )
      })
      .slice(0, remaining)

    if (nodesToExpand.length === 0) return

    const expandedNodeIds = new Set(defaultExpandedNodeIdsRef.current)
    nodesToExpand.forEach((node) => expandedNodeIds.add(node.id))
    defaultExpandedNodeIdsRef.current = expandedNodeIds
    setDefaultExpandedNodeIds(expandedNodeIds)
    nodesToExpand.forEach((node) => {
      handleExpand({} as React.MouseEvent, { id: node.id } as TreeViewDataItem)
    })
  }, [treeNodes, handleExpand, loadedReferenceSignature, referencesSignature, location, policyNamespace])

  const retryDependency = useCallback(
    async (nodeId: string) => {
      const node = findTreeNode(treeNodes, nodeId)
      if (node?.type !== 'dependency') return
      const generation = generationRef.current
      setTreeNodes((current) =>
        updateTreeNode(current, nodeId, (candidate) =>
          candidate.type === 'dependency' ? { ...candidate, state: 'reading', errorKind: undefined } : candidate
        )
      )
      const resourceRead = await requestCachedResource(node.reference, cacheRef.current)
      if (generationRef.current !== generation) return
      const result = evaluateResourceRead(node.reference, resourceRead)
      setTreeNodes((current) =>
        updateTreeNode(current, nodeId, (candidate) =>
          candidate.type === 'dependency'
            ? makeDependencyNode(candidate.reference, candidate.id, candidate.ancestors, result)
            : candidate
        )
      )
    },
    [treeNodes, requestCachedResource]
  )

  const hasPolicyContext = hasParentPolicy ?? Boolean(policyNamespace && policyName)

  const requiredLabel = useCallback(
    (reference: NormalizedDependencyReference) => {
      switch (reference.required) {
        case 'Compliant':
          return t('Compliant')
        case 'NonCompliant':
          return t('NonCompliant')
        case 'Pending':
          return t('Pending')
      }
    },
    [t]
  )

  const observedLabel = useCallback(
    (evaluation?: DependencyEvaluation) => {
      if (!evaluation || evaluation.result === 'unknown') return t('Unknown')
      if (evaluation.result === 'missing') return t('Missing')
      switch (evaluation.observed) {
        case 'Compliant':
          return t('Compliant')
        case 'NonCompliant':
          return t('NonCompliant')
        case 'Pending':
          return t('Pending')
        default:
          return t('Unknown')
      }
    },
    [t]
  )

  const treeData = useMemo<TreeViewDataItem[]>(() => {
    function toTreeViewItem(node: DisplayTreeNode): TreeViewDataItem {
      switch (node.type) {
        case 'message':
          return getMessageTreeViewItem(node)
        case 'root':
          return getRootTreeViewItem(node)
        case 'summary':
          return getSummaryTreeViewItem(node)
        case 'template-group':
          return getTemplateGroupTreeViewItem(node)
        case 'dependency':
          return getDependencyTreeViewItem(node)
      }
    }

    function toTreeViewItems(nodes: TreeNode[]): TreeViewDataItem[] {
      const presented = getDependencyPresentation(nodes, showAllDependencies)
      return presented.nodes.map(toTreeViewItem)
    }

    function getMessageTreeViewItem(node: MessageTreeNode): TreeViewDataItem {
      const message = {
        expand: t('Expand to load dependencies'),
        loading: t('Loading dependencies'),
        empty: t('No dependencies'),
        cycle: t('Cycle detected'),
      }[node.message]
      return { id: node.id, name: message }
    }

    function getRootTreeViewItem(node: RootTreeNode): TreeViewDataItem {
      return {
        id: node.id,
        name: (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            {renderKindBadge(node.kind)}
            <span>{node.name}</span>
          </span>
        ),
        defaultExpanded: true,
        children: toTreeViewItems(node.children),
      }
    }

    function getSummaryTreeViewItem(node: DependencySummaryTreeNode): TreeViewDataItem {
      const count = node.children.length
      const name =
        node.summaryType === 'met'
          ? t('{{count}} met dependency', { count })
          : t('{{count}} more dependency', { count })
      return { id: node.id, name, children: toTreeViewItems(node.children) }
    }

    function getTemplateGroupTreeViewItem(node: TemplateGroupTreeNode): TreeViewDataItem {
      const hasPlaceholder = node.state === 'unloaded' || node.state === 'loading'
      let children: TreeViewDataItem[] | undefined
      if (node.children.length > 0) {
        children = toTreeViewItems(node.children)
      } else if (hasPlaceholder) {
        children = [toTreeViewItem(makeMessage(`${node.id}-expand`, 'expand'))]
      }
      return {
        id: node.id,
        name: t('{{kind}} template: {{name}}', { kind: node.group.template.kind, name: node.group.template.name }),
        children,
      }
    }

    function canExpandDependency(node: DependencyTreeNode): boolean {
      if (node.state === 'loading-children') return true
      if (node.state !== 'ready' || node.resource?.kind !== 'Policy') return false
      const policyResource = node.resource as Policy
      const sourceNamespace =
        node.reference.sourcePolicyNamespace ?? node.reference.declaredNamespace ?? policyNamespace
      return Boolean(policyResource.spec && policyHasDependencies(policyResource, sourceNamespace, location))
    }

    function getDependencyChildren(node: DependencyTreeNode): TreeViewDataItem[] | undefined {
      if (node.children.length > 0) return toTreeViewItems(node.children)
      if (!canExpandDependency(node)) return undefined
      const placeholderMessage = node.state === 'ready' ? 'expand' : 'loading'
      return [toTreeViewItem(makeMessage(`${node.id}-expand`, placeholderMessage))]
    }

    function getStatusPill(observed: string): React.ReactNode {
      const status: Record<string, { color: 'green' | 'red' | 'orange'; icon: React.ReactNode }> = {
        [t('Compliant')]: {
          color: 'green',
          icon: (
            <Icon status="success">
              <CheckCircleIcon />
            </Icon>
          ),
        },
        [t('NonCompliant')]: {
          color: 'red',
          icon: (
            <Icon status="danger">
              <ExclamationCircleIcon />
            </Icon>
          ),
        },
        [t('Pending')]: {
          color: 'orange',
          icon: (
            <Icon status="warning">
              <ExclamationTriangleIcon />
            </Icon>
          ),
        },
      }
      const presentation = status[observed]
      return (
        <Label
          color={presentation?.color ?? 'grey'}
          variant="outline"
          icon={presentation?.icon ?? <QuestionCircleIcon />}
          style={{ verticalAlign: 'middle' }}
        >
          {observed}
        </Label>
      )
    }

    function getExpectedTooltip(expected: string | undefined, evaluation?: DependencyEvaluation): string | undefined {
      if (!expected) return undefined
      const severity = getTranslatedSeverity(evaluation?.severity, t)
      if (!severity) return t('Expects {{state}}', { state: expected })
      return t('Expects {{state}}. Severity: {{severity}}', { state: expected, severity })
    }

    function getDependencyName(
      node: DependencyTreeNode,
      displayName: string,
      dependencyHref: string | undefined
    ): React.ReactNode {
      return (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
          {renderKindBadge(node.reference.kind)}
          {!dependencyHref && <span>{displayName}</span>}
          {node.state === 'cycle' && <span>{t('Cycle detected')}</span>}
          {node.state === 'loading-children' && <Spinner size="sm" aria-label={t('Loading dependencies')} />}
        </span>
      )
    }

    function isRetryable(node: DependencyTreeNode): boolean {
      return (
        node.state === 'read-failed' && node.reference.lookup.type !== 'unsupported' && node.errorKind !== 'not-found'
      )
    }

    function getDependencyAction(
      node: DependencyTreeNode,
      displayName: string,
      dependencyHref: string | undefined,
      expectedTooltip: string | undefined,
      statusPill: React.ReactNode,
      observed: string
    ): React.ReactNode {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          {dependencyHref && (
            <Link to={dependencyHref} onClick={(event) => event.stopPropagation()}>
              {displayName}
            </Link>
          )}
          {expectedTooltip ? (
            <Tooltip content={expectedTooltip} trigger="mouseenter focus">
              {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- The status tooltip is keyboard-accessible on focus. */}
              <span role="group" tabIndex={0} aria-label={observed} data-testid="dependency-status-pill">
                {statusPill}
              </span>
            </Tooltip>
          ) : (
            statusPill
          )}
          {isRetryable(node) && (
            <Button
              variant="link"
              isInline
              onClick={(event) => {
                event.stopPropagation()
                void retryDependency(node.id)
              }}
            >
              {t('Retry')}
            </Button>
          )}
        </span>
      )
    }

    function getDependencyTreeViewItem(node: DependencyTreeNode): TreeViewDataItem {
      const expected = requiredLabel(node.reference)
      const observed = observedLabel(node.evaluation)
      const displayName = getDependencyDisplayName(node.reference)
      const dependencyHref = node.resource
        ? getDependencyDetailsHref(
            node.reference,
            location.managedClusterName,
            policyNamespace,
            policyName,
            node.resource
          )
        : undefined
      const statusPill = getStatusPill(observed)
      return {
        id: node.id,
        name: getDependencyName(node, displayName, dependencyHref),
        defaultExpanded: defaultExpandedNodeIds.has(node.id),
        children: getDependencyChildren(node),
        action: getDependencyAction(
          node,
          displayName,
          dependencyHref,
          getExpectedTooltip(expected, node.evaluation),
          statusPill,
          observed
        ),
      }
    }

    return toTreeViewItems(treeNodes)
  }, [
    treeNodes,
    t,
    requiredLabel,
    observedLabel,
    retryDependency,
    location,
    policyNamespace,
    policyName,
    showAllDependencies,
    defaultExpandedNodeIds,
  ])

  const collapsedDependencyCount = useMemo(() => countCollapsedDependencies(treeNodes), [treeNodes])

  if (!hasPolicyContext || (!propagatedPolicy && !loadCompleted) || references?.length === 0) return null

  let bodyContent: React.ReactNode
  if (!propagatedPolicy || references === undefined) {
    bodyContent = <AcmAlert variant="warning" title={t('Dependency status unavailable')} isInline noClose />
  } else if (treeNodes.length === 0) {
    bodyContent = <output>{t('Loading dependencies')}</output>
  } else {
    bodyContent = (
      <TreeView
        aria-label={t('Policy template dependencies')}
        className={dependencyTreeClass}
        data={treeData}
        onExpand={handleExpand}
        hasGuides
        hasSelectableNodes
      />
    )
  }

  return (
    <PageSection hasBodyWrapper={false} style={{ paddingBottom: '0' }}>
      <Card>
        <CardTitle>
          <div className={dependencyCardTitleClass}>
            <span>{t('Dependencies')}</span>
            {collapsedDependencyCount > 0 && (
              <Button
                variant="link"
                isInline
                data-testid="show-all-dependencies"
                onClick={() => setShowAllDependencies((current) => !current)}
              >
                {showAllDependencies ? t('Show fewer') : t('Show all ({{count}})', { count: collapsedDependencyCount })}
              </Button>
            )}
          </div>
        </CardTitle>
        <CardBody>{bodyContent}</CardBody>
      </Card>
    </PageSection>
  )
}
