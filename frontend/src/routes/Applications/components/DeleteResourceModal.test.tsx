/* Copyright Contributors to the Open Cluster Management project */

import { render, screen, waitFor } from '@testing-library/react'
import i18n from 'i18next'
import { ApplicationSetApiVersion, ApplicationSetKind, IResource } from '../../../resources'
import { MemoryRouter } from 'react-router'
import { DeleteResourceModal, IDeleteResourceModalProps } from './DeleteResourceModal'
import { nockIgnoreApiPaths } from '../../../lib/nock-util'
import { clickByRole, waitForText } from '../../../lib/test-util'

const t = i18n.t.bind(i18n)

const mockDeleteApplication = jest.fn()
jest.mock('../../../lib/delete-application', () => ({
  deleteApplication: (...args: unknown[]) => mockDeleteApplication(...args),
}))

const mockNavigate = jest.fn()
jest.mock('react-router', () => ({
  ...jest.requireActual('react-router'),
  useNavigate: () => mockNavigate,
}))

function renderModal(overrides: Partial<IDeleteResourceModalProps> = {}) {
  const defaultProps: IDeleteResourceModalProps = {
    open: true,
    canRemove: true,
    resource: {
      apiVersion: ApplicationSetApiVersion,
      kind: ApplicationSetKind,
      metadata: { name: 'test-app', namespace: 'test-ns' },
    },
    loading: false,
    appSetPlacement: '',
    appSetsSharingPlacement: [],
    appKind: ApplicationSetKind,
    appSetApps: [],
    deleted: jest.fn(),
    close: jest.fn(),
    t,
    ...overrides,
  }
  return {
    ...render(
      <MemoryRouter>
        <DeleteResourceModal {...defaultProps} />
      </MemoryRouter>
    ),
    props: defaultProps,
  }
}

describe('DeleteResourceModal', () => {
  beforeEach(() => {
    nockIgnoreApiPaths()
    mockDeleteApplication.mockReset()
    mockNavigate.mockReset()
  })

  it('should render nothing when open is false', () => {
    render(
      <MemoryRouter>
        <DeleteResourceModal open={false} />
      </MemoryRouter>
    )
    expect(screen.queryByText(/permanently delete/i)).not.toBeInTheDocument()
  })

  it('should render delete appset without placement', async () => {
    const resource: IResource = {
      apiVersion: ApplicationSetApiVersion,
      kind: ApplicationSetKind,
      metadata: { name: 'appset1', namespace: 'appset1-ns' },
    }

    mockDeleteApplication.mockReturnValue({ promise: Promise.resolve([]) })
    const { props } = renderModal({ resource, appKind: resource.kind })

    await waitForText('Permanently delete ApplicationSet appset1?')
    await clickByRole('button', { name: /delete/i })
    await waitFor(() => expect(props.close).toHaveBeenCalled())
  })

  it('should render delete appset with placement', async () => {
    const resource: IResource = {
      apiVersion: ApplicationSetApiVersion,
      kind: ApplicationSetKind,
      metadata: { name: 'appset2', namespace: 'appset2-ns' },
    }

    renderModal({
      resource,
      appKind: resource.kind,
      appSetPlacement: 'appset2-placement',
      appSetApps: ['appset2-local-cluster'],
    })

    expect(screen.getByText('Permanently delete ApplicationSet appset2?')).toBeTruthy()
    expect(
      screen.getByText('The following Argo application(s) deployed by the application set will also be deleted:')
    ).toBeTruthy()
    await waitForText('appset2-local-cluster')
    await clickByRole('checkbox', undefined, 0)
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked()
    await waitForText('appset2-placement [Placement]')
  })

  it('should render delete appset with shared placement', () => {
    const resource: IResource = {
      apiVersion: ApplicationSetApiVersion,
      kind: ApplicationSetKind,
      metadata: { name: 'appset3', namespace: 'appset3-ns' },
    }

    renderModal({
      resource,
      appKind: resource.kind,
      appSetPlacement: 'appset3-placement',
      appSetsSharingPlacement: ['appset4'],
      appSetApps: ['appset3-local-cluster'],
    })

    expect(
      screen.getByText(
        'This application set uses placement "appset3-placement", which is not removable. This placement is shared by the following application set:'
      )
    ).toBeTruthy()
    expect(screen.getByText('appset4')).toBeTruthy()
  })

  it('should show error alert when delete fails with Error', async () => {
    mockDeleteApplication.mockImplementation(() => ({
      promise: Promise.reject(new Error('Forbidden: access denied')),
    }))
    const { props } = renderModal()

    await clickByRole('button', { name: /delete/i })
    await waitForText('Forbidden: access denied')
    expect(props.close).not.toHaveBeenCalled()
  })

  it('should show error alert when delete fails with string', async () => {
    mockDeleteApplication.mockImplementation(() => ({
      promise: Promise.reject('something went wrong'),
    }))
    renderModal()

    await clickByRole('button', { name: /delete/i })
    await waitForText('something went wrong')
  })

  it('should show fallback error when delete fails with non-Error/non-string', async () => {
    mockDeleteApplication.mockImplementation(() => ({
      promise: Promise.reject(42),
    }))
    renderModal()

    await clickByRole('button', { name: /delete/i })
    await waitForText('An unknown error occurred.')
  })

  it('should navigate on successful delete when redirect is provided', async () => {
    mockDeleteApplication.mockReturnValue({ promise: Promise.resolve([]) })
    const { props } = renderModal({ redirect: '/applications' })

    await clickByRole('button', { name: /delete/i })
    await waitFor(() => expect(props.close).toHaveBeenCalled())
    expect(mockNavigate).toHaveBeenCalledWith('/applications')
  })

  it('should not navigate on successful delete when no redirect', async () => {
    mockDeleteApplication.mockReturnValue({ promise: Promise.resolve([]) })
    const { props } = renderModal()

    await clickByRole('button', { name: /delete/i })
    await waitFor(() => expect(props.close).toHaveBeenCalled())
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('should render warnings alert when warnings prop is provided', () => {
    renderModal({ warnings: 'This application set is managed externally' })
    expect(screen.getByText('This application set is managed externally')).toBeInTheDocument()
  })

  it('should clear error when cancel is clicked after a failed delete', async () => {
    mockDeleteApplication.mockImplementation(() => ({
      promise: Promise.reject(new Error('Delete failed')),
    }))
    const { props } = renderModal()

    await clickByRole('button', { name: /delete/i })
    await waitForText('Delete failed')

    await clickByRole('button', { name: /cancel/i })
    expect(props.close).toHaveBeenCalled()
  })

  it('should disable delete and cancel buttons while deleting', async () => {
    let resolveDelete: (value: unknown) => void
    mockDeleteApplication.mockReturnValue({
      promise: new Promise((resolve) => {
        resolveDelete = resolve
      }),
    })
    renderModal()

    await clickByRole('button', { name: /delete/i })
    await waitFor(() => expect(screen.getByRole('button', { name: /delete/i })).toBeDisabled())
    expect(screen.getByRole('button', { name: /cancel/i })).toBeDisabled()

    resolveDelete!([])
    await waitFor(() => expect(screen.getByRole('button', { name: /cancel/i })).not.toBeDisabled())
  })
})
