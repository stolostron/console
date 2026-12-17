/* Copyright Contributors to the Open Cluster Management project */

import { css } from '@emotion/css'
import { Button, Card, CardBody, CardTitle, Icon, Label, PageSection, Spinner, Tooltip } from '@patternfly/react-core'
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
import { PolicyDependencyTreeView } from './PolicyDependencyTreeView'
import type { PolicyDependencyItem } from './policyDependencyTreePresentation'
import { useTemplateDetailsContext } from './PolicyTemplateDetailsPage'

const HUB_CLUSTER_NAME = 'local-cluster'
const CLUSTER_LABEL = 'policy.open-cluster-management.io/cluster-name'
const MAX_CONCURRENT_READS = 4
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
  children: TreeNode[]
}

type TreeNode = RootTreeNode | DependencyTreeNode | TemplateGroupTreeNode | MessageTreeNode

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
  const color = kind === 'Policy' ? 'purple' : 'blue'
  return (
    <Tooltip content={kind} trigger="mouseenter">
      <span
        role="img"
        aria-label={kind}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: '1.5rem',
          height: '1.5rem',
          padding: '0 0.25rem',
          borderRadius: '999px',
          backgroundColor: `var(--pf-t--global--color--nonstatus--${color}--default)`,
          color: `var(--pf-t--global--text--color--nonstatus--on-${color}--default)`,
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
  return { ...node, state: 'loading-children' }
}

function markTemplateGroupLoading(node: TreeNode): TreeNode {
  if (node.type !== 'template-group') return node
  return { ...node, state: 'loading' }
}

function markTreeNodeLoaded(node: TreeNode, requestedChildren: TreeNode[], children: TreeNode[]): TreeNode {
  // A watch update may have replaced this branch while the read was in flight.
  if (node.children !== requestedChildren || (node.type !== 'dependency' && node.type !== 'template-group')) return node
  if (children.length) return { ...node, state: 'loaded', children }
  return { ...node, state: 'empty', children: [{ type: 'message', id: `${node.id}-empty`, children: [] }] }
}

function byReferenceId(left: NormalizedDependencyReference, right: NormalizedDependencyReference) {
  return left.id.localeCompare(right.id)
}

function getPolicyBranches(
  policy: Policy,
  reference: NormalizedDependencyReference,
  policyNamespace: string,
  location: DependencyResourceLocation
) {
  const namespace = reference.sourcePolicyNamespace ?? reference.declaredNamespace ?? policyNamespace
  const branches = normalizePolicyDependencyBranches(policy, namespace, location, true)
  branches.policyWide.sort(byReferenceId)
  branches.templates.forEach((group) => {
    // mutate in place
    group.references.sort(byReferenceId)
  })
  return branches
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

function hasNewChildDeclarations(
  node: DependencyTreeNode,
  policy: Policy,
  policyNamespace: string,
  location: DependencyResourceLocation
) {
  if (node.state !== 'loaded' && node.state !== 'empty' && node.state !== 'loading-children') return false
  const previous = node.resource as Policy | undefined
  if (!previous?.spec || previous.spec === policy.spec) return false
  return (
    JSON.stringify(getPolicyBranches(previous, node.reference, policyNamespace, location)) !==
    JSON.stringify(getPolicyBranches(policy, node.reference, policyNamespace, location))
  )
}

function syncWatchedPolicyResources(
  nodes: TreeNode[],
  watchedPolicies: Map<string, Policy>,
  cache: DependencyReadCache,
  policyNamespace: string,
  location: DependencyResourceLocation
): TreeNode[] {
  let changed = false
  const synchronizedNodes = nodes.map((node) => {
    const children = syncWatchedPolicyResources(node.children, watchedPolicies, cache, policyNamespace, location)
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
    const refreshChildren = hasNewChildDeclarations(node, watchedPolicy, policyNamespace, location)
    // A watched Policy can appear after a 404 or a failed read. Pending first reads and cycles keep their state.
    const state = refreshChildren || node.state === 'read-failed' || node.state === 'leaf' ? 'ready' : node.state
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
    return {
      ...node,
      state,
      resource: watchedPolicy,
      evaluation,
      errorKind: undefined,
      children: refreshChildren ? [] : children,
    }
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
  const [loadedReferenceSignature, setLoadedReferenceSignature] = useState('')
  const cacheRef = useRef<Map<string, Promise<DependencyResourceRead>>>(new Map())
  const generationRef = useRef(0)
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

  const references = useMemo(
    () =>
      propagatedPolicy &&
      normalizePolicyTemplateDependencies(
        propagatedPolicy,
        policyNamespace,
        { apiVersion: apiGroup ? `${apiGroup}/${apiVersion}` : apiVersion, kind, name: templateName },
        location,
        true
      )?.sort(byReferenceId),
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
      if (!result.resource && cache.get(key) === request) cache.delete(key)
      return result
    },
    [requestLimiter]
  )

  const loadTree = useCallback(() => {
    const generation = ++generationRef.current
    const currentPolicy = propagatedPolicyRef.current
    const currentReferences = referencesRef.current

    if (!currentPolicy || !currentReferences?.length) {
      setTreeNodes([])
      setLoadedReferenceSignature(referencesSignature)
      return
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
        return syncWatchedPolicyResources(
          updatedTree,
          watchedPoliciesRef.current,
          requestCache,
          policyNamespace,
          location
        )
      })
    })
  }, [referencesSignature, policyNamespace, policyName, kind, templateName, location, requestCachedResource])

  useEffect(() => {
    cacheRef.current = new Map()
    loadTree()
    return () => {
      generationRef.current += 1
    }
  }, [loadTree])

  useEffect(() => {
    const previous = watchedPoliciesRef.current
    watchedPoliciesRef.current = watchedPolicies
    if (previous === watchedPolicies) return

    // Leaving the watch alone cannot distinguish deletion from lost access. Recheck through the bounded reader.
    let invalidated = false
    for (const key of previous.keys()) {
      if (!watchedPolicies.has(key) && cacheRef.current.delete(key)) invalidated = true
    }
    if (invalidated) loadTree()
  }, [watchedPolicies, loadTree])

  useEffect(() => {
    setTreeNodes((current) =>
      syncWatchedPolicyResources(current, watchedPolicies, cacheRef.current, policyNamespace, location)
    )
  }, [treeNodes, watchedPolicies, policyNamespace, location])

  const readBatch = useCallback(
    async (node: TemplateGroupTreeNode) => {
      const generation = generationRef.current
      const requestCache = cacheRef.current
      const results = await mapWithConcurrency(node.group.references, MAX_CONCURRENT_READS, (reference) =>
        requestAndEvaluateDependency(reference, requestCache, requestCachedResource)
      )
      if (generationRef.current !== generation) return

      const children = makeDependencyNodes(node.group.references, results, node.id, node.ancestors)
      setTreeNodes((current) =>
        updateTreeNode(current, node.id, (candidate) => markTreeNodeLoaded(candidate, node.children, children))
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

      const children = makePolicyDependencyChildren(branches, results, node.id, ancestors)
      setTreeNodes((current) =>
        updateTreeNode(current, node.id, (candidate) => markTreeNodeLoaded(candidate, node.children, children))
      )
    },
    [requestCachedResource]
  )

  const expandTemplateGroup = useCallback(
    (node: TemplateGroupTreeNode) => {
      if (node.state !== 'unloaded') return
      setTreeNodes((current) => updateTreeNode(current, node.id, markTemplateGroupLoading))
      void readBatch(node)
    },
    [readBatch]
  )

  const expandPolicyDependency = useCallback(
    (node: DependencyTreeNode) => {
      if (node.state !== 'ready' || node.resource?.kind !== 'Policy') return

      const referenceKey = dependencyResourceKey(node.reference)
      const ancestors = [...node.ancestors, referenceKey]
      setTreeNodes((current) => updateTreeNode(current, node.id, markDependencyNodeLoading))

      const branches = getPolicyBranches(node.resource as Policy, node.reference, policyNamespace, location)
      void loadPolicyChildren(node, branches, ancestors)
    },
    [loadPolicyChildren, location, policyNamespace]
  )

  const loadChildren = useCallback(
    (id: string) => {
      const node = findTreeNode(treeNodes, id)
      if (!node) return

      if (node.type === 'template-group') {
        expandTemplateGroup(node)
        return
      }
      if (node.type === 'dependency') expandPolicyDependency(node)
    },
    [treeNodes, expandTemplateGroup, expandPolicyDependency]
  )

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

  const treeData = useMemo<PolicyDependencyItem[]>(() => {
    function toTreeViewItem(node: TreeNode): PolicyDependencyItem {
      switch (node.type) {
        case 'message':
          return { id: node.id, name: t('No dependencies') }
        case 'root':
          return getRootTreeViewItem(node)
        case 'template-group':
          return getTemplateGroupTreeViewItem(node)
        case 'dependency':
          return getDependencyTreeViewItem(node)
      }
    }

    function getRootTreeViewItem(node: RootTreeNode): PolicyDependencyItem {
      return {
        id: node.id,
        name: (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            {renderKindBadge(node.kind)}
            <span>{node.name}</span>
          </span>
        ),
        defaultExpanded: true,
        children: node.children.map(toTreeViewItem),
      }
    }

    function getTemplateGroupTreeViewItem(node: TemplateGroupTreeNode): PolicyDependencyItem {
      return {
        id: node.id,
        loadState: node.state === 'unloaded' || node.state === 'loading' ? node.state : undefined,
        loadKey: node.children,
        name: t('{{kind}} template: {{name}}', { kind: node.group.template.kind, name: node.group.template.name }),
        children: node.children.map(toTreeViewItem),
      }
    }

    function getDependencyLoadState(node: DependencyTreeNode): PolicyDependencyItem['loadState'] {
      if (node.state === 'loading-children') return 'loading'
      if (node.state !== 'ready' || node.resource?.kind !== 'Policy') return undefined
      const policyResource = node.resource as Policy
      if (!policyResource.spec) return undefined
      const branches = getPolicyBranches(policyResource, node.reference, policyNamespace, location)
      return branches.policyWide.length || branches.templates.length ? 'unloaded' : undefined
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
          <span className={dependencyHref ? 'pf-v6-screen-reader' : undefined}>{displayName}</span>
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
              <output tabIndex={0} aria-label={observed} data-testid="dependency-status-pill">
                {statusPill}
              </output>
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

    function getDependencyTreeViewItem(node: DependencyTreeNode): PolicyDependencyItem {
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
        dependency: { name: displayName, result: node.evaluation?.result },
        loadState: getDependencyLoadState(node),
        loadKey: node.children,
        children: node.children.length ? node.children.map(toTreeViewItem) : undefined,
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

    return treeNodes.map(toTreeViewItem)
  }, [treeNodes, t, requiredLabel, observedLabel, retryDependency, location, policyNamespace, policyName])

  if (!hasPolicyContext || (!propagatedPolicy && !loadCompleted) || references?.length === 0) return null

  if (propagatedPolicy && references && treeNodes.length && loadedReferenceSignature === referencesSignature) {
    return (
      <PageSection hasBodyWrapper={false} style={{ paddingBottom: '0' }}>
        <PolicyDependencyTreeView
          key={JSON.stringify([clusterName, policyNamespace, policyName, apiGroup, apiVersion, kind, templateName])}
          items={treeData}
          onLoadChildren={loadChildren}
          treeClassName={dependencyTreeClass}
        />
      </PageSection>
    )
  }
  return (
    <PageSection hasBodyWrapper={false} style={{ paddingBottom: '0' }}>
      <Card>
        <CardTitle>{t('Dependencies')}</CardTitle>
        <CardBody>
          {!propagatedPolicy || !references ? (
            <AcmAlert variant="warning" title={t('Dependency status unavailable')} isInline noClose />
          ) : (
            <output>{t('Loading dependencies')}</output>
          )}
        </CardBody>
      </Card>
    </PageSection>
  )
}
