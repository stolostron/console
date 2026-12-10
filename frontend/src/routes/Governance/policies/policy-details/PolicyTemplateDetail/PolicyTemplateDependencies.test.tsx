/* Copyright Contributors to the Open Cluster Management project */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { policiesState } from '~/atoms'
import { StateProvider } from '~/lib/state-provider'
import { NavigationPath } from '../../../../../NavigationPath'
import * as resourceRequest from '~/resources/utils/resource-request'
import * as fleetRequest from '~/resources/utils/fleet-resource-request'
import * as proxyRequest from '~/resources/utils/managed-cluster-proxy-request'
import type { IResource, Policy } from '~/resources'
import { PolicyTemplateDependencies } from './PolicyTemplateDependencies'
import type { TemplateDetailsContext } from './PolicyTemplateDetailsPage'

jest.mock('../../../../../resources/utils/resource-request', () => ({
  ResourceErrorCode: { Forbidden: 403, NotFound: 404 },
  ResourceError: class ResourceError extends Error {
    constructor(public code: number) {
      super(String(code))
    }
  },
  getResource: jest.fn(),
}))

jest.mock('../../../../../resources/utils/fleet-resource-request', () => ({
  fleetResourceRequest: jest.fn(),
}))

jest.mock('../../../../../resources/utils/managed-cluster-proxy-request', () => ({
  managedClusterProxyRequest: jest.fn(),
}))

const POLICY_API_VERSION = 'policy.open-cluster-management.io/v1'
const CLUSTER = 'weekly-managed'
const CURRENT_TEMPLATE = 'current-template'
const routePath = '/:namespace/:name/:clusterName/:apiGroup/:apiVersion/:kind/:templateName'

const propagatedPolicy: Policy = {
  apiVersion: POLICY_API_VERSION,
  kind: 'Policy',
  metadata: {
    name: 'policy-namespace.source-policy',
    namespace: CLUSTER,
    labels: { 'policy.open-cluster-management.io/cluster-name': CLUSTER },
  },
  spec: {
    disabled: false,
    dependencies: [
      {
        apiVersion: POLICY_API_VERSION,
        kind: 'Policy',
        name: 'cross-namespace.leaf-policy',
        namespace: 'cross-namespace',
        compliance: 'Compliant',
      },
    ],
    'policy-templates': [
      {
        objectDefinition: {
          apiVersion: POLICY_API_VERSION,
          kind: 'ConfigurationPolicy',
          metadata: { name: CURRENT_TEMPLATE },
          spec: { severity: 'low' },
        },
        extraDependencies: [
          {
            apiVersion: POLICY_API_VERSION,
            kind: 'ConfigurationPolicy',
            name: 'hosted-config-policy',
            compliance: 'NonCompliant',
          },
        ],
      },
      {
        objectDefinition: {
          apiVersion: POLICY_API_VERSION,
          kind: 'ConfigurationPolicy',
          metadata: { name: 'sibling-template' },
        },
        extraDependencies: [
          {
            apiVersion: POLICY_API_VERSION,
            kind: 'ConfigurationPolicy',
            name: 'sibling-config-policy',
            compliance: 'Compliant',
          },
        ],
      },
    ],
  },
}

function renderDependencies(
  contextOverrides: Partial<TemplateDetailsContext> = {},
  onSetPolicies?: (setPolicies: (policies: Policy[]) => void) => void,
  policy: Policy = propagatedPolicy,
  initialPolicies: Policy[] = [policy]
) {
  const context: TemplateDetailsContext = {
    clusterName: CLUSTER,
    templateClusterName: 'hosting-cluster',
    templateNamespace: 'addon-install',
    policyFrameworkNamespace: 'addon-install',
    hasParentPolicy: true,
    template: {},
    templateLoading: false,
    handleAuditViolation: jest.fn(),
    ...contextOverrides,
  }

  return render(
    <StateProvider
      initializeStore={(store) => {
        store.set(policiesState, initialPolicies)
        onSetPolicies?.((policies) => store.set(policiesState, policies))
      }}
    >
      <MemoryRouter
        initialEntries={[
          `/policy-namespace/source-policy/${CLUSTER}/policy.open-cluster-management.io/v1/ConfigurationPolicy/${CURRENT_TEMPLATE}`,
        ]}
      >
        <Routes>
          <Route element={<Outlet context={context} />}>
            <Route path={routePath} element={<PolicyTemplateDependencies />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </StateProvider>
  )
}

describe('PolicyTemplateDependencies', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })

  it('reads Policy refs from the hub and template refs from the hosted addon namespace', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => ({
      promise: Promise.resolve({
        apiVersion: resource.apiVersion,
        kind: resource.kind,
        metadata: resource.metadata,
        spec: { 'policy-templates': [{ objectDefinition: { spec: { severity: 'medium' } } }] },
        status: { compliant: 'Compliant' },
      }),
      abort: jest.fn(),
    }))
    const hostedRead = jest.mocked(fleetRequest.fleetResourceRequest).mockResolvedValue({
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      metadata: {
        name: 'hosted-config-policy',
        namespace: 'addon-install',
        labels: { 'policy.open-cluster-management.io/policy': 'policy-namespace.hosting-policy' },
      },
      spec: { severity: 'high' },
      status: { compliant: 'Compliant' },
    } as IResource)

    renderDependencies()

    const policyLink = await screen.findByRole('link', { name: 'leaf-policy' })
    expect(policyLink).toHaveAttribute(
      'href',
      '/multicloud/governance/policies/details/cross-namespace/leaf-policy?' +
        'parentPolicyNamespace=policy-namespace&parentPolicyName=source-policy'
    )
    expect(policyLink).not.toHaveAttribute('target')
    expect(hostedRead).toHaveBeenCalledWith('GET', 'hosting-cluster', {
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      name: 'hosted-config-policy',
      namespace: 'addon-install',
    })
    expect(await screen.findAllByText('Compliant')).toHaveLength(2)
    expect(screen.queryByText('Met')).not.toBeInTheDocument()
    expect(screen.queryByText('Unmet')).not.toBeInTheDocument()
    expect(screen.queryByText('policy-namespace.source-policy')).not.toBeInTheDocument()
    expect(screen.queryByText('Kind: Policy')).not.toBeInTheDocument()
    expect(screen.queryByText('Required: Compliant')).not.toBeInTheDocument()
    expect(screen.queryByText('Observed: Compliant')).not.toBeInTheDocument()
    const rootItem = screen.getByText(CURRENT_TEMPLATE).closest('[role="treeitem"]') as HTMLElement
    expect(within(rootItem).getAllByText('CP')[0]).toBeInTheDocument()
    const rootBadge = within(rootItem).getAllByText('CP')[0]
    fireEvent.mouseEnter(rootBadge)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('ConfigurationPolicy')
    fireEvent.mouseLeave(rootBadge)
    const policyTreeItem = policyLink.closest('[role="treeitem"]') as HTMLElement
    expect(within(policyTreeItem).getByText('P')).toBeInTheDocument()

    const policyBadge = within(policyTreeItem).getByText('P')
    fireEvent.mouseEnter(policyBadge)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Policy')
    fireEvent.mouseLeave(policyBadge)
    const statusPill = policyTreeItem.querySelector('[data-testid="dependency-status-pill"]') as HTMLElement
    fireEvent.mouseEnter(statusPill)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Expects Compliant')
    fireEvent.mouseLeave(statusPill)
    fireEvent.focus(statusPill)
    const expectedStatusTooltip = await screen.findByRole('tooltip')
    expect(statusPill).toHaveAccessibleName('Compliant')
    expect(statusPill).toHaveAttribute('aria-describedby', expectedStatusTooltip.id)
    expect(expectedStatusTooltip).toHaveTextContent('Expects Compliant')
    fireEvent.blur(statusPill)
    const hostedTreeItem = screen
      .getByRole('link', { name: 'hosted-config-policy' })
      .closest('[role="treeitem"]') as HTMLElement
    const hostedConfigPolicyLink = within(hostedTreeItem).getByRole('link', { name: 'hosted-config-policy' })
    expect(hostedConfigPolicyLink).toHaveAttribute(
      'href',
      '/multicloud/governance/policies/details/policy-namespace/hosting-policy/template/weekly-managed/' +
        'policy.open-cluster-management.io/v1/ConfigurationPolicy/hosted-config-policy'
    )
    expect(hostedConfigPolicyLink).not.toHaveAttribute('target')
    const hostedStatus = hostedTreeItem.querySelector('.pf-v6-c-label') as HTMLElement
    expect(hostedStatus).toHaveClass('pf-m-green')
    fireEvent.mouseEnter(hostedTreeItem.querySelector('[data-testid="dependency-status-pill"]') as HTMLElement)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Expects NonCompliant. Severity: High')
    expect(policyTreeItem.querySelector('.pf-v6-c-tree-view__node-toggle')).toBeNull()
    expect(screen.queryByText('sibling-config-policy')).not.toBeInTheDocument()

    const tree = screen.getByRole('tree', { name: 'Policy template dependencies' })
    for (const button of within(tree).getAllByRole('button')) {
      expect(button.querySelector('a, button')).toBeNull()
    }
    for (const link of within(tree).getAllByRole('link')) {
      expect(link.closest('button')).toBeNull()
    }
  })

  it('uses an internal resource YAML link when the referenced template has no owning Policy label', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => ({
      promise: Promise.resolve({
        apiVersion: resource.apiVersion,
        kind: resource.kind,
        metadata: resource.metadata,
        spec: { 'policy-templates': [] },
        status: { compliant: 'Compliant' },
      }),
      abort: jest.fn(),
    }))
    jest.mocked(fleetRequest.fleetResourceRequest).mockResolvedValue({
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      metadata: { name: 'hosted-config-policy', namespace: 'addon-install' },
      spec: { severity: 'high' },
      status: { compliant: 'Compliant' },
    } as IResource)

    renderDependencies()

    const link = await screen.findByRole('link', { name: 'hosted-config-policy' })
    expect(link).toHaveAttribute(
      'href',
      `${NavigationPath.resourceYAML}?cluster=hosting-cluster&kind=ConfigurationPolicy&apiversion=` +
        'policy.open-cluster-management.io%2Fv1&name=hosted-config-policy&namespace=addon-install'
    )
    expect(link).not.toHaveAttribute('target')
  })

  it('prioritizes problems and compiles met dependencies into a collapsed group at scale', async () => {
    const problemNames = ['problem-z', 'problem-b', 'problem-a']
    const metNames = ['met-e', 'met-c', 'met-a', 'met-d', 'met-b']
    const dependencies = [...problemNames, ...metNames].map((name) => ({
      apiVersion: POLICY_API_VERSION,
      kind: 'Policy',
      name,
      compliance: 'Compliant' as const,
    }))
    const scalePolicy: Policy = {
      ...propagatedPolicy,
      spec: {
        ...propagatedPolicy.spec,
        dependencies,
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: POLICY_API_VERSION,
              kind: 'ConfigurationPolicy',
              metadata: { name: CURRENT_TEMPLATE },
            },
          },
        ],
      },
    }
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => {
      const name = String(resource.metadata.name).split('.').pop()
      const isProblem = problemNames.includes(name ?? '')
      return {
        promise: Promise.resolve({
          apiVersion: POLICY_API_VERSION,
          kind: 'Policy',
          metadata: resource.metadata,
          spec: { dependencies: [], 'policy-templates': [] },
          status: { compliant: isProblem ? 'NonCompliant' : 'Compliant' },
        }),
        abort: jest.fn(),
      }
    })

    renderDependencies({}, undefined, scalePolicy)

    await screen.findByText('5 met dependencies')
    const tree = screen.getByRole('tree', { name: 'Policy template dependencies' })
    expect(
      within(tree)
        .getAllByRole('link')
        .map((link) => link.textContent)
    ).toEqual(['problem-a', 'problem-b', 'problem-z'])
    expect(screen.queryByRole('link', { name: 'met-a' })).not.toBeInTheDocument()
    const showAll = screen.getByRole('button', { name: 'Show all (5)' })
    fireEvent.click(showAll)
    expect(await screen.findByRole('link', { name: 'met-a' })).toBeInTheDocument()
    expect(within(tree).getAllByRole('link')).toHaveLength(8)
    expect(screen.getByRole('button', { name: 'Show fewer' })).toBeInTheDocument()
  })

  it('sorts a healthy dependency list alphabetically without grouping it', async () => {
    const dependencies = ['policy-z', 'policy-b', 'policy-a', 'policy-c'].map((name) => ({
      apiVersion: POLICY_API_VERSION,
      kind: 'Policy',
      name,
      compliance: 'Compliant' as const,
    }))
    const healthyPolicy: Policy = {
      ...propagatedPolicy,
      spec: {
        ...propagatedPolicy.spec,
        dependencies,
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: POLICY_API_VERSION,
              kind: 'ConfigurationPolicy',
              metadata: { name: CURRENT_TEMPLATE },
            },
          },
        ],
      },
    }
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => ({
      promise: Promise.resolve({
        apiVersion: POLICY_API_VERSION,
        kind: 'Policy',
        metadata: resource.metadata,
        spec: { dependencies: [], 'policy-templates': [] },
        status: { compliant: 'Compliant' },
      }),
      abort: jest.fn(),
    }))

    renderDependencies({}, undefined, healthyPolicy)

    await screen.findByRole('link', { name: 'policy-a' })
    const tree = screen.getByRole('tree', { name: 'Policy template dependencies' })
    await waitFor(() => expect(within(tree).getAllByRole('link')).toHaveLength(4))
    expect(
      within(tree)
        .getAllByRole('link')
        .map((link) => link.textContent)
    ).toEqual(['policy-a', 'policy-b', 'policy-c', 'policy-z'])
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument()
  })

  it('shows confirmed Policy 404s as missing and forbidden or unclassified reads as unknown without links', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation(() => ({
      promise: Promise.reject(new resourceRequest.ResourceError(resourceRequest.ResourceErrorCode.NotFound)),
      abort: jest.fn(),
    }))
    jest.mocked(fleetRequest.fleetResourceRequest).mockResolvedValue({
      errorMessage: 'Forbidden',
      errorKind: 'forbidden',
    })

    renderDependencies()

    await waitFor(() => {
      expect(screen.getAllByText('Missing').length).toBeGreaterThan(0)
      expect(screen.getAllByText('Unknown').length).toBeGreaterThan(0)
    })
    expect(screen.queryByRole('link', { name: 'leaf-policy' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'hosted-config-policy' })).not.toBeInTheDocument()
  })

  it('uses the policy framework namespace when the open template is cluster-scoped', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => ({
      promise: Promise.resolve({
        apiVersion: resource.apiVersion,
        kind: resource.kind,
        metadata: resource.metadata,
        status: { compliant: 'Compliant' },
      }),
      abort: jest.fn(),
    }))
    const hostedRead = jest.mocked(fleetRequest.fleetResourceRequest).mockResolvedValue({
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      metadata: { name: 'hosted-config-policy', namespace: 'addon-install' },
      status: { compliant: 'Compliant' },
    } as IResource)

    renderDependencies({ templateNamespace: '', policyFrameworkNamespace: 'addon-install' })

    await screen.findByRole('link', { name: 'leaf-policy' })
    expect(hostedRead).toHaveBeenCalledWith('GET', 'hosting-cluster', {
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      name: 'hosted-config-policy',
      namespace: 'addon-install',
    })
  })

  it('confirms a ManagedClusterView failure with a typed proxy read before showing Missing', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => ({
      promise: Promise.resolve({
        apiVersion: resource.apiVersion,
        kind: resource.kind,
        metadata: resource.metadata,
        spec: { 'policy-templates': [] },
        status: { compliant: 'Compliant' },
      }),
      abort: jest.fn(),
    }))
    jest.mocked(fleetRequest.fleetResourceRequest).mockResolvedValue({
      errorMessage: 'ManagedClusterView failed',
      errorKind: 'not-found',
    })
    const proxyRead = jest
      .mocked(proxyRequest.managedClusterProxyRequest)
      .mockResolvedValue({ errorMessage: 'Not Found', errorKind: 'not-found' })

    renderDependencies()

    await waitFor(() => expect(screen.getAllByText('Missing').length).toBeGreaterThan(0))
    expect(proxyRead).toHaveBeenCalledWith('GET', 'hosting-cluster', {
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      name: 'hosted-config-policy',
      namespace: 'addon-install',
    })
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
  })

  it('confirms a typed fleet not-found through the proxy before showing Missing', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => ({
      promise: Promise.resolve({
        apiVersion: resource.apiVersion,
        kind: resource.kind,
        metadata: resource.metadata,
        spec: { 'policy-templates': [] },
        status: { compliant: 'Compliant' },
      }),
      abort: jest.fn(),
    }))
    jest.mocked(fleetRequest.fleetResourceRequest).mockResolvedValue({
      errorMessage: 'ManagedClusterView creation returned 404',
      errorKind: 'not-found',
    })
    const proxyRead = jest.mocked(proxyRequest.managedClusterProxyRequest).mockResolvedValue({
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      metadata: { name: 'hosted-config-policy', namespace: 'addon-install' },
      status: { compliant: 'NonCompliant' },
    } as IResource)

    renderDependencies()

    const hostedLink = await screen.findByRole('link', { name: 'hosted-config-policy' })
    const hostedTreeItem = hostedLink.closest('[role="treeitem"]') as HTMLElement
    expect(hostedTreeItem.querySelector('.pf-v6-c-label')).toHaveClass('pf-m-red')
    expect(screen.queryByText('Missing')).not.toBeInTheDocument()
    expect(proxyRead).toHaveBeenCalledWith('GET', 'hosting-cluster', {
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      name: 'hosted-config-policy',
      namespace: 'addon-install',
    })
  })

  it('expands referenced Policies and keeps each template extra in its own lazy branch', async () => {
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => {
      const policyResource =
        resource.metadata.name === 'cross-namespace.leaf-policy'
          ? {
              apiVersion: POLICY_API_VERSION,
              kind: 'Policy',
              metadata: resource.metadata,
              spec: {
                disabled: false,
                dependencies: [
                  {
                    apiVersion: POLICY_API_VERSION,
                    kind: 'Policy',
                    name: 'shared-child',
                    compliance: 'Compliant',
                  },
                ],
                'policy-templates': [
                  {
                    objectDefinition: {
                      apiVersion: POLICY_API_VERSION,
                      kind: 'ConfigurationPolicy',
                      metadata: { name: 'child-template-one' },
                    },
                    extraDependencies: [
                      {
                        apiVersion: POLICY_API_VERSION,
                        kind: 'ConfigurationPolicy',
                        name: 'template-one-extra',
                        compliance: 'Compliant',
                      },
                    ],
                  },
                  {
                    objectDefinition: {
                      apiVersion: POLICY_API_VERSION,
                      kind: 'ConfigurationPolicy',
                      metadata: { name: 'child-template-two' },
                    },
                    extraDependencies: [
                      {
                        apiVersion: POLICY_API_VERSION,
                        kind: 'ConfigurationPolicy',
                        name: 'template-two-extra',
                        compliance: 'NonCompliant',
                      },
                    ],
                  },
                ],
              },
              status: { compliant: 'NonCompliant' },
            }
          : {
              apiVersion: POLICY_API_VERSION,
              kind: 'Policy',
              metadata: resource.metadata,
              spec: { disabled: false, 'policy-templates': [] },
              status: { compliant: 'Compliant' },
            }

      return { promise: Promise.resolve(policyResource), abort: jest.fn() }
    })
    jest.mocked(fleetRequest.fleetResourceRequest).mockImplementation(async (_method, _cluster, resource) => ({
      apiVersion: resource.apiVersion,
      kind: resource.kind,
      metadata: {
        name: resource.name,
        namespace: resource.namespace,
        labels: { 'policy.open-cluster-management.io/policy': 'cross-namespace.leaf-policy' },
      },
      status: { compliant: 'Compliant' },
    }))

    renderDependencies()

    const leafLink = await screen.findByRole('link', { name: 'leaf-policy' })
    const leafTreeItem = leafLink.closest('[role="treeitem"]')
    expect(leafTreeItem).not.toBeNull()
    expect(await screen.findByRole('link', { name: 'shared-child' })).toBeInTheDocument()
    expect(leafTreeItem).toHaveClass('pf-m-expanded')
    const firstTemplateGroup = screen
      .getByText('ConfigurationPolicy template: child-template-one')
      .closest('[role="treeitem"]') as HTMLElement
    const secondTemplateGroup = screen
      .getByText('ConfigurationPolicy template: child-template-two')
      .closest('[role="treeitem"]') as HTMLElement
    expect(firstTemplateGroup).toBeInTheDocument()
    expect(secondTemplateGroup).toBeInTheDocument()
    expect(screen.queryByText('template-one-extra')).not.toBeInTheDocument()
    expect(screen.queryByText('template-two-extra')).not.toBeInTheDocument()

    fireEvent.click(within(firstTemplateGroup).getAllByRole('button')[0])
    const nestedConfigPolicyLink = await screen.findByRole('link', { name: 'template-one-extra' })
    expect(nestedConfigPolicyLink).toHaveAttribute(
      'href',
      '/multicloud/governance/policies/details/cross-namespace/leaf-policy/template/weekly-managed/' +
        'policy.open-cluster-management.io/v1/ConfigurationPolicy/template-one-extra'
    )
    expect(nestedConfigPolicyLink).not.toHaveAttribute('target')
    expect(screen.queryByText('template-two-extra')).not.toBeInTheDocument()
  })

  it('preserves cached reads and expanded descendants across status-only Policy updates', async () => {
    let replacePolicies: ((policies: Policy[]) => void) | undefined
    const leafPolicyReplica: Policy = {
      apiVersion: POLICY_API_VERSION,
      kind: 'Policy',
      metadata: {
        name: 'cross-namespace.leaf-policy',
        namespace: CLUSTER,
        labels: { 'policy.open-cluster-management.io/cluster-name': CLUSTER },
      },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: POLICY_API_VERSION,
            kind: 'Policy',
            name: 'shared-child',
            compliance: 'Compliant',
          },
        ],
        'policy-templates': [],
      },
      status: { compliant: 'NonCompliant' },
    }
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => {
      const isLeafPolicy = resource.metadata.name === 'cross-namespace.leaf-policy'
      const policyResource = {
        apiVersion: POLICY_API_VERSION,
        kind: 'Policy',
        metadata: resource.metadata,
        spec: {
          disabled: false,
          dependencies: isLeafPolicy
            ? [
                {
                  apiVersion: POLICY_API_VERSION,
                  kind: 'Policy',
                  name: 'shared-child',
                  compliance: 'Compliant',
                },
              ]
            : [],
          'policy-templates': [],
        },
        status: { compliant: isLeafPolicy ? 'NonCompliant' : 'Compliant' },
      }
      return { promise: Promise.resolve(policyResource), abort: jest.fn() }
    })
    jest.mocked(fleetRequest.fleetResourceRequest).mockImplementation(async (_method, _cluster, resource) => ({
      apiVersion: resource.apiVersion,
      kind: resource.kind,
      metadata: { name: resource.name, namespace: resource.namespace },
      status: { compliant: 'Compliant' },
    }))

    renderDependencies(
      {},
      (setPolicies) => {
        replacePolicies = setPolicies
      },
      propagatedPolicy,
      [propagatedPolicy, leafPolicyReplica]
    )

    const leafLink = await screen.findByRole('link', { name: 'leaf-policy' })
    let leafTreeItem = leafLink.closest('[role="treeitem"]') as HTMLElement
    expect(await screen.findByRole('link', { name: 'shared-child' })).toBeInTheDocument()
    expect(leafTreeItem).toHaveClass('pf-m-expanded')
    expect(within(leafTreeItem).getByRole('status', { name: 'NonCompliant' })).toBeInTheDocument()
    const callsBeforeStatusUpdate = jest.mocked(resourceRequest.getResource).mock.calls.length
    expect(callsBeforeStatusUpdate).toBeGreaterThan(0)

    act(() => {
      replacePolicies?.([
        { ...propagatedPolicy, status: { compliant: 'NonCompliant' } },
        { ...leafPolicyReplica, status: { compliant: 'Compliant' } },
      ])
    })

    expect(screen.getByRole('link', { name: 'shared-child' })).toBeInTheDocument()
    leafTreeItem = screen.getByRole('link', { name: 'leaf-policy' }).closest('[role="treeitem"]') as HTMLElement
    expect(leafTreeItem.querySelector('[data-testid="dependency-status-pill"]')).toHaveAccessibleName('Compliant')
    expect(leafTreeItem).toHaveClass('pf-m-expanded')
    expect(resourceRequest.getResource).toHaveBeenCalledTimes(callsBeforeStatusUpdate)
  })

  it('waits for the initial Policy read before expanding a watched dependency', async () => {
    let resolveLeafPolicyRead!: (resource: IResource) => void
    const pendingLeafPolicyRead = new Promise<IResource>((resolve) => {
      resolveLeafPolicyRead = resolve
    })
    const leafPolicyReplica: Policy = {
      apiVersion: POLICY_API_VERSION,
      kind: 'Policy',
      metadata: {
        name: 'cross-namespace.leaf-policy',
        namespace: CLUSTER,
        labels: { 'policy.open-cluster-management.io/cluster-name': CLUSTER },
      },
      spec: {
        disabled: false,
        dependencies: [
          {
            apiVersion: POLICY_API_VERSION,
            kind: 'Policy',
            name: 'shared-child',
            compliance: 'Compliant',
          },
        ],
        'policy-templates': [],
      },
      status: { compliant: 'NonCompliant' },
    }
    const leafPolicyResource: IResource = {
      ...leafPolicyReplica,
      metadata: { ...leafPolicyReplica.metadata },
    }
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => {
      if (resource.metadata.name === leafPolicyReplica.metadata.name) {
        return { promise: pendingLeafPolicyRead, abort: jest.fn() }
      }
      return {
        promise: Promise.resolve({
          apiVersion: POLICY_API_VERSION,
          kind: 'Policy',
          metadata: resource.metadata,
          spec: { disabled: false, dependencies: [], 'policy-templates': [] },
          status: { compliant: 'Compliant' },
        }),
        abort: jest.fn(),
      }
    })

    renderDependencies({}, undefined, propagatedPolicy, [propagatedPolicy, leafPolicyReplica])

    const leafLink = await screen.findByRole('link', { name: 'leaf-policy' })
    const leafTreeItem = leafLink.closest('[role="treeitem"]') as HTMLElement
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(leafTreeItem.querySelector('.pf-v6-c-tree-view__node-toggle')).toBeNull()
    expect(screen.queryByRole('link', { name: 'shared-child' })).not.toBeInTheDocument()

    await act(async () => {
      resolveLeafPolicyRead(leafPolicyResource)
      await pendingLeafPolicyRead
    })

    expect(await screen.findByRole('link', { name: 'shared-child' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'leaf-policy' }).closest('[role="treeitem"]')).toHaveClass('pf-m-expanded')
  })
})
