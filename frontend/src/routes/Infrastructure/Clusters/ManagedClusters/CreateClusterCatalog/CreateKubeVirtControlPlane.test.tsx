/* Copyright Contributors to the Open Cluster Management project */
import { render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { managedClusterAddonsState, multiClusterEnginesState } from '../../../../../atoms'
import { CAPOA_KUBEVIRT_REQUIRED_COMPONENTS } from '../../../../../hooks/use-check-capoa-kubevirt'
import { nockMultiClusterEngineComponents } from '../../../../../lib/nock-mce-components'
import { nockIgnoreApiPaths } from '../../../../../lib/nock-util'
import { nockHypershiftStatus } from '../../../../../lib/nock-hypershift-status'
import { clickByTestId, isCardEnabled, waitForNocks } from '../../../../../lib/test-util'
import { NavigationPath } from '../../../../../NavigationPath'
import { CreateKubeVirtControlPlane } from './CreateKubeVirtControlPlane'
import {
  mockManagedClusterAddOn,
  mockMultiClusterEngine,
  mockMultiClusterEngineWithHypershiftDisabled,
} from './sharedMocks'

describe('CreateKubeVirtControlPlane', () => {
  beforeEach(() => {
    nockIgnoreApiPaths()
  })

  const Component = ({ enableHypershift = true }: { enableHypershift?: boolean }) => {
    return (
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, mockManagedClusterAddOn)
          store.set(multiClusterEnginesState, [
            enableHypershift ? mockMultiClusterEngine : mockMultiClusterEngineWithHypershiftDisabled,
          ])
        }}
      >
        <MemoryRouter initialEntries={[NavigationPath.createKubeVirtControlPlane]}>
          <Routes>
            <Route path={NavigationPath.createKubeVirtControlPlane} element={<CreateKubeVirtControlPlane />} />
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
  }

  test('Hosted should be enabled when hypershift is enabled', async () => {
    const hypershiftStatusNock = nockHypershiftStatus(true)
    const mceComponentsNock = nockMultiClusterEngineComponents([])

    const { getByTestId } = render(<Component />)
    await waitForNocks([hypershiftStatusNock, mceComponentsNock])

    await waitFor(() => expect(isCardEnabled(getByTestId('hosted'))).toBe(true))
  })

  test('does not show the disabled warning while hypershift status is loading', async () => {
    const hypershiftStatusNock = nockHypershiftStatus(true)
    const mceComponentsNock = nockMultiClusterEngineComponents([])

    const { queryByText } = render(<Component />)
    expect(queryByText(/Hosted control plane operator must be enabled/)).not.toBeInTheDocument()

    await waitForNocks([hypershiftStatusNock, mceComponentsNock])
    expect(queryByText(/Hosted control plane operator must be enabled/)).not.toBeInTheDocument()
  })

  test('Hosted should be disabled when hypershift is disabled', async () => {
    const hypershiftStatusNock = nockHypershiftStatus(false)
    const mceComponentsNock = nockMultiClusterEngineComponents([])

    const { getByTestId } = render(<Component enableHypershift={false} />)
    await waitForNocks([hypershiftStatusNock, mceComponentsNock])

    expect(isCardEnabled(getByTestId('hosted'))).toBe(false)
    await clickByTestId('hosted')
  })

  test('Standalone card is enabled when CAPK and CAPOA components are enabled', async () => {
    const hypershiftStatusNock = nockHypershiftStatus(true)
    const mceComponentsNock = nockMultiClusterEngineComponents(
      CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.map((name) => ({ name, enabled: true, ready: true }))
    )

    const { getByTestId } = render(<Component />)
    await waitForNocks([hypershiftStatusNock, mceComponentsNock])

    await waitFor(() => expect(isCardEnabled(getByTestId('standalone'))).toBe(true))
    await clickByTestId('standalone')
  })

  test('Standalone card is disabled when CAPK/CAPOA components are off', async () => {
    const hypershiftStatusNock = nockHypershiftStatus(true)
    const mceComponentsNock = nockMultiClusterEngineComponents([])

    const { getByTestId, findByText } = render(<Component />)
    await waitForNocks([hypershiftStatusNock, mceComponentsNock])

    await waitFor(() => expect(isCardEnabled(getByTestId('standalone'))).toBe(false))
    expect(
      await findByText(
        /Cluster API, Cluster API Provider for KubeVirt, and Cluster API Provider for OpenShift Assisted must be enabled and their deployments available/
      )
    ).toBeInTheDocument()
    expect(await findByText(/View documentation/)).toBeInTheDocument()
    await clickByTestId('standalone')
  })

  test('Standalone enablement is independent of hypershift', async () => {
    const hypershiftStatusNock = nockHypershiftStatus(false)
    const mceComponentsNock = nockMultiClusterEngineComponents(
      CAPOA_KUBEVIRT_REQUIRED_COMPONENTS.map((name) => ({ name, enabled: true, ready: true }))
    )

    const { getByTestId } = render(<Component enableHypershift={false} />)
    await waitForNocks([hypershiftStatusNock, mceComponentsNock])

    expect(isCardEnabled(getByTestId('hosted'))).toBe(false)
    await waitFor(() => expect(isCardEnabled(getByTestId('standalone'))).toBe(true))
  })
})
