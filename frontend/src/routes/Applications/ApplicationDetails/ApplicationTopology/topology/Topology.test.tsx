/* Copyright Contributors to the Open Cluster Management project */

import { render, screen, waitFor } from '@testing-library/react'
//import { render, fireEvent, waitFor, screen } from '@testing-library/react'
import { Visualization } from '@patternfly/react-topology'
import { nockSearch } from '../../../../../lib/nock-util'
import { StateProvider } from '~/lib/state-provider'
import {
  mockSearchQuerySearchDisabledManagedClusters,
  mockSearchResponseSearchDisabledManagedClusters,
} from '../../../Application.sharedmocks'

import { Topology, TopologyProps } from './Topology'

// Mock the useQuery hook
jest.mock('../../../../../lib/useQuery', () => ({
  useQuery: jest.fn(),
}))

import { useQuery } from '../../../../../lib/useQuery'
const mockDispatchaction = jest.fn()
const mockHandleerrormsg = jest.fn()
const mockSetdrawercontent = jest.fn()
const mockSetActiveClusters = jest.fn()
const mockSetAllClusters = jest.fn()
const mockSetAllApplications = jest.fn()
const mockSetActiveApplications = jest.fn()
const mockSetAllTypes = jest.fn()
const mockSetActiveTypes = jest.fn()

describe('Topology tests', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    // jest jsdom doesn't have SVGGraphElement with getBBox
    Object.defineProperty(global.SVGElement.prototype, 'getBBox', {
      writable: true,
      value: jest.fn().mockReturnValue({
        x: 0,
        y: 0,
        width: 100,
        height: 50,
      }),
    })

    nockSearch(mockSearchQuerySearchDisabledManagedClusters, mockSearchResponseSearchDisabledManagedClusters)
  })

  test('should show search disabled alert when clusters have search disabled', async () => {
    // Mock useQuery to return data with search disabled clusters
    // The data structure should match what the code expects: data[0].data.searchResult[0].items
    const mockSearchDisabledData = {
      data: {
        searchResult: [
          {
            items: [mockSearchResponseSearchDisabledManagedClusters.data.searchResult[0].items], // Wrap in array
          },
        ],
      },
    }

    ;(useQuery as jest.MockedFunction<typeof useQuery>).mockReturnValue({
      data: [mockSearchDisabledData],
      loading: false,
      error: undefined,
      startPolling: jest.fn(),
      stopPolling: jest.fn(),
      refresh: jest.fn(),
    })

    // Create props with cluster nodes that match the search disabled mock data
    const propsWithSearchDisabledClusters: TopologyProps = {
      ...props1,
      elements: {
        ...props1.elements,
        nodes: [
          ...props1.elements.nodes,
          {
            id: 'cluster--magchen-vm',
            name: 'magchen-vm',
            type: 'cluster',
            uid: 'cluster--magchen-vm',
            specs: {
              clustersNames: ['magchen-vm'],
              raw: {
                metadata: {
                  name: 'magchen-vm',
                },
              },
            },
          },
        ],
      },
    }

    render(
      <StateProvider>
        <Topology {...propsWithSearchDisabledClusters} />
      </StateProvider>
    )
    // Wait for the alert to appear
    await waitFor(() => {
      expect(
        screen.getByText(
          'Currently, search is disabled on some of your managed clusters. Some data might be missing from the topology view.'
        )
      ).toBeInTheDocument()
    })

    // Verify the link to view clusters with search disabled is present
    expect(screen.getByText('View clusters with search add-on disabled.')).toBeInTheDocument()
  })

  test('should not show search disabled alert when no clusters have search disabled', async () => {
    // Mock empty response for search disabled clusters
    const emptySearchResponse = {
      data: {
        searchResult: [
          {
            items: [],
          },
        ],
      },
    }

    // Override the nock for this test
    nockSearch(mockSearchQuerySearchDisabledManagedClusters, emptySearchResponse)

    render(
      <StateProvider>
        <Topology {...props1} />
      </StateProvider>
    )

    // Wait to ensure the component has processed the empty response
    await waitFor(() => {
      // The alert should not be present
      expect(
        screen.queryByText(
          'Currently, search is disabled on some of your managed clusters. Some data might be missing from the topology view.'
        )
      ).not.toBeInTheDocument()
    })
  })

  test('should clear the graph when a refresh removes every node', async () => {
    const fromModelSpy = jest.spyOn(Visualization.prototype, 'fromModel')
    const { rerender } = render(
      <StateProvider>
        <Topology {...props1} />
      </StateProvider>
    )

    await waitFor(() => expect(fromModelSpy).toHaveBeenCalled())
    fromModelSpy.mockClear()

    rerender(
      <StateProvider>
        <Topology {...props1} elements={{ ...props1.elements, nodes: [], links: [] }} />
      </StateProvider>
    )

    await waitFor(() => {
      expect(fromModelSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          nodes: [],
          edges: [],
        })
      )
    })

    fromModelSpy.mockRestore()
  })

  test('should rebuild the graph when a refresh changes links but not nodes', async () => {
    const fromModelSpy = jest.spyOn(Visualization.prototype, 'fromModel')
    const { rerender } = render(
      <StateProvider>
        <Topology {...props1} />
      </StateProvider>
    )

    await waitFor(() => expect(fromModelSpy).toHaveBeenCalled())
    fromModelSpy.mockClear()

    const changedLinks = props1.elements.links.map((link, index) =>
      index === 0 ? { ...link, target: 'service--web' } : link
    )
    rerender(
      <StateProvider>
        <Topology {...props1} elements={{ ...props1.elements, links: changedLinks }} />
      </StateProvider>
    )

    await waitFor(() => {
      expect(fromModelSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          edges: expect.arrayContaining([
            expect.objectContaining({
              source: props1.elements.links[0].source,
              target: 'service--web',
            }),
          ]),
        })
      )
    })

    fromModelSpy.mockRestore()
  })
})

const props1: TopologyProps = {
  hubClusterName: 'local-cluster',
  elements: {
    nodes: [
      {
        id: 'application--demo',
        uid: 'application--demo',
        name: 'demo',
        namespace: 'default',
        type: 'application',
        specs: { isDesign: true },
      },
      {
        id: 'deployment--web',
        uid: 'deployment--web',
        name: 'web',
        namespace: 'default',
        type: 'deployment',
        specs: { isDesign: false },
      },
      {
        id: 'service--web',
        uid: 'service--web',
        name: 'web',
        namespace: 'default',
        type: 'service',
        specs: { isDesign: false },
      },
    ],
    links: [{ source: 'application--demo', target: 'deployment--web', type: 'deploys' }],
  },
  toolbarControl: {
    allClusters: undefined,
    activeClusters: undefined,
    setActiveClusters: mockSetActiveClusters,
    setAllClusters: mockSetAllClusters,
    allApplications: undefined,
    activeApplications: undefined,
    setAllApplications: mockSetAllApplications,
    setActiveApplications: mockSetActiveApplications,
    allTypes: undefined,
    activeTypes: undefined,
    setAllTypes: mockSetAllTypes,
    setActiveTypes: mockSetActiveTypes,
  },
  argoAppDetailsContainerControl: {
    argoAppDetailsContainerData: {
      page: 1,
      startIdx: 0,
      argoAppSearchToggle: false,
      expandSectionToggleMap: new Set(),
      selectedArgoAppList: [],
      isLoading: false,
    },
    handleArgoAppDetailsContainerUpdate: mockDispatchaction,
    handleErrorMsg: mockHandleerrormsg,
  },
  clusterDetailsContainerControl: {
    clusterDetailsContainerData: {
      page: 1,
      startIdx: 0,
      clusterSearchToggle: false,
      expandSectionToggleMap: new Set(),
      selectedClusterList: [],
    },
    handleClusterDetailsContainerUpdate: mockDispatchaction,
  },
  setDrawerContent: mockSetdrawercontent,
}
