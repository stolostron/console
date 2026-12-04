/* Copyright Contributors to the Open Cluster Management project */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { policiesState } from '~/atoms'
import { StateProvider } from '~/lib/state-provider'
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
        name: 'leaf-policy',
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
  onSetPolicies?: (setPolicies: (policies: Policy[]) => void) => void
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
        store.set(policiesState, [propagatedPolicy])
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
      metadata: { name: 'hosted-config-policy', namespace: 'addon-install' },
      spec: { severity: 'high' },
      status: { compliant: 'Compliant' },
    } as IResource)

    renderDependencies()

    const policyLink = await screen.findByRole('link', { name: 'View YAML: cross-namespace.leaf-policy' })
    expect(policyLink.getAttribute('href')).toContain('cluster=local-cluster')
    expect(policyLink.getAttribute('href')).toContain('namespace=weekly-managed')
    expect(policyLink.getAttribute('href')).toContain('_hubClusterResource=true')
    expect(hostedRead).toHaveBeenCalledWith('GET', 'hosting-cluster', {
      apiVersion: POLICY_API_VERSION,
      kind: 'ConfigurationPolicy',
      name: 'hosted-config-policy',
      namespace: 'addon-install',
    })
    expect((await screen.findAllByText('Met')).length).toBeGreaterThan(0)
    expect(screen.getByText('Unmet')).toBeInTheDocument()
    expect(screen.queryByText('sibling-config-policy')).not.toBeInTheDocument()

    const tree = screen.getByRole('tree', { name: 'Policy template dependencies' })
    for (const button of within(tree).getAllByRole('button')) {
      expect(button.querySelector('a, button')).toBeNull()
    }
    for (const link of within(tree).getAllByRole('link')) {
      expect(link.closest('button')).toBeNull()
    }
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
    expect(screen.queryByRole('link', { name: 'View YAML: cross-namespace.leaf-policy' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'View YAML: hosted-config-policy' })).not.toBeInTheDocument()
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

    await screen.findByRole('link', { name: 'View YAML: cross-namespace.leaf-policy' })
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

    await screen.findByRole('link', { name: 'View YAML: hosted-config-policy' })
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
      metadata: { name: resource.name, namespace: resource.namespace },
      status: { compliant: 'Compliant' },
    }))

    renderDependencies()

    const leafLink = await screen.findByRole('link', { name: 'View YAML: cross-namespace.leaf-policy' })
    const leafTreeItem = leafLink.closest('[role="treeitem"]')
    expect(leafTreeItem).not.toBeNull()
    fireEvent.click(within(leafTreeItem as HTMLElement).getAllByRole('button')[0])

    expect(await screen.findByRole('link', { name: 'View YAML: cross-namespace.shared-child' })).toBeInTheDocument()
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
    expect(await screen.findByRole('link', { name: 'View YAML: template-one-extra' })).toBeInTheDocument()
    expect(screen.queryByText('template-two-extra')).not.toBeInTheDocument()
  })

  it('preserves cached reads and expanded descendants across status-only Policy updates', async () => {
    let replacePolicies: ((policies: Policy[]) => void) | undefined
    jest.mocked(resourceRequest.getResource).mockImplementation((resource: any) => {
      const policyResource = {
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
          'policy-templates': [],
        },
        status: { compliant: 'NonCompliant' },
      }
      return { promise: Promise.resolve(policyResource), abort: jest.fn() }
    })
    jest.mocked(fleetRequest.fleetResourceRequest).mockImplementation(async (_method, _cluster, resource) => ({
      apiVersion: resource.apiVersion,
      kind: resource.kind,
      metadata: { name: resource.name, namespace: resource.namespace },
      status: { compliant: 'Compliant' },
    }))

    renderDependencies({}, (setPolicies) => {
      replacePolicies = setPolicies
    })

    const leafLink = await screen.findByRole('link', { name: 'View YAML: cross-namespace.leaf-policy' })
    const leafTreeItem = leafLink.closest('[role="treeitem"]') as HTMLElement
    fireEvent.click(within(leafTreeItem).getAllByRole('button')[0])
    expect(await screen.findByRole('link', { name: 'View YAML: cross-namespace.shared-child' })).toBeInTheDocument()
    const callsBeforeStatusUpdate = jest.mocked(resourceRequest.getResource).mock.calls.length
    expect(callsBeforeStatusUpdate).toBeGreaterThan(0)

    act(() => {
      replacePolicies?.([{ ...propagatedPolicy, status: { compliant: 'NonCompliant' } }])
    })

    expect(screen.getByRole('link', { name: 'View YAML: cross-namespace.shared-child' })).toBeInTheDocument()
    expect(resourceRequest.getResource).toHaveBeenCalledTimes(callsBeforeStatusUpdate)
  })
})
