/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import ControlPanel from './ControlPanel'

const i18n = (key) => key

describe('ControlPanel disclosure, form rows, and links', () => {
  it('groups disclosure members, skips hidden form-row fields, and runs link onSelect', async () => {
    const user = userEvent.setup()
    const onChange = jest.fn()
    const remove = {
      id: 'removeSecondaryNetwork',
      type: 'link',
      name: 'Remove secondary network',
      variant: 'danger',
      disclosure: 'secondaryNetworkDisclosure',
      onSelect: jest.fn(),
    }
    const controlData = [
      {
        id: 'secondaryNetworkDisclosure',
        type: 'disclosure',
        title: 'Choose secondary network',
        collapsedTitle: 'Add secondary network',
        collapsed: false,
      },
      {
        id: 'secondaryNetworkName',
        type: 'text',
        name: 'Secondary network',
        disclosure: 'secondaryNetworkDisclosure',
        active: 'tenant/vlan',
      },
      remove,
      {
        id: 'apiVIP',
        type: 'text',
        name: 'API VIP',
        formRow: 'bridgeVips',
        active: '192.168.1.100',
      },
      {
        id: 'ingressVIP',
        type: 'text',
        name: 'Ingress VIP',
        formRow: 'bridgeVips',
        active: '192.168.1.101',
        hidden: true,
      },
    ]

    const { container } = render(
      <ControlPanel
        controlData={controlData}
        handleControlChange={jest.fn()}
        onChange={onChange}
        i18n={i18n}
        notifications={[]}
        isLoaded
      />
    )

    expect(await axe(container)).toHaveNoViolations()
    expect(screen.getByText('Choose secondary network')).toBeInTheDocument()
    expect(screen.getByText('Secondary network')).toBeInTheDocument()
    expect(screen.getByText('API VIP')).toBeInTheDocument()
    expect(screen.queryByText('Ingress VIP')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove secondary network' }))
    expect(onChange).toHaveBeenCalledWith(remove)
  })

  it('does not render a hidden disclosure', async () => {
    const { container } = render(
      <ControlPanel
        controlData={[
          {
            id: 'hiddenDisclosure',
            type: 'disclosure',
            title: 'Hidden section',
            collapsed: false,
            hidden: true,
          },
          {
            id: 'hiddenChild',
            type: 'text',
            name: 'Hidden child',
            disclosure: 'hiddenDisclosure',
            active: '',
          },
        ]}
        handleControlChange={jest.fn()}
        i18n={i18n}
        notifications={[]}
        isLoaded
      />
    )

    expect(await axe(container)).toHaveNoViolations()
    expect(screen.queryByText('Hidden section')).not.toBeInTheDocument()
    expect(screen.queryByText('Hidden child')).not.toBeInTheDocument()
  })
})
