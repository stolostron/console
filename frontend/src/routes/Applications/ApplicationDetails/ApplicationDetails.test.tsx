/* Copyright Contributors to the Open Cluster Management project */

import { MockedProvider } from '@apollo/client/testing'
import { axe } from 'jest-axe'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { managedClusterInfosState, managedClustersState } from '../../../atoms'
import { nockAggegateRequest, nockIgnoreApiPaths, nockIgnoreRBAC } from '../../../lib/nock-util'
import { defaultPlugin, PluginContext } from '../../../lib/PluginContext'
import { waitForText, clickElement } from '~/lib/test-util'
import { ActionExtensionProps } from '../../../plugin-extensions/properties'
import { AcmExtension } from '../../../plugin-extensions/types'
import { SearchSchemaDocument } from '../../Search/search-sdk/search-sdk'
import { mockManagedClusterInfos, mockManagedClusters } from '../Application.sharedmocks'
import ApplicationDetailsPage from './ApplicationDetails'

const applicationActionProps: ActionExtensionProps[] = [
  {
    id: 'action1',
    title: 'Action1',
    model: [
      {
        apiVersion: 'argoproj.io/v1alpha1',
        kind: 'Application',
      },
    ],
    component: (props) => <>{props?.resource?.metadata?.name}</>,
  },
  {
    id: 'action2',
    title: 'Action2',
    component: (props) => <>{props?.resource?.metadata?.name}</>,
  },
]

const acmExtension: AcmExtension = {
  applicationAction: applicationActionProps,
}

const mockNavigate = jest.fn()
jest.mock('react-router', () => {
  const originalModule = jest.requireActual('react-router')
  return {
    __esModule: true,
    ...originalModule,
    useParams: () => {
      return { name: 'application-0', namespace: 'namespace-0' }
    },
    useNavigate: () => mockNavigate,
  }
})

describe('ApplicationSet details page', () => {
  beforeEach(() => {
    mockNavigate.mockClear()
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })

  test('Edit application action navigates to Argo editor for an application set', async () => {
    // getApplication fetches appset data from the backend aggregate when apiVersion is an appset
    nockAggegateRequest(
      'appSetData',
      {
        apiVersion: 'argoproj.io/v1alpha1',
        kind: 'ApplicationSet',
        metadata: { name: 'application-0', namespace: 'namespace-0' },
      },
      {
        appset: {
          apiVersion: 'argoproj.io/v1alpha1',
          kind: 'ApplicationSet',
          metadata: { name: 'application-0', namespace: 'namespace-0' },
        },
        clusterList: [],
      },
      200,
      true
    )

    const mocks = [
      {
        request: {
          query: SearchSchemaDocument,
        },
        result: {
          data: {
            searchSchema: {
              allProperties: ['cluster', 'kind', 'label', 'name', 'namespace'],
            },
          },
        },
      },
    ]
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClustersState, mockManagedClusters)
          store.set(managedClusterInfosState, mockManagedClusterInfos)
        }}
      >
        <MemoryRouter initialEntries={['/?apiVersion=applicationset.argoproj.io']}>
          <MockedProvider mocks={mocks}>
            <PluginContext.Provider
              value={{
                ...defaultPlugin,
                acmExtensions: acmExtension,
              }}
            >
              <ApplicationDetailsPage />
            </PluginContext.Provider>
          </MockedProvider>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Actions', true)
    await clickElement(screen.getByText('Actions'))
    await clickElement(
      screen.getByRole('menuitem', {
        name: /edit application/i,
      })
    )
    expect(mockNavigate).toHaveBeenCalledWith('/multicloud/applications/edit/argo/namespace-0/application-0')
  })

  test('shows an alert when the requested application cannot be resolved', async () => {
    const mocks = [
      {
        request: {
          query: SearchSchemaDocument,
        },
        result: {
          data: {
            searchSchema: {
              allProperties: ['cluster', 'kind', 'label', 'name', 'namespace'],
            },
          },
        },
      },
    ]

    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClustersState, mockManagedClusters)
          store.set(managedClusterInfosState, mockManagedClusterInfos)
        }}
      >
        <MemoryRouter initialEntries={['/?apiVersion=application.app.k8s.io']}>
          <MockedProvider mocks={mocks}>
            <PluginContext.Provider value={{ ...defaultPlugin, acmExtensions: acmExtension }}>
              <ApplicationDetailsPage />
            </PluginContext.Provider>
          </MockedProvider>
        </MemoryRouter>
      </StateProvider>
    )

    expect(await screen.findByText('Application not found!')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })
})
