/* Copyright Contributors to the Open Cluster Management project */

import {
  Button,
  Card,
  CardBody,
  CardTitle,
  Spinner,
  Tooltip,
  TreeView,
  type TreeViewDataItem,
} from '@patternfly/react-core'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { PluginDataContext } from '../../../../../lib/PluginDataContext'
import { NavigationPath } from '../../../../../NavigationPath'
import type { IResource, Policy } from '../../../../../resources'
import { ResourceErrorCode, getResource } from '../../../../../resources/utils/resource-request'
import { fleetResourceRequest } from '../../../../../resources/utils/fleet-resource-request'
import { managedClusterProxyRequest } from '../../../../../resources/utils/managed-cluster-proxy-request'
import { useSharedAtoms, useSharedValue } from '../../../../../shared-atoms'
import { AcmAlert, AcmButton } from '../../../../../ui-components'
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

interface DependencyResourceRead {
  resource?: IResource
  errorKind?: DependencyReadErrorKind
}

interface EvaluatedDependencyRead extends DependencyResourceRead {
  evaluation: DependencyEvaluation
}

type DependencyNodeState =
  'reading' | 'ready' | 'loading-children' | 'loaded' | 'empty' | 'read-failed' | 'cycle' | 'leaf'

interface RootTreeNode {
  type: 'root'
  id: string
  name: string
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

function getErrorKind(error: unknown): DependencyReadErrorKind {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (code === ResourceErrorCode.NotFound) return 'not-found'
    if (code === ResourceErrorCode.Forbidden) return 'forbidden'
  }
  return 'unknown'
}

function getSeverity(resource: IResource): string | undefined {
  const spec = (resource as IResource & { spec?: Policy['spec'] & { severity?: unknown } }).spec
  if (typeof spec?.severity === 'string') return spec.severity
  if (resource.kind !== 'Policy') return undefined

  const severities = (spec?.['policy-templates'] ?? [])
    .map((template) => template.objectDefinition.spec?.severity)
    .filter((severity): severity is string => typeof severity === 'string')
  const severityRank: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4 }
  const sortedSeverities = severities.sort((a, b) => (severityRank[a] ?? 0) - (severityRank[b] ?? 0))
  return sortedSeverities[sortedSeverities.length - 1]
}

function getResourceYAMLHref(reference: NormalizedDependencyReference): string {
  const query = new URLSearchParams({
    cluster: reference.lookup.clusterName,
    kind: reference.kind,
    apiversion: reference.apiVersion,
    name: reference.lookup.name,
  })
  if (reference.lookup.namespace) query.set('namespace', reference.lookup.namespace)
  if (reference.lookup.type === 'policy') query.set('_hubClusterResource', 'true')
  return `${NavigationPath.resourceYAML}?${query.toString()}`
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
  return {
    ...read,
    evaluation: {
      reference,
      observed,
      result: evaluateDependency(reference, observed, read.errorKind),
      severity: read.resource ? getSeverity(read.resource) : undefined,
      href: read.resource ? getResourceYAMLHref(reference) : undefined,
    },
  }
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
  const state: DependencyNodeState = cycle
    ? 'cycle'
    : read?.resource?.kind === 'Policy'
      ? 'ready'
      : read?.resource
        ? 'leaf'
        : read?.errorKind === 'unknown' || read?.errorKind === 'forbidden'
          ? 'read-failed'
          : read
            ? 'leaf'
            : 'reading'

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
    const currentPolicy = propagatedPolicyRef.current
    const currentReferences = referencesRef.current

    if (!currentPolicy || !currentReferences?.length) {
      setTreeNodes([])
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
        name: currentPolicy.metadata.name ?? `${policyNamespace}.${policyName}`,
        children: initialChildren,
      },
    ])

    void mapWithConcurrency(currentReferences, MAX_CONCURRENT_READS, async (reference) => {
      const resourceRead = await requestCachedResource(reference, requestCache)
      return evaluateResourceRead(reference, resourceRead)
    }).then((results) => {
      if (generationRef.current !== generation) return
      setTreeNodes((current) =>
        updateTreeNode(current, 'policy-root', (node) => {
          if (node.type !== 'root') return node
          return {
            ...node,
            children: currentReferences.map((reference, index) =>
              makeDependencyNode(
                reference,
                appendTreeNodeId('policy-root', index, reference.id),
                [sourcePolicyKey],
                results[index]
              )
            ),
          }
        })
      )
    })

    return () => {
      generationRef.current += 1
    }
  }, [referencesSignature, policyNamespace, policyName, location, requestCachedResource])

  const readBatch = useCallback(
    async (referencesToRead: NormalizedDependencyReference[], ancestors: string[], parentId: string) => {
      const generation = generationRef.current
      const requestCache = cacheRef.current
      const results = await mapWithConcurrency(referencesToRead, MAX_CONCURRENT_READS, async (reference) => {
        const resourceRead = await requestCachedResource(reference, requestCache)
        return evaluateResourceRead(reference, resourceRead)
      })
      if (generationRef.current !== generation) return

      setTreeNodes((current) =>
        updateTreeNode(current, parentId, (node) => {
          const children = results.map((result, index) => {
            const reference = referencesToRead[index]
            return makeDependencyNode(reference, appendTreeNodeId(parentId, index, reference.id), ancestors, result)
          })
          if (node.type === 'dependency') {
            return {
              ...node,
              state: 'loaded',
              children: children.length ? children : [makeMessage(`${parentId}-empty`, 'empty')],
            }
          }
          if (node.type === 'template-group') {
            return {
              ...node,
              state: 'loaded',
              children: children.length ? children : [makeMessage(`${parentId}-empty`, 'empty')],
            }
          }
          return node
        })
      )
    },
    [requestCachedResource]
  )

  const handleExpand = useCallback(
    (_event: React.MouseEvent, item: TreeViewDataItem) => {
      if (!item.id) return
      const node = findTreeNode(treeNodes, item.id)
      if (!node || node.type === 'message' || node.type === 'root') return

      if (node.type === 'template-group' && node.state === 'unloaded') {
        const referencesToRead = node.group.references
        setTreeNodes((current) =>
          updateTreeNode(current, node.id, (candidate) =>
            candidate.type === 'template-group'
              ? { ...candidate, state: 'loading', children: [makeMessage(`${candidate.id}-loading`, 'loading')] }
              : candidate
          )
        )
        void readBatch(referencesToRead, node.ancestors, node.id)
        return
      }

      if (node.type !== 'dependency' || node.state !== 'ready' || !node.resource || node.resource.kind !== 'Policy') {
        return
      }

      const referenceKey = dependencyResourceKey(node.reference)
      const ancestors = [...node.ancestors, referenceKey]
      setTreeNodes((current) =>
        updateTreeNode(current, node.id, (candidate) =>
          candidate.type === 'dependency'
            ? { ...candidate, state: 'loading-children', children: [makeMessage(`${candidate.id}-loading`, 'loading')] }
            : candidate
        )
      )

      const branches = normalizePolicyDependencyBranches(
        node.resource as Policy,
        node.reference.sourcePolicyNamespace ?? node.reference.declaredNamespace ?? policyNamespace,
        location,
        true
      )
      const childReferences = branches.policyWide

      const generation = generationRef.current
      const requestCache = cacheRef.current
      void mapWithConcurrency(childReferences, MAX_CONCURRENT_READS, async (reference) => {
        const read = await requestCachedResource(reference, requestCache)
        return evaluateResourceRead(reference, read)
      }).then((results) => {
        if (!branches.policyWide.length && !branches.templates.length) {
          setTreeNodes((current) =>
            updateTreeNode(current, node.id, (candidate) =>
              candidate.type === 'dependency'
                ? { ...candidate, state: 'empty', children: [makeMessage(`${candidate.id}-empty`, 'empty')] }
                : candidate
            )
          )
          return
        }

        if (generationRef.current !== generation) return
        const children: TreeNode[] = results.map((result, index) => {
          const reference = branches.policyWide[index]
          return makeDependencyNode(reference, appendTreeNodeId(node.id, index, reference.id), ancestors, result)
        })
        branches.templates.forEach((group) => {
          children.push({
            type: 'template-group',
            id: appendTreeNodeId(node.id, group.id),
            group,
            ancestors,
            state: 'unloaded',
            children: [],
          })
        })
        setTreeNodes((current) =>
          updateTreeNode(current, node.id, (candidate) =>
            candidate.type === 'dependency' ? { ...candidate, state: 'loaded', children } : candidate
          )
        )
      })
    },
    [treeNodes, readBatch, requestCachedResource, policyNamespace, location]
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

  const resultLabel = useCallback(
    (evaluation?: DependencyEvaluation) => {
      switch (evaluation?.result) {
        case 'met':
          return t('Met')
        case 'unmet':
          return t('Unmet')
        case 'missing':
          return t('Missing')
        default:
          return t('Unknown')
      }
    },
    [t]
  )

  const treeData = useMemo<TreeViewDataItem[]>(() => {
    const toTreeViewItem = (node: TreeNode): TreeViewDataItem => {
      if (node.type === 'message') {
        const message = {
          expand: t('Expand to load dependencies'),
          loading: t('Loading dependencies'),
          empty: t('No dependencies'),
          cycle: t('Cycle detected'),
        }[node.message]
        return { id: node.id, name: message }
      }

      if (node.type === 'root') {
        return {
          id: node.id,
          name: node.name,
          defaultExpanded: true,
          children: node.children.map(toTreeViewItem),
        }
      }

      if (node.type === 'template-group') {
        const hasPlaceholder = node.state === 'unloaded' || node.state === 'loading'
        const children = node.children.length
          ? node.children.map(toTreeViewItem)
          : hasPlaceholder
            ? [toTreeViewItem(makeMessage(`${node.id}-expand`, 'expand'))]
            : []
        return {
          id: node.id,
          name: t('{{kind}} template: {{name}}', { kind: node.group.template.kind, name: node.group.template.name }),
          children: children.length ? children : undefined,
        }
      }

      const evaluation = node.evaluation
      const expected = requiredLabel(node.reference)
      const observed = observedLabel(evaluation)
      const status = resultLabel(evaluation)
      const severityLabels: Record<string, string> = {
        low: t('Low'),
        medium: t('Medium'),
        high: t('High'),
        critical: t('Critical'),
      }
      const severity = evaluation?.severity
        ? t('Provided severity: {{severity}}', {
            severity: severityLabels[evaluation.severity.toLowerCase()] ?? evaluation.severity,
          })
        : undefined
      const canExpand = node.state === 'ready' || node.state === 'loading-children'
      const children = node.children.length
        ? node.children.map(toTreeViewItem)
        : canExpand
          ? [toTreeViewItem(makeMessage(`${node.id}-expand`, node.state === 'ready' ? 'expand' : 'loading'))]
          : []
      const retryable =
        node.state === 'read-failed' && node.reference.lookup.type !== 'unsupported' && node.errorKind !== 'not-found'
      const name = (
        <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.5rem' }}>
          <span>{node.reference.lookup.name}</span>
          <span>{t('Kind: {{kind}}', { kind: node.reference.kind })}</span>
          <span>{t('Required: {{state}}', { state: expected })}</span>
          <span>{t('Observed: {{state}}', { state: observed })}</span>
          {node.state === 'cycle' && <span>{t('Cycle detected')}</span>}
          {node.state === 'loading-children' && <Spinner size="sm" aria-label={t('Loading dependencies')} />}
        </span>
      )
      const statusAction = (
        <Tooltip
          content={
            <>
              {t('Expected state: {{state}}', { state: expected })}
              {severity && (
                <>
                  <br />
                  {severity}
                </>
              )}
            </>
          }
        >
          <Button
            variant="plain"
            isInline
            aria-label={t('Dependency status: {{status}}', { status })}
            onClick={(event) => event.stopPropagation()}
          >
            {status}
          </Button>
        </Tooltip>
      )

      return {
        id: node.id,
        name,
        children: children.length ? children : undefined,
        action: (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            {evaluation?.href && (
              <AcmButton
                variant="link"
                component="a"
                href={evaluation.href}
                target="_blank"
                rel="noreferrer"
                isInline
                aria-label={`${t('view.yaml')}: ${node.reference.lookup.name}`}
                onClick={(event) => event.stopPropagation()}
              >
                {t('view.yaml')}
              </AcmButton>
            )}
            {statusAction}
            {retryable && (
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
        ),
      }
    }

    return treeNodes.map(toTreeViewItem)
  }, [treeNodes, t, requiredLabel, observedLabel, resultLabel, retryDependency])

  if (!hasPolicyContext || (!propagatedPolicy && !loadCompleted) || references?.length === 0) return null

  return (
    <section>
      <Card>
        <CardTitle>{t('Dependencies')}</CardTitle>
        <CardBody>
          {!propagatedPolicy || references === undefined ? (
            <AcmAlert variant="warning" title={t('Dependency status unavailable')} isInline noClose />
          ) : treeNodes.length === 0 ? (
            <div role="status">{t('Loading dependencies')}</div>
          ) : (
            <TreeView
              aria-label={t('Policy template dependencies')}
              data={treeData}
              onExpand={handleExpand}
              hasGuides
              hasSelectableNodes
            />
          )}
        </CardBody>
      </Card>
    </section>
  )
}
