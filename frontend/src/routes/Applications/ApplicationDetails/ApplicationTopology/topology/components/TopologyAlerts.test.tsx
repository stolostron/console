/* Copyright Contributors to the Open Cluster Management project */
import { render, screen, act } from '@testing-library/react'
import i18n from 'i18next'
import { axe } from 'jest-axe'
import type { TopologyNode } from '../../types'
import { missingGitOpsClusterAlert } from '../../analysis/createSuggestsPlacement'
import { TopologyAlertActionType, type TopologyAlert } from '../../analysis/utils'
import { TopologyAlerts } from './TopologyAlerts'
import { clickElementWithFakeTimers } from '~/lib/test-util'

jest.mock('~/lib/acm-i18next', () => ({
  ...jest.requireActual('~/lib/acm-i18next'),
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

const createNode = (name = 'test-appset'): TopologyNode => ({
  name,
  namespace: 'openshift-gitops',
  type: 'applicationset',
  specs: {},
})

const createAlert = (overrides: Partial<TopologyAlert> = {}): TopologyAlert => ({
  id: overrides.id ?? 'alert-1::message',
  status: overrides.status ?? 'red',
  title: overrides.title ?? 'Alert title',
  description: overrides.description ?? {
    message: 'Alert message',
    bullets: [{ title: 'Suggestion', content: ['key: value'] }],
  },
  actions: overrides.actions,
  isMajor: overrides.isMajor,
})

describe('TopologyAlerts', () => {
  let usingFakeTimers = false

  beforeEach(() => {
    jest.useFakeTimers()
    usingFakeTimers = true
  })

  afterEach(() => {
    if (usingFakeTimers) {
      jest.runOnlyPendingTimers()
    }
    jest.useRealTimers()
    usingFakeTimers = false
  })

  it('renders the processing overlay', () => {
    render(<TopologyAlerts alerts={[]} currentAlertsKey="" isProcessingSave />)
    expect(screen.getByText('Progressing...')).toBeInTheDocument()
  })

  it('renders the processing overlay while ApplicationSet is creating (ACM-46011)', () => {
    render(<TopologyAlerts alerts={[]} currentAlertsKey="" isCreatingProgressing />)
    expect(screen.getByText('Progressing...')).toBeInTheDocument()
  })

  it('renders the analyzing overlay', () => {
    render(<TopologyAlerts alerts={[]} currentAlertsKey="" isAnalyzing />)
    expect(screen.getByText('Analyzing...')).toBeInTheDocument()
  })

  it('returns null when there are no alerts', () => {
    const { container } = render(<TopologyAlerts alerts={[]} currentAlertsKey="" />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders alerts, truncates long messages, and shows yaml bullets', async () => {
    const longMessage = 'x'.repeat(320)
    render(
      <TopologyAlerts
        alerts={[
          createAlert({ description: { message: longMessage, bullets: [{ title: 'YAML', content: ['a: 1'] }] } }),
        ]}
        currentAlertsKey="1"
      />
    )

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    expect(screen.getByText('Alert title')).toBeInTheDocument()
    expect(screen.getByText(`${'x'.repeat(312)}...`)).toBeInTheDocument()
    expect(screen.getByText('YAML')).toBeInTheDocument()
    expect(screen.getByText('a: 1')).toBeInTheDocument()
  })

  it('emphasizes the pull models in the missing GitOpsCluster alert', async () => {
    const alerts: TopologyAlert[] = []
    missingGitOpsClusterAlert(alerts, i18n.t)
    render(<TopologyAlerts alerts={alerts} currentAlertsKey="missing-gitops-cluster" />)

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    expect(screen.getAllByText('Argo CD ManifestWork pull', { selector: 'strong' }).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Argo CD Agent pull', { selector: 'strong' }).length).toBeGreaterThan(0)
    expect(
      screen.getByText('will require a GitOps operator on each remote cluster.', { exact: false })
    ).toBeInTheDocument()
  })

  it('copies a command bullet and invokes its inline sync action', async () => {
    const command = 'oc get deployments -n demo'
    const node = createNode()
    const onSyncResources = jest.fn()
    const writeText = jest.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })

    render(
      <TopologyAlerts
        alerts={[
          createAlert({
            description: {
              message: 'Sync failed',
              bullets: [
                { title: 'Run this command', command: [command], link: { label: 'Sync resources', syncNode: node } },
              ],
            },
          }),
        ]}
        currentAlertsKey="command"
        onSyncResources={onSyncResources}
      />
    )

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    const commandText = screen.getByText(command)
    expect(commandText).toHaveStyle({ color: 'var(--pf-t--global--text--color--link--default)' })

    await clickElementWithFakeTimers(screen.getByRole('button', { name: 'Copy to clipboard' }))
    await clickElementWithFakeTimers(screen.getByRole('button', { name: 'Sync resources' }))

    expect(writeText).toHaveBeenCalledWith(command)
    expect(onSyncResources).toHaveBeenCalledWith(node)
  })

  it('renders command text at 9pt and scrolls after five lines', async () => {
    const command = 'line one\nline two\nline three\nline four\nline five\nline six'
    render(
      <TopologyAlerts
        alerts={[
          createAlert({
            description: {
              message: 'Alert message',
              bullets: [{ title: 'Command', command: command.split('\n') }],
            },
          }),
        ]}
        currentAlertsKey="command-scroll"
      />
    )

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    const commandText = screen.getByText((_, element) => element?.tagName === 'PRE' && element.textContent === command)
    expect(commandText).toHaveStyle({
      fontSize: '9pt',
      lineHeight: '1.2',
      maxHeight: 'calc(5 * 1.2em)',
      overflowY: 'auto',
    })
  })

  it('sorts major alerts before non-major and red before yellow', async () => {
    const { container } = render(
      <TopologyAlerts
        alerts={[
          createAlert({ id: 'yellow::msg', title: 'Yellow', status: 'yellow', isMajor: false }),
          createAlert({ id: 'red::msg', title: 'Red major', status: 'red', isMajor: true }),
          createAlert({ id: 'orange::msg', title: 'Orange', status: 'orange', isMajor: false }),
        ]}
        currentAlertsKey="sort"
      />
    )

    await act(async () => {
      jest.advanceTimersByTime(500)
    })

    const alertIds = Array.from(container.querySelectorAll('[id$="::msg"]')).map((element) => element.id)
    expect(alertIds).toEqual(['red::msg', 'yellow::msg', 'orange::msg'])
  })

  it('invokes action callbacks for alert actions', async () => {
    const node = createNode()
    const onEditAppSet = jest.fn()
    const onEditYaml = jest.fn()
    const onSyncResources = jest.fn()
    const onLaunchArgo = jest.fn()
    const onViewLogs = jest.fn()

    render(
      <TopologyAlerts
        alerts={[
          createAlert({
            actions: [
              { label: 'Edit application', type: TopologyAlertActionType.editAppSet, node },
              {
                label: 'Edit YAML',
                type: TopologyAlertActionType.editYaml,
                node,
                highlightEditorPath: 'ApplicationSet.spec.generators',
              },
              { label: 'Sync resources', type: TopologyAlertActionType.syncResources, node },
              { label: 'Launch Argo editor', type: TopologyAlertActionType.launchArgo, node },
              { label: 'Show logs', type: TopologyAlertActionType.showLog, node },
            ],
          }),
        ]}
        currentAlertsKey="actions"
        onEditAppSet={onEditAppSet}
        onEditYaml={onEditYaml}
        onSyncResources={onSyncResources}
        onLaunchArgo={onLaunchArgo}
        onViewLogs={onViewLogs}
      />
    )

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    await clickElementWithFakeTimers(screen.getByText('Edit application'))
    await clickElementWithFakeTimers(screen.getByText('Edit YAML'))
    await clickElementWithFakeTimers(screen.getByText('Sync resources'))
    await clickElementWithFakeTimers(screen.getByText('Launch Argo editor'))
    await clickElementWithFakeTimers(screen.getByText('Show logs'))

    expect(onEditAppSet).toHaveBeenCalledWith(node)
    expect(onEditYaml).toHaveBeenCalledWith(node, 'ApplicationSet.spec.generators')
    expect(onSyncResources).toHaveBeenCalledWith(node)
    expect(onLaunchArgo).toHaveBeenCalledWith(node)
    expect(onViewLogs).toHaveBeenCalledWith(node)
  })

  it('dismisses alerts when the close button is clicked', async () => {
    render(<TopologyAlerts alerts={[createAlert()]} currentAlertsKey="close" />)

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    const closeButton = screen.getByRole('button', { name: /close/i })
    await clickElementWithFakeTimers(closeButton)

    expect(screen.queryByText('Alert title')).not.toBeInTheDocument()
  })

  it('shows a previously dismissed alert again when currentAlertsKey changes', async () => {
    const alert = createAlert({ id: 'shared-id::message', title: 'Shared alert' })
    const { rerender } = render(<TopologyAlerts alerts={[alert]} currentAlertsKey="app-a" />)

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    await clickElementWithFakeTimers(screen.getByRole('button', { name: /close/i }))

    expect(screen.queryByText('Shared alert')).not.toBeInTheDocument()

    rerender(<TopologyAlerts alerts={[alert]} currentAlertsKey="app-b" />)

    await act(async () => {
      jest.advanceTimersByTime(150)
    })

    expect(screen.getByText('Shared alert')).toBeInTheDocument()
  })

  it('does not re-add alerts from cancelled stagger timers after alerts are cleared', async () => {
    const alert = createAlert({ id: 'stagger::msg', title: 'Stagger alert' })
    const { rerender } = render(<TopologyAlerts alerts={[alert]} currentAlertsKey="stagger" />)

    rerender(<TopologyAlerts alerts={[]} currentAlertsKey="stagger" />)

    await act(async () => {
      jest.advanceTimersByTime(1000)
    })

    expect(screen.queryByText('Stagger alert')).not.toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <TopologyAlerts
        alerts={[
          createAlert({
            actions: [{ label: 'Edit application', type: TopologyAlertActionType.editAppSet, node: createNode() }],
          }),
        ]}
        currentAlertsKey="a11y"
      />
    )

    // Allow staggered alert render to complete
    act(() => {
      jest.advanceTimersByTime(150)
    })

    jest.useRealTimers()
    usingFakeTimers = false
    expect(await axe(container)).toHaveNoViolations()
  })
})
