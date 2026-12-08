/* Copyright Contributors to the Open Cluster Management project */
import { StateProvider } from '~/lib/state-provider'
import { nockIgnoreApiPaths } from '../../../../lib/nock-util'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { generatePath, MemoryRouter, Route, Routes } from 'react-router'
import { NavigationPath } from '../../../../NavigationPath'
import { PolicyDetailsPage } from './PolicyDetailsPage'
import { waitForText } from '../../../../lib/test-util'
import { policiesState } from '../../../../atoms'
import { mockPolicy } from '../../governance.sharedMocks'

describe('PolicyDetailsPage Page', () => {
  beforeEach(async () => {
    nockIgnoreApiPaths()
  })
  test('Should render error message correctly', async () => {
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
        }}
      >
        <MemoryRouter initialEntries={[NavigationPath.policyTemplateDetails, 'namespace-unkown', 'test-unknown']}>
          <PolicyDetailsPage />
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Back to policies')
  })

  test('renders the dependency Policy breadcrumb and preserves it when switching tabs', async () => {
    const childPolicyPath = generatePath(NavigationPath.policyDetails, { namespace: 'test', name: 'policy1' })
    const parentPolicyPath = generatePath(NavigationPath.policyDetails, {
      namespace: 'test',
      name: 'parent-policy',
    })
    const dependencyBreadcrumb = `${childPolicyPath}?parentPolicyNamespace=test&parentPolicyName=parent-policy`

    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(policiesState, mockPolicy)
        }}
      >
        <MemoryRouter initialEntries={[dependencyBreadcrumb]}>
          <Routes>
            <Route path={NavigationPath.policyDetails} element={<PolicyDetailsPage />} />
            <Route path={NavigationPath.policyDetailsResults} element={<PolicyDetailsPage />} />
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    const parentBreadcrumb = await screen.findByRole('link', { name: 'parent-policy' })
    expect(parentBreadcrumb).toHaveAttribute('href', parentPolicyPath)
    const breadcrumbItems = container.querySelectorAll('.pf-v6-c-breadcrumb__item')
    expect(breadcrumbItems).toHaveLength(3)
    expect(breadcrumbItems[0]).toHaveTextContent('Policies')
    expect(breadcrumbItems[1]).toHaveTextContent('parent-policy')
    expect(breadcrumbItems[2]).toHaveTextContent('policy1')

    const resultsTab = screen.getByText('Results').closest('[role="tab"]') as HTMLElement
    fireEvent.click(resultsTab)
    await waitFor(() => expect(resultsTab).toHaveAttribute('aria-selected', 'true'))
    expect(screen.getByRole('link', { name: 'parent-policy' })).toHaveAttribute('href', parentPolicyPath)
  })
})
