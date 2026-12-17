// Copyright Contributors to the Open Cluster Management project

import type { SearchQuery } from '../types'
import {
  convertStringToQuery,
  formatNumber,
  isSearchAvailable,
  isYAMLEditAvailable,
  searchError,
  searchFailure,
  searchSuccess,
  shouldTrySearch,
} from './search-helper'

describe('convertStringToQuery', () => {
  it('parses a resource query without inferred related kinds', () => {
    const result: SearchQuery = {
      filters: [
        { property: 'kind', values: ['Deployment'] },
        { property: 'name', values: ['test'] },
      ],
      keywords: [],
      relatedKinds: [],
    }

    expect(convertStringToQuery('kind:Deployment name:test')).toEqual(result)
  })

  it('parses filters and keywords', () => {
    const expected: SearchQuery = {
      filters: [
        { property: 'namespace', values: ['default'] },
        { property: 'kind', values: ['Service'] },
      ],
      keywords: ['frontend'],
      relatedKinds: [],
    }

    expect(convertStringToQuery('frontend namespace:default kind:Service')).toEqual(expected)
  })
})

describe('formatNumber', () => {
  it('format some numbers', () => {
    expect(formatNumber(1)).toEqual(1)
    expect(formatNumber(1000)).toEqual('1k')
  })
})

describe('various search helper functions', () => {
  it('call search helper functions', () => {
    searchFailure()
    searchError()
    searchSuccess()
    expect(shouldTrySearch()).toEqual(true)
    expect(isSearchAvailable()).toEqual(true)
    expect(isYAMLEditAvailable()).toEqual(true)
  })
})
