/* Copyright Contributors to the Open Cluster Management project */

import { render, screen } from '@testing-library/react'
import { axe } from 'jest-axe'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { ansibleJobState, ansibleWorkflowState, configMapsState } from '../../../../../atoms'
import { clickByText, waitForText, clickElement, hoverElement } from '~/lib/test-util'
import { Cluster, ClusterStatus } from '../../../../../resources/utils'
import {
  type AnsibleJob,
  AnsibleJobApiVersion,
  AnsibleJobKind,
  type AnsibleWorkflow,
  AnsibleWorkflowKind,
} from '~/resources'
import { PluginContext } from '../../../../../lib/PluginContext'
import { mockOpenShiftConsoleConfigMap } from '../../../../../lib/test-metadata'
import { StatusField } from './StatusField'

const cluster: Cluster = {
  name: 'clusterName',
  displayName: 'clusterName',
  namespace: 'clusterName',
  uid: 'clusterName-uid',
  provider: undefined,
  status: ClusterStatus.creating,
  distribution: {
    ocp: {
      version: '1.2.3',
      availableUpdates: ['1.2.4', '1.2.5'],
      desiredVersion: '1.2.4',
      upgradeFailed: false,
    },
    upgradeInfo: {
      upgradeFailed: false,
      isUpgrading: true,
      isReadyUpdates: false,
      isReadySelectChannels: false,
      availableUpdates: ['1.2.4', '1.2.5'],
      currentVersion: '1.2.3',
      desiredVersion: '1.2.4',
      latestJob: {},
    },
    k8sVersion: '1.11',
    displayVersion: 'openshift',
    isManagedOpenShift: false,
  },
  labels: { abc: '123' },
  nodes: undefined,
  kubeApiServer: '',
  consoleURL: '',
  hasAutomationTemplate: false,
  hive: {
    isHibernatable: true,
    clusterPool: undefined,
    secrets: {
      installConfig: '',
    },
  },
  isHive: false,
  isManaged: true,
  isCurator: true,
  isHostedCluster: false,
  isSNOCluster: false,
  owner: {},
  kubeadmin: '',
  kubeconfig: '',
  isHypershift: true,
  isRegionalHubCluster: false,
}

describe('ScaleClusterAlert', () => {
  it('does not render without MachinePools', async () => {
    const Component = (props: { cluster: Cluster }) => (
      <StateProvider
        initializeStore={(store) => {
          store.set(configMapsState, [])
          store.set(ansibleJobState, [])
        }}
      >
        <MemoryRouter>
          <StatusField {...props} />
        </MemoryRouter>
      </StateProvider>
    )

    const props = { cluster }
    const { rerender } = render(Component(props))
    cluster.status = ClusterStatus.creating
    await waitForText('Creating')
    await clickElement(screen.getByText('Creating'))
    await waitForText('View logs')
    await clickElement(screen.getByText('View logs'))
    cluster.status = ClusterStatus.unreachable
    rerender(Component({ ...props }))
    await waitForText('Unreachable')
  })
})

describe('StatusField ansible hooks', () => {
  const posthookCluster: Cluster = {
    ...cluster,
    status: ClusterStatus.posthookfailed,
    isHypershift: false,
  }

  const ansibleJobPrehook: AnsibleJob = {
    apiVersion: AnsibleJobApiVersion,
    kind: AnsibleJobKind,
    metadata: {
      name: 'prehookjob-a',
      namespace: 'clusterName',
      annotations: { jobtype: 'prehook' },
    },
    status: {
      ansibleJobResult: {
        changed: true,
        failed: false,
        status: 'successful',
        url: '/ansible/prehook',
        finished: '2021-06-08T16:43:09.023018Z',
        started: '2021-06-08T16:43:01.853019Z',
      },
    },
  }

  const ansibleWorkflowPosthook: AnsibleWorkflow = {
    apiVersion: AnsibleJobApiVersion,
    kind: AnsibleWorkflowKind,
    metadata: {
      name: 'posthookjob-wf',
      namespace: 'clusterName',
      annotations: { jobtype: 'posthook' },
    },
    status: {
      ansibleWorkflowResult: {
        changed: false,
        failed: true,
        status: 'error',
        url: '/#/jobs/workflow/post',
        started: '2021-06-08T16:43:01.853019Z',
        finished: '2021-06-08T16:43:09.023018Z',
      },
    },
  }

  it('opens the posthook workflow URL from View logs', async () => {
    window.open = jest.fn()
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(configMapsState, [])
          store.set(ansibleJobState, [ansibleJobPrehook])
          store.set(ansibleWorkflowState, [ansibleWorkflowPosthook])
        }}
      >
        <MemoryRouter>
          <StatusField cluster={posthookCluster} />
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('Failed')
    await clickByText('Failed')
    await waitForText('View logs')
    await clickByText('View logs')
    expect(window.open).toHaveBeenCalledWith('/#/jobs/workflow/post')
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('HiveViewLogsLink (ACM-49555)', () => {
  const destroyingCluster: Cluster = {
    ...cluster,
    status: ClusterStatus.destroying,
    isHypershift: false,
    isHive: true,
    provider: undefined,
  }

  const mockPod = {
    apiVersion: 'v1',
    kind: 'Pod',
    metadata: {
      name: 'test-cluster-uninstall-abc',
      namespace: 'clusterName',
      creationTimestamp: '2026-01-01T00:00:00Z',
    },
  }

  function renderWithK8sWatch(watchReturn: [unknown, boolean, unknown]) {
    const mockUseK8sWatchResource = jest.fn().mockReturnValue(watchReturn)
    const pluginValue = {
      ocpApi: {
        useK8sWatchResource: mockUseK8sWatchResource,
        Timestamp: () => null,
      },
      acmExtensions: {},
      dataContext: {},
    }
    return render(
      <PluginContext.Provider value={pluginValue as any}>
        <StateProvider
          initializeStore={(store) => {
            store.set(configMapsState, [mockOpenShiftConsoleConfigMap])
            store.set(ansibleJobState, [])
          }}
        >
          <MemoryRouter>
            <StatusField cluster={destroyingCluster} />
          </MemoryRouter>
        </StateProvider>
      </PluginContext.Provider>
    )
  }

  it('enables View logs with correct href when deprovision pod exists', async () => {
    renderWithK8sWatch([[mockPod], true, undefined])
    await waitForText('Destroying')
    await clickElement(screen.getByText('Destroying'))
    await waitForText('View logs')
    const link = screen.getByText('View logs').closest('a')
    expect(link).toHaveAttribute(
      'href',
      `${mockOpenShiftConsoleConfigMap.data!.consoleURL}/k8s/ns/clusterName/pods/test-cluster-uninstall-abc/logs`
    )
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('disables View logs with tooltip when no pod exists (ACM-49555)', async () => {
    renderWithK8sWatch([[], true, undefined])
    await waitForText('Destroying')
    await clickElement(screen.getByText('Destroying'))
    await waitForText('View logs')
    const link = screen.getByText('View logs').closest('a')!
    expect(link).toHaveAttribute('aria-disabled', 'true')
    await hoverElement(link)
    await waitForText('No logs available')
  })

  it('disables View logs while loading even when pods are returned', async () => {
    renderWithK8sWatch([[mockPod], false, undefined])
    await waitForText('Destroying')
    await clickElement(screen.getByText('Destroying'))
    await waitForText('View logs')
    const link = screen.getByText('View logs').closest('a')
    expect(link).toHaveAttribute('aria-disabled', 'true')
  })
})
