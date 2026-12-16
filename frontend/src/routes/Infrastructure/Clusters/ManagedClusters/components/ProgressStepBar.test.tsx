/* Copyright Contributors to the Open Cluster Management project */

import nock from 'nock'
import {
  type AnsibleJob,
  AnsibleJobApiVersion,
  AnsibleJobKind,
  type AnsibleWorkflow,
  AnsibleWorkflowKind,
  ClusterCurator,
  ClusterCuratorApiVersion,
  ClusterCuratorKind,
  getResourceApiPathTestHelper,
  Pod,
  PodApiVersion,
  PodKind,
} from '../../../../../resources'
import { Cluster, ClusterStatus } from '../../../../../resources/utils'
import { render, waitFor } from '@testing-library/react'
import { axe } from 'jest-axe'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { ansibleJobState, ansibleWorkflowState, clusterCuratorsState, configMapsState } from '../../../../../atoms'
import { mockOpenShiftConsoleConfigMap } from '../../../../../lib/test-metadata'
import { clickByTestId, clickByText, waitForCalled, waitForNocks, waitForText } from '../../../../../lib/test-util'
import { ClusterDetailsContext } from '../ClusterDetails/ClusterDetails'
import { ProgressStepBar } from './ProgressStepBar'
import { nockIgnoreApiPaths, nockList } from '../../../../../lib/nock-util'

const mockCluster: Cluster = {
  name: 'test-cluster',
  displayName: 'test-cluster',
  namespace: 'test-cluster',
  uid: 'test-cluster-uid',
  status: ClusterStatus.prehookjob,
  distribution: {
    k8sVersion: '1.19',
    ocp: undefined,
    displayVersion: '1.19',
    isManagedOpenShift: false,
  },
  labels: undefined,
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
  isCurator: false,
  isHostedCluster: false,
  isSNOCluster: false,
  owner: {},
  kubeconfig: '',
  kubeadmin: '',
  isHypershift: false,
  isRegionalHubCluster: false,
}

const mockClusterUpdatesAvailable: Cluster = {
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
const mockClusterPosthook: Cluster = {
  name: 'test-cluster',
  displayName: 'test-cluster',
  namespace: 'test-cluster',
  uid: 'test-cluster-uid',
  status: ClusterStatus.posthookjob,
  distribution: {
    k8sVersion: '1.19',
    ocp: undefined,
    displayVersion: '1.19',
    isManagedOpenShift: false,
  },
  labels: undefined,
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
  isCurator: false,
  isHostedCluster: false,
  isSNOCluster: false,
  owner: {},
  kubeconfig: '',
  kubeadmin: '',
  isHypershift: false,
  isRegionalHubCluster: false,
}

const clusterCurator1: ClusterCurator = {
  apiVersion: ClusterCuratorApiVersion,
  kind: ClusterCuratorKind,
  metadata: {
    name: 'test-cluster',
    namespace: 'test-cluster',
  },
  spec: {
    desiredCuration: 'install',
    install: {
      towerAuthSecret: 'ansible-credential-i',
      prehook: [
        {
          name: 'test-job-i',
        },
      ],
    },
  },
}

const clusterCuratorConditionFailedPrehook: ClusterCurator = {
  apiVersion: ClusterCuratorApiVersion,
  kind: ClusterCuratorKind,
  metadata: {
    name: 'test-cluster',
    namespace: 'test-cluster',
  },
  spec: {
    desiredCuration: 'install',
    install: {
      towerAuthSecret: 'ansible-credential-i',
      prehook: [
        {
          name: 'test-job-i',
        },
      ],
    },
  },
  status: {
    conditions: [
      {
        lastTransitionTime: new Date(),
        message:
          'curator-job-llmxl DesiredCuration: install Failed - AnsibleJob test-cluster/prehookjob exited with an error',
        reason: 'Job_failed',
        status: 'True',
        type: 'clustercurator-job',
      },
    ],
  },
}

const clusterCuratorConditionFailedPosthook: ClusterCurator = {
  apiVersion: ClusterCuratorApiVersion,
  kind: ClusterCuratorKind,
  metadata: {
    name: 'test-cluster',
    namespace: 'test-cluster',
  },
  spec: {
    desiredCuration: 'install',
    install: {
      towerAuthSecret: 'ansible-credential-i',
      posthook: [
        {
          name: 'test-job-i',
        },
      ],
    },
  },
  status: {
    conditions: [
      {
        lastTransitionTime: new Date(),
        message:
          'curator-job-llmxl DesiredCuration: install Failed - AnsibleJob test-cluster/posthookjob-k92td exited with an error',
        reason: 'Job_failed',
        status: 'True',
        type: 'clustercurator-job',
      },
    ],
  },
}

const ansibleJob: AnsibleJob = {
  apiVersion: AnsibleJobApiVersion,
  kind: AnsibleJobKind,
  metadata: {
    name: 'ansible-job',
    namespace: 'test-cluster',
    annotations: {
      jobtype: 'prehook',
    },
  },
  status: {
    ansibleJobResult: {
      changed: true,
      failed: false,
      status: 'pending',
      url: '/ansible/url',
      finished: '2021-06-08T16:43:09.023018Z',
      started: '2021-06-08T16:43:01.853019Z',
    },
  },
}
const ansibleJobFailedPrehook: AnsibleJob = {
  apiVersion: AnsibleJobApiVersion,
  kind: AnsibleJobKind,
  metadata: {
    name: 'failed-ansible-job',
    namespace: 'test-cluster',
    annotations: {
      jobtype: 'prehook',
    },
  },
  status: {
    ansibleJobResult: {
      changed: true,
      failed: false,
      status: 'error',
      finished: '2021-06-08T16:43:09.023018Z',
      started: '2021-06-08T16:43:01.853019Z',
    },
  },
}

const ansibleJobFailedPosthook: AnsibleJob = {
  apiVersion: AnsibleJobApiVersion,
  kind: AnsibleJobKind,
  metadata: {
    name: 'failed-ansible-job',
    namespace: 'test-cluster',
    annotations: {
      jobtype: 'posthook',
    },
  },
  status: {
    ansibleJobResult: {
      changed: true,
      failed: false,
      status: 'error',
      finished: '2021-06-08T16:43:09.023018Z',
      started: '2021-06-08T16:43:01.853019Z',
    },
  },
}

const FailedAnsibleJobPrehook: Pod = {
  apiVersion: PodApiVersion,
  kind: PodKind,
  metadata: {
    name: 'prehookjob-9876',
    namespace: 'cluster',
  },
}

const FailedAnsibleJobPosthook: Pod = {
  apiVersion: PodApiVersion,
  kind: PodKind,
  metadata: {
    name: 'posthookjob-k92td-1234',
    namespace: 'cluster',
  },
}

const ansibleWorkflowPrehook: AnsibleWorkflow = {
  apiVersion: AnsibleJobApiVersion,
  kind: AnsibleWorkflowKind,
  metadata: {
    name: 'prehookjob-workflow',
    namespace: 'test-cluster',
    annotations: {
      jobtype: 'prehook',
    },
  },
  status: {
    ansibleWorkflowResult: {
      changed: false,
      failed: false,
      status: 'successful',
      url: 'https://aap.example.com/#/jobs/workflow/1',
      started: '2021-06-08T16:43:01.853019Z',
      finished: '2021-06-08T16:43:09.023018Z',
    },
  },
}

describe('ProgressStepBar', () => {
  test('renders progress bar', async () => {
    const context: Partial<ClusterDetailsContext> = { cluster: mockCluster }
    render(
      <StateProvider initializeStore={(store) => store.set(clusterCuratorsState, [clusterCurator1])}>
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('Creating cluster')
    await waitForText('0 of 4 steps completed')
    await waitForText('No jobs selected')
    await waitForText('In progress')
    await waitForText('Posthook')
    await waitForText('Cluster install')
  })
  test('log link opens new window', async () => {
    window.open = jest.fn()
    const context: Partial<ClusterDetailsContext> = { cluster: mockCluster }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterCuratorsState, [clusterCurator1])
          store.set(ansibleJobState, [ansibleJob])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await waitForText('Creating cluster')
    await waitForText('0 of 4 steps completed')
    await waitForText('No jobs selected')
    await waitForText('In progress')
    await waitForText('Posthook')
    await waitForText('Cluster install')
    await clickByText('View logs')
    await waitForCalled(window.open as jest.Mock)
  })

  test('workflow URL opens AAP logs', async () => {
    window.open = jest.fn()
    const context: Partial<ClusterDetailsContext> = { cluster: mockCluster }
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterCuratorsState, [clusterCurator1])
          store.set(ansibleJobState, [ansibleJobFailedPrehook])
          store.set(ansibleWorkflowState, [ansibleWorkflowPrehook])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
    expect(window.open).toHaveBeenCalledWith('https://aap.example.com/#/jobs/workflow/1')
    expect(await axe(container)).toHaveNoViolations()
  })

  test('workflow URL opens AAP logs when cluster name differs from namespace', async () => {
    window.open = jest.fn()
    const cluster = { ...mockCluster, namespace: 'clusters' }
    const curator = {
      ...clusterCurator1,
      metadata: { ...clusterCurator1.metadata, namespace: 'clusters' },
    }
    const workflow = {
      ...ansibleWorkflowPrehook,
      metadata: { ...ansibleWorkflowPrehook.metadata, namespace: 'clusters' },
    }
    const context: Partial<ClusterDetailsContext> = { cluster }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterCuratorsState, [curator])
          store.set(ansibleJobState, [])
          store.set(ansibleWorkflowState, [workflow])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
    expect(window.open).toHaveBeenCalledWith('https://aap.example.com/#/jobs/workflow/1')
  })

  test('hypershift logs link', async () => {
    window.open = jest.fn()
    const context: Partial<ClusterDetailsContext> = { cluster: mockClusterUpdatesAvailable }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterCuratorsState, [clusterCurator1])
          store.set(ansibleJobState, [ansibleJob])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
  })

  test('OCP job logs links for prehook job', async () => {
    window.open = jest.fn()
    nockIgnoreApiPaths()
    const nocks = [
      nockList(
        { apiVersion: PodApiVersion, kind: PodKind, metadata: { namespace: mockCluster.namespace } },
        [FailedAnsibleJobPrehook],
        ['job-name=prehookjob']
      ),
    ]
    const context: Partial<ClusterDetailsContext> = { cluster: mockCluster }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterCuratorsState, [clusterCuratorConditionFailedPrehook])
          store.set(ansibleJobState, [ansibleJobFailedPrehook])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
    await waitForNocks(nocks)
    expect(window.open).toHaveBeenLastCalledWith('/k8s/ns/test-cluster/pods/prehookjob-9876/logs')
  })
  test('OCP job logs links for posthook job', async () => {
    window.open = jest.fn()
    nockIgnoreApiPaths()
    const nocks = [
      nockList(
        { apiVersion: PodApiVersion, kind: PodKind, metadata: { namespace: mockCluster.namespace } },
        [FailedAnsibleJobPosthook],
        ['job-name=posthookjob-k92td']
      ),
    ]
    const context: Partial<ClusterDetailsContext> = { cluster: mockClusterPosthook }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(clusterCuratorsState, [clusterCuratorConditionFailedPosthook])
          store.set(ansibleJobState, [ansibleJobFailedPosthook])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByTestId('posthook-link')
    await waitForNocks(nocks)
    expect(window.open).toHaveBeenLastCalledWith('/k8s/ns/test-cluster/pods/posthookjob-k92td-1234/logs')
  })

  test('creating standalone cluster opens the namespace job pod when no Hive provision pod exists', async () => {
    window.open = jest.fn()
    nockIgnoreApiPaths()
    const jobPod: Pod = {
      apiVersion: PodApiVersion,
      kind: PodKind,
      metadata: {
        name: 'rhcos-url-resolve-4.22-abc',
        namespace: 'test-cluster',
        creationTimestamp: '2026-12-15T19:00:00Z',
      },
    }
    const nocks = [
      nockList(
        { apiVersion: PodApiVersion, kind: PodKind, metadata: { namespace: 'test-cluster' } },
        [],
        ['hive.openshift.io/cluster-deployment-name=test-cluster', 'hive.openshift.io/job-type=provision']
      ),
      nockList({ apiVersion: PodApiVersion, kind: PodKind, metadata: { namespace: 'test-cluster' } }, [jobPod]),
    ]
    const context: Partial<ClusterDetailsContext> = {
      cluster: {
        ...mockCluster,
        status: ClusterStatus.creating,
        annotations: { 'cluster.open-cluster-management.io/provisioner': 'capoa-kubevirt' },
      },
    }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(configMapsState, [mockOpenShiftConsoleConfigMap])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
    await waitForNocks(nocks)
    expect(window.open).toHaveBeenCalledWith(
      `${mockOpenShiftConsoleConfigMap.data!.consoleURL}/k8s/ns/test-cluster/pods/rhcos-url-resolve-4.22-abc/logs`
    )
  })

  test('creating Hive cluster opens the namespace pod list when no provision pod exists', async () => {
    window.open = jest.fn()
    nockIgnoreApiPaths()
    const leftoverPod: Pod = {
      apiVersion: PodApiVersion,
      kind: PodKind,
      metadata: {
        name: 'imageset-job',
        namespace: 'test-cluster',
        creationTimestamp: '2026-12-15T19:00:00Z',
      },
    }
    const provisionNock = nockList(
      { apiVersion: PodApiVersion, kind: PodKind, metadata: { namespace: 'test-cluster' } },
      [],
      ['hive.openshift.io/cluster-deployment-name=test-cluster', 'hive.openshift.io/job-type=provision']
    )
    const podPath = getResourceApiPathTestHelper({
      apiVersion: PodApiVersion,
      kind: PodKind,
      metadata: { namespace: 'test-cluster' },
    })
    const unlabeledList = nock(process.env.JEST_DEFAULT_HOST as string)
      .get(podPath)
      .reply(200, { items: [leftoverPod] })
    const context: Partial<ClusterDetailsContext> = {
      cluster: { ...mockCluster, status: ClusterStatus.creating, isHive: true },
    }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(configMapsState, [mockOpenShiftConsoleConfigMap])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
    await waitForNocks([provisionNock])
    expect(window.open).toHaveBeenCalledWith(
      `${mockOpenShiftConsoleConfigMap.data!.consoleURL}/k8s/ns/test-cluster/pods`
    )
    expect(unlabeledList.isDone()).toBe(false)
    nock.cleanAll()
  })

  test('standalone cluster opens the namespace pod list when listing pods fails', async () => {
    window.open = jest.fn()
    nockIgnoreApiPaths()
    const provisionNock = nockList(
      { apiVersion: PodApiVersion, kind: PodKind, metadata: { namespace: 'test-cluster' } },
      [],
      ['hive.openshift.io/cluster-deployment-name=test-cluster', 'hive.openshift.io/job-type=provision']
    )
    const podPath = getResourceApiPathTestHelper({
      apiVersion: PodApiVersion,
      kind: PodKind,
      metadata: { namespace: 'test-cluster' },
    })
    const failingList = nock(process.env.JEST_DEFAULT_HOST as string)
      .get(podPath)
      .reply(500, { message: 'list failed' })
    const context: Partial<ClusterDetailsContext> = {
      cluster: {
        ...mockCluster,
        status: ClusterStatus.creating,
        annotations: { 'cluster.open-cluster-management.io/provisioner': 'capoa-kubevirt' },
      },
    }
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(configMapsState, [mockOpenShiftConsoleConfigMap])
        }}
      >
        <MemoryRouter>
          <Routes>
            <Route element={<Outlet context={context} />}>
              <Route path="*" element={<ProgressStepBar />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    await clickByText('View logs')
    await waitForNocks([provisionNock, failingList])
    await waitFor(() =>
      expect(window.open).toHaveBeenCalledWith(
        `${mockOpenShiftConsoleConfigMap.data!.consoleURL}/k8s/ns/test-cluster/pods`
      )
    )
  })
})
