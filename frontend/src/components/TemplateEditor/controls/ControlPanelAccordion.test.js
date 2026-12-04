/* Copyright Contributors to the Open Cluster Management project */
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ControlPanelAccordion from './ControlPanelAccordion'

const i18n = (key) => key

const collapsableControl = {
  id: 'masterPool',
  type: 'section',
  collapsable: true,
  collapsed: true,
  subtitle: 'Control plane pool',
  content: [],
}

describe('ControlPanelAccordion', () => {
  afterEach(cleanup)

  it('expands and collapses when the whole header row is clicked', async () => {
    const user = userEvent.setup()
    render(
      <ControlPanelAccordion controlId="masterPool" control={{ ...collapsableControl }} controlData={[]} i18n={i18n} />
    )
    // the header row (role=button) and the nested toggle button share the section name
    const buttons = screen.getAllByRole('button', { name: /control plane pool/i })
    expect(buttons).toHaveLength(2)
    buttons.forEach((button) => expect(button).toHaveAttribute('aria-expanded', 'false'))

    // clicking anywhere on the header row (not just the toggle button) must expand
    await user.click(buttons[0])
    buttons.forEach((button) => expect(button).toHaveAttribute('aria-expanded', 'true'))

    await user.click(buttons[0])
    buttons.forEach((button) => expect(button).toHaveAttribute('aria-expanded', 'false'))
  })

  it('toggles exactly once when the toggle button itself is clicked', async () => {
    const user = userEvent.setup()
    render(
      <ControlPanelAccordion controlId="masterPool" control={{ ...collapsableControl }} controlData={[]} i18n={i18n} />
    )
    const [, toggleButton] = screen.getAllByRole('button', { name: /control plane pool/i })
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false')

    // if the header click handler also fired on this click it would toggle twice (no-op)
    await user.click(toggleButton)
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true')
  })

  it('toggles via keyboard on the header row', async () => {
    const user = userEvent.setup()
    render(
      <ControlPanelAccordion controlId="masterPool" control={{ ...collapsableControl }} controlData={[]} i18n={i18n} />
    )
    const [header] = screen.getAllByRole('button', { name: /control plane pool/i })
    header.focus()

    await user.keyboard('{Enter}')
    expect(header).toHaveAttribute('aria-expanded', 'true')

    await user.keyboard(' ')
    expect(header).toHaveAttribute('aria-expanded', 'false')
  })

  it('toggles via keyboard when the toggle button itself is focused', async () => {
    const user = userEvent.setup()
    render(
      <ControlPanelAccordion controlId="masterPool" control={{ ...collapsableControl }} controlData={[]} i18n={i18n} />
    )
    const [, toggleButton] = screen.getAllByRole('button', { name: /control plane pool/i })
    toggleButton.focus()

    // the header keydown handler must not preventDefault() these, so the button's
    // native Enter/Space activation still fires the toggle
    await user.keyboard('{Enter}')
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true')

    await user.keyboard(' ')
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false')
  })

  it('does not make non-collapsable titles interactive', () => {
    render(
      <ControlPanelAccordion
        controlId="nodes"
        control={{ id: 'nodes', type: 'title', title: 'Node pools', info: 'Node pools info' }}
        controlData={[]}
        i18n={i18n}
      />
    )
    expect(screen.getByText('Node pools info')).toBeInTheDocument()
    const header = screen.getByText('Node pools').closest('.creation-view-controls-title')
    expect(header).not.toHaveAttribute('role')
    expect(header).not.toHaveAttribute('tabindex')
  })
})
