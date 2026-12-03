/* Copyright Contributors to the Open Cluster Management project */

import type { TFunction } from 'i18next'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import type { Policy } from '~/resources/policy'
import type { DependencySummary } from './policyDependencySummary'
import { getDependencySummaryText, PolicyDependenciesCell } from './PolicyDependenciesCell'

const t = ((key: string, options?: { count?: number }) =>
  key.replace('{{count}}', String(options?.count ?? ''))) as TFunction

const empty: DependencySummary = {
  total: 0,
  met: 0,
  notMet: 0,
  unknown: 0,
  invalid: 0,
  notEvaluated: false,
  unavailable: false,
}

test('formats observed, unknown, invalid, and not-evaluated counts', () => {
  expect(getDependencySummaryText(empty, t)).toBe('-')
  expect(getDependencySummaryText({ ...empty, total: 3, met: 1, notMet: 1, unknown: 1 }, t)).toBe(
    '1 not met, 1 met, 1 unknown'
  )
  expect(getDependencySummaryText({ ...empty, total: 3, notEvaluated: true }, t)).toBe('3 dependencies · not evaluated')
  expect(getDependencySummaryText({ ...empty, total: 2, invalid: 2 }, t)).toBe('2 invalid')
  expect(getDependencySummaryText({ ...empty, total: 2, met: 1 }, t)).toBe('Dependency status unavailable')
  expect(getDependencySummaryText({ ...empty, unavailable: true }, t)).toBe('Dependency status unavailable')
})

test.each([
  ['inform', 'low', { notMet: 1 }, 'pf-m-warning', 'Inform policy — waiting on dependencies.'],
  ['inform', 'high', { notMet: 1 }, 'pf-m-warning', 'Inform policy — waiting on dependencies.'],
  ['enforce', 'low', { notMet: 1 }, 'pf-m-danger', 'Enforce policy — dependencies that are not met block remediation.'],
  ['inform', 'high', { invalid: 1 }, 'pf-m-warning', 'Inform policy — waiting on dependencies.'],
  [
    'enforce',
    'low',
    { invalid: 1 },
    'pf-m-danger',
    'Enforce policy — dependencies that are not met block remediation.',
  ],
])(
  'keeps icon color and tooltip aligned for %s remediation at %s severity',
  async (remediationResult, severity, summaryCounts, iconClass, tooltipText) => {
    const user = userEvent.setup()
    const policy: Policy = {
      apiVersion: 'policy.open-cluster-management.io/v1',
      kind: 'Policy',
      metadata: { name: 'dependent-policy', namespace: 'default' },
      spec: {
        disabled: false,
        'policy-templates': [
          {
            objectDefinition: {
              apiVersion: 'v1',
              kind: 'ConfigMap',
              metadata: { name: 'example' },
              spec: { severity },
            },
          },
        ],
      },
      remediationResult,
    }
    const summary: DependencySummary = { ...empty, total: 1, ...summaryCounts }

    const { container } = render(
      <MemoryRouter>
        <PolicyDependenciesCell policy={policy} summary={summary} t={t} />
      </MemoryRouter>
    )

    const link = screen.getByRole('link')
    expect(link).not.toHaveAttribute('title')
    const tooltipTrigger = container.querySelector('.pf-v6-c-icon')
    expect(tooltipTrigger).toBeInTheDocument()
    expect(container.querySelector('.pf-v6-c-icon__content')).toHaveClass(iconClass)
    await user.hover(tooltipTrigger as HTMLElement)

    expect(await screen.findByRole('tooltip')).toHaveTextContent(tooltipText)
  }
)
