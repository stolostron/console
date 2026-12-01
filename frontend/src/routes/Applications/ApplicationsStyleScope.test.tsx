/* Copyright Contributors to the Open Cluster Management project */

import { render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import ApplicationsStyleScope, { APPLICATIONS_STYLE_SCOPE } from './ApplicationsStyleScope'

describe('ApplicationsStyleScope', () => {
  it('wraps its children in the scope the topology stylesheets are keyed on', () => {
    render(
      <ApplicationsStyleScope>
        <p>application content</p>
      </ApplicationsStyleScope>
    )

    const child = screen.getByText('application content')
    expect(child.closest(`.${APPLICATIONS_STYLE_SCOPE}`)).not.toBeNull()
  })

  it('adds nothing around content that is rendered outside it', () => {
    const { container } = render(
      <>
        <ApplicationsStyleScope>
          <p>inside</p>
        </ApplicationsStyleScope>
        <p>outside</p>
      </>
    )

    expect(screen.getByText('outside').closest(`.${APPLICATIONS_STYLE_SCOPE}`)).toBeNull()
    expect(container.querySelectorAll(`.${APPLICATIONS_STYLE_SCOPE}`)).toHaveLength(1)
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <ApplicationsStyleScope>
        <p>application content</p>
      </ApplicationsStyleScope>
    )

    expect(await axe(container)).toHaveNoViolations()
  })
})
