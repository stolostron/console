/* Copyright Contributors to the Open Cluster Management project */

import { renderHook, waitFor } from '@testing-library/react'
import nock from 'nock'
import { CAPOA_KUBEVIRT_REQUIRED_COMPONENTS, useCheckCapoaKubeVirt } from './use-check-capoa-kubevirt'

function nockMceComponents(components: { name: string; enabled: boolean; ready?: boolean }[]) {
  return nock(process.env.JEST_DEFAULT_HOST as string)
    .get('/multiclusterengine/components')
    .reply(200, components)
}

describe('useCheckCapoaKubeVirt', () => {
  beforeEach(() => {
    nock.cleanAll()
  })

  test('returns enabled when cluster-api, CAPK, and CAPOA are enabled and ready', async () => {
    nockMceComponents(CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.map((name) => ({ name, enabled: true, ready: true })))
    const { result } = renderHook(() => useCheckCapoaKubeVirt())

    await waitFor(() => expect(result.current.loaded).toBe(true))

    expect(result.current.isCapoaKubeVirtEnabled).toBe(true)
    expect(result.current.missingComponents).toEqual([])
  })

  test('returns disabled when CAPK is missing', async () => {
    nockMceComponents([
      { name: 'cluster-api', enabled: true, ready: true },
      { name: 'cluster-api-provider-openshift-assisted', enabled: true, ready: true },
    ])
    const { result } = renderHook(() => useCheckCapoaKubeVirt())

    await waitFor(() => expect(result.current.loaded).toBe(true))

    expect(result.current.isCapoaKubeVirtEnabled).toBe(false)
    expect(result.current.missingComponents).toEqual(['cluster-api-provider-kubevirt-preview'])
  })

  test('returns enabled when the unreleased stable CAPK name is enabled and ready', async () => {
    nockMceComponents([
      { name: 'cluster-api', enabled: true, ready: true },
      { name: 'cluster-api-provider-kubevirt', enabled: true, ready: true },
      { name: 'cluster-api-provider-openshift-assisted', enabled: true, ready: true },
    ])
    const { result } = renderHook(() => useCheckCapoaKubeVirt())

    await waitFor(() => expect(result.current.loaded).toBe(true))

    expect(result.current.isCapoaKubeVirtEnabled).toBe(true)
    expect(result.current.missingComponents).toEqual([])
  })

  test('returns disabled when components are enabled but deployments are not ready', async () => {
    nockMceComponents(CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.map((name) => ({ name, enabled: true, ready: false })))
    const { result } = renderHook(() => useCheckCapoaKubeVirt())

    await waitFor(() => expect(result.current.loaded).toBe(true))

    expect(result.current.isCapoaKubeVirtEnabled).toBe(false)
    expect(result.current.missingComponents).toEqual([...CAPOA_KUBEVIRT_REQUIRED_COMPONENTS])
  })

  test('returns disabled when ready is omitted', async () => {
    nockMceComponents(CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.map((name) => ({ name, enabled: true })))
    const { result } = renderHook(() => useCheckCapoaKubeVirt())

    await waitFor(() => expect(result.current.loaded).toBe(true))

    expect(result.current.isCapoaKubeVirtEnabled).toBe(false)
    expect(result.current.missingComponents).toEqual([...CAPOA_KUBEVIRT_REQUIRED_COMPONENTS])
  })

  test('returns disabled when components exist but are disabled', async () => {
    nockMceComponents(CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.map((name) => ({ name, enabled: false, ready: true })))
    const { result } = renderHook(() => useCheckCapoaKubeVirt())

    await waitFor(() => expect(result.current.loaded).toBe(true))

    expect(result.current.isCapoaKubeVirtEnabled).toBe(false)
    expect(result.current.missingComponents).toEqual([...CAPOA_KUBEVIRT_REQUIRED_COMPONENTS])
  })
})
