/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import ControlPanelDisclosure from './ControlPanelDisclosure'

describe('ControlPanelDisclosure', () => {
  it('starts expanded and switches to the collapsed title when toggled', async () => {
    const user = userEvent.setup()
    const control = {
      title: 'Choose secondary network',
      collapsedTitle: 'Add secondary network',
      collapsed: false,
    }

    const { container } = render(
      <ControlPanelDisclosure control={control} controlId="secondaryNetworkDisclosure">
        <span id="disclosure-body" />
      </ControlPanelDisclosure>
    )

    expect(await axe(container)).toHaveNoViolations()
    expect(screen.getByText('Choose secondary network')).toBeInTheDocument()
    expect(document.getElementById('disclosure-body')).toBeTruthy()
    expect(document.getElementById('secondaryNetworkDisclosure-content')).not.toHaveAttribute('hidden')

    await user.click(screen.getByRole('button', { name: /Choose secondary network/i }))

    expect(control.collapsed).toBe(true)
    expect(screen.getByText('Add secondary network')).toBeInTheDocument()
    expect(document.getElementById('secondaryNetworkDisclosure-content')).toHaveAttribute('hidden')
  })

  it('starts collapsed when collapsed is true and falls back to title without collapsedTitle', async () => {
    const user = userEvent.setup()
    const control = { title: 'More options', collapsed: true }

    const { container } = render(
      <ControlPanelDisclosure control={control} controlId="moreOptions">
        <span id="collapsed-body" />
      </ControlPanelDisclosure>
    )

    expect(await axe(container)).toHaveNoViolations()
    expect(screen.getByText('More options')).toBeInTheDocument()
    expect(document.getElementById('moreOptions-content')).toHaveAttribute('hidden')

    await user.click(screen.getByRole('button', { name: /More options/i }))
    expect(control.collapsed).toBe(false)
    expect(document.getElementById('moreOptions-content')).not.toHaveAttribute('hidden')
  })
})
