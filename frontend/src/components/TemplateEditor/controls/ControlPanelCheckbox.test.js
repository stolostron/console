/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import ControlPanelCheckbox from './ControlPanelCheckbox'
import { render } from '@testing-library/react'
import { axe } from 'jest-axe'

import i18n from 'i18next'
import { clickElement } from '~/lib/test-util'

const t = i18n.t.bind(i18n)

export const control = {
  active: false,
  name: 'Name',
  tooltip: 'Application name',
  controlData: [],
  id: 'checkbox',
  type: 'checkbox',
}

const fn = jest.fn()

describe('ControlPanelCheckbox component', () => {
  it('renders as expected', async () => {
    const Component = () => {
      return <ControlPanelCheckbox key={'key'} control={control} controlId={'controlId'} handleChange={fn} i18n={t} />
    }

    const { getByTestId, asFragment, rerender } = render(<Component />)
    expect(asFragment()).toMatchSnapshot()

    await clickElement(getByTestId('controlId'))
    expect(control.active).toBe(true)

    control.active = 'true'
    rerender(<Component />)
    await clickElement(getByTestId('controlId'))
    expect(control.active).toBe(false)
  })

  it('renders the switch variant with a visible title and toggles with the next checked value', async () => {
    const switchControl = {
      active: true,
      name: 'Enable load balancer integration',
      switchTitle: 'Load balancer integration',
      variant: 'switch',
      id: 'enableCCM',
      type: 'checkbox',
    }
    const handleChange = jest.fn()
    const { container, getByRole, getByText } = render(
      <ControlPanelCheckbox
        control={switchControl}
        controlId="enableCCM"
        controlData={[]}
        handleChange={handleChange}
        i18n={t}
      />
    )

    expect(await axe(container)).toHaveNoViolations()
    expect(getByText('Load balancer integration')).toBeInTheDocument()
    await clickElement(getByRole('switch', { name: 'Enable load balancer integration' }))
    expect(switchControl.active).toBe(false)
    expect(handleChange).toHaveBeenCalled()
  })
})
