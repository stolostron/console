/* Copyright Contributors to the Open Cluster Management project */

import {
  listNetworkAttachmentDefinitions,
  NetworkAttachmentDefinitionApiVersion,
  NetworkAttachmentDefinitionKind,
} from './network-attachment-definition'
import { listResources } from './utils/resource-request'

jest.mock('./utils/resource-request', () => {
  const actual = jest.requireActual('./utils/resource-request')
  return {
    ...actual,
    listResources: jest.fn(),
  }
})

const mockListResources = listResources as jest.Mock

describe('listNetworkAttachmentDefinitions', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('lists NetworkAttachmentDefinition resources from the hub', () => {
    const result = { promise: Promise.resolve([]), abort: jest.fn() }
    mockListResources.mockReturnValue(result)

    expect(listNetworkAttachmentDefinitions()).toBe(result)
    expect(mockListResources).toHaveBeenCalledWith({
      apiVersion: NetworkAttachmentDefinitionApiVersion,
      kind: NetworkAttachmentDefinitionKind,
    })
  })
})
