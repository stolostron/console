/* Copyright Contributors to the Open Cluster Management project */
import { render, screen } from '@testing-library/react'
import {
  computeStandaloneResourceSummary,
  ControlPlaneSizeSummaryView,
  EmptyWorkerGroupsMessage,
  formatControlPlaneSizeSummary,
  formatWorkerGroupSizeSummary,
  formatWorkerScaledDetail,
  getStandaloneResourceBreakdownRows,
  standaloneResourceSummaryEntries,
  StandaloneResourceSummary,
  WorkerGroupSizeSummaryView,
} from './StandaloneResourceSummary'

const t = (key, params) => {
  if (!params) {
    return key
  }
  return Object.keys(params).reduce((result, param) => result.replace(`{{${param}}}`, String(params[param])), key)
}

const haControlData = [
  { id: 'controlPlaneReplicas', active: '3' },
  { id: 'cpCores', active: '8' },
  { id: 'cpMemory', active: '16' },
  { id: 'cpDiskSize', active: '100' },
  { id: 'workerGroups', active: [] },
]

const withWorkersControlData = [
  { id: 'controlPlaneReplicas', active: '3' },
  { id: 'cpCores', initial: '8' },
  { id: 'cpMemory', initial: '16' },
  { id: 'cpDiskSize', initial: '100' },
  {
    id: 'workerGroups',
    active: [
      [
        { id: 'workerGroupName', active: 'compute' },
        { id: 'workerReplicas', active: '2' },
        { id: 'workerCores', active: '4' },
        { id: 'workerMemory', active: '8' },
        { id: 'workerDiskSize', active: '100' },
      ],
    ],
  },
]

describe('computeStandaloneResourceSummary', () => {
  it('totals control plane resources for HA with no workers', () => {
    const summary = computeStandaloneResourceSummary(haControlData)
    expect(summary).toMatchObject({
      cpReplicas: 3,
      totalVms: 3,
      totalCores: 24,
      totalMemory: 48,
      totalDisk: 300,
      workerVms: 0,
    })
  })

  it('includes worker group replicas in totals', () => {
    const summary = computeStandaloneResourceSummary(withWorkersControlData)
    expect(summary).toMatchObject({
      totalVms: 5,
      totalCores: 32,
      totalMemory: 64,
      totalDisk: 500,
      workerVms: 2,
    })
  })
})

describe('formatWorkerScaledDetail', () => {
  it('uses 0 workers when no worker groups have replicas', () => {
    expect(formatWorkerScaledDetail(3, 8, [], 'cores')).toBe('3×8 + 0 workers')
  })

  it('joins worker replica×size parts', () => {
    expect(
      formatWorkerScaledDetail(
        3,
        8,
        [
          { replicas: 2, cores: 4 },
          { replicas: 1, cores: 6 },
        ],
        'cores'
      )
    ).toBe('3×8 + 2×4 + 1×6')
  })
})

describe('getStandaloneResourceBreakdownRows', () => {
  it('returns per-role rows for control plane and worker groups', () => {
    const rows = getStandaloneResourceBreakdownRows(withWorkersControlData, t)
    expect(rows).toEqual([
      { role: 'Control plane', vms: 3, cores: 8, memory: 16, disk: 100 },
      { role: 'Worker — compute', vms: 2, cores: 4, memory: 8, disk: 100 },
    ])
  })
})

describe('StandaloneResourceSummary', () => {
  it('renders the resources heading, tiles, and detail formulas', () => {
    render(<StandaloneResourceSummary controlData={haControlData} t={t} />)
    expect(screen.getByText('Resources for this cluster')).toBeInTheDocument()
    expect(screen.getByText('Requested VM resources on the infrastructure cluster.')).toBeInTheDocument()
    expect(screen.getByText('3 control plane + 0 worker VMs')).toBeInTheDocument()
    expect(screen.getByText('3×8 + 0 workers')).toBeInTheDocument()
    expect(screen.getAllByText('3×16 + 0 workers').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('3×100 + 0 workers')).toBeInTheDocument()
    expect(screen.getByText('View resource breakdown')).toBeInTheDocument()
    expect(formatControlPlaneSizeSummary(haControlData, t)).toContain('8 CPU cores')
  })

  it('shows worker scaled details when worker groups are present', () => {
    render(<StandaloneResourceSummary controlData={withWorkersControlData} t={t} />)
    expect(screen.getByText('3 control plane + 2 worker VMs')).toBeInTheDocument()
    expect(screen.getByText('3×8 + 2×4')).toBeInTheDocument()
    expect(screen.getByText('3×16 + 2×8')).toBeInTheDocument()
    expect(screen.getByText('3×100 + 2×100')).toBeInTheDocument()
  })
})

describe('formatWorkerGroupSizeSummary', () => {
  it('uses defaults when worker size fields are missing', () => {
    expect(formatWorkerGroupSizeSummary([], t)).toContain('4 CPU cores')
    expect(formatWorkerGroupSizeSummary(undefined, t)).toContain('8 GiB')
  })

  it('reads initial values when active is unset', () => {
    const summary = formatWorkerGroupSizeSummary(
      [
        { id: 'workerCores', initial: '6' },
        { id: 'workerMemory', initial: '12' },
        { id: 'workerDiskSize', initial: '120' },
      ],
      t
    )
    expect(summary).toContain('6 CPU cores')
    expect(summary).toContain('12 GiB')
    expect(summary).toContain('120 GiB system disk')
  })
})

describe('ControlPlaneSizeSummaryView', () => {
  it('renders size, recommended storage class, and minimum guidance', () => {
    const controlData = [
      ...haControlData,
      {
        id: 'cpStorageClass',
        active: 'ocs-rbd',
        available: ['ocs-rbd'],
        availableMap: { 'ocs-rbd': { recommended: true } },
      },
    ]
    render(<ControlPlaneSizeSummaryView controlData={controlData} t={t} />)
    expect(screen.getByText(/Control plane VM size:/)).toBeInTheDocument()
    expect(screen.getByText(/ocs-rbd/)).toBeInTheDocument()
    expect(screen.getByText(/Recommended/)).toBeInTheDocument()
    expect(screen.getByText(/at least 4 CPU cores/)).toBeInTheDocument()
  })

  it('falls back to the first available class when nothing is selected', () => {
    const controlData = [
      ...haControlData,
      {
        id: 'cpStorageClass',
        available: ['first-sc'],
        availableMap: {},
      },
    ]
    render(<ControlPlaneSizeSummaryView controlData={controlData} t={t} />)
    expect(screen.getByText(/first-sc/)).toBeInTheDocument()
  })

  it('omits the storage suffix when no storage class is available', () => {
    render(<ControlPlaneSizeSummaryView controlData={haControlData} t={t} />)
    expect(screen.queryByText(/Recommended/)).not.toBeInTheDocument()
  })
})

describe('WorkerGroupSizeSummaryView', () => {
  it('renders worker size with storage class suffix', () => {
    render(
      <WorkerGroupSizeSummaryView
        control={{
          groupControlData: [
            { id: 'workerCores', active: '4' },
            { id: 'workerMemory', active: '8' },
            { id: 'workerDiskSize', active: '100' },
            {
              id: 'workerStorageClass',
              active: 'shared',
              available: ['shared'],
              availableMap: { shared: { recommended: false } },
            },
          ],
        }}
        t={t}
      />
    )
    expect(screen.getByText(/Worker VM size:/)).toBeInTheDocument()
    expect(screen.getByText(/shared/)).toBeInTheDocument()
  })

  it('handles missing groupControlData', () => {
    render(<WorkerGroupSizeSummaryView control={{}} t={t} />)
    expect(screen.getByText(/Worker VM size:/)).toBeInTheDocument()
  })
})

describe('EmptyWorkerGroupsMessage', () => {
  it('explains that workloads run on control plane nodes', () => {
    render(<EmptyWorkerGroupsMessage t={t} />)
    expect(screen.getByText('No worker groups configured.')).toBeInTheDocument()
    expect(screen.getByText(/schedulable control plane nodes/)).toBeInTheDocument()
  })
})

describe('standaloneResourceSummaryEntries', () => {
  it('returns review entries for totals', () => {
    const entries = standaloneResourceSummaryEntries(withWorkersControlData, t)
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ term: 'VMs', desc: expect.stringContaining('5') }),
        expect.objectContaining({ term: 'CPU cores', desc: '32' }),
      ])
    )
  })

  it('defaults unnamed worker groups', () => {
    const rows = getStandaloneResourceBreakdownRows(
      [
        { id: 'controlPlaneReplicas', active: '1' },
        { id: 'cpCores', active: '4' },
        { id: 'cpMemory', active: '16' },
        { id: 'cpDiskSize', active: '100' },
        {
          id: 'workerGroups',
          active: [
            [
              { id: 'workerReplicas', active: '1' },
              { id: 'workerCores', active: '2' },
            ],
          ],
        },
      ],
      t
    )
    expect(rows[1].role).toBe('Worker — worker-1')
  })
})
