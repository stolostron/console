/* Copyright Contributors to the Open Cluster Management project */
import { Table, Thead, Tr, Th, Tbody, Td } from '@patternfly/react-table'
import { AngleRightIcon, CloudServerIcon } from '@patternfly/react-icons'
import { getControlByID } from '../../../../../../lib/temptifly-utils'

const toNumber = (value, fallback = 0) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

const formatGiB = (count, t) => t('{{count}} GiB', { count })

const formatVmSize = ({ cores, memory, disk }, t) =>
  [
    t('{{count}} CPU cores', { count: cores }),
    formatGiB(memory, t),
    t('{{count}} GiB system disk', { count: disk }),
  ].join(' · ')

const getControlNumber = (controlData, id, fallback) =>
  toNumber(getControlByID(controlData, id)?.active ?? getControlByID(controlData, id)?.initial, fallback)

const getWorkerGroupRows = (workerGroups) => {
  return (workerGroups || []).map((groupControls, index) => {
    const byId = Object.fromEntries((groupControls || []).map((control) => [control.id, control]))
    const name = byId.workerGroupName?.active || `worker-${index + 1}`
    const replicas = toNumber(byId.workerReplicas?.active ?? byId.workerReplicas?.initial)
    const cores = toNumber(byId.workerCores?.active ?? byId.workerCores?.initial)
    const memory = toNumber(byId.workerMemory?.active ?? byId.workerMemory?.initial)
    const disk = toNumber(byId.workerDiskSize?.active ?? byId.workerDiskSize?.initial)
    const storageClass = byId.workerStorageClass?.active || ''
    return { name, replicas, cores, memory, disk, storageClass }
  })
}

/** Aggregate VM resource request from Standalone wizard controls (mutated in place). */
export const computeStandaloneResourceSummary = (controlData = []) => {
  const cpReplicas = toNumber(getControlByID(controlData, 'controlPlaneReplicas')?.active, 3)
  const cpCores = getControlNumber(controlData, 'cpCores', 8)
  const cpMemory = getControlNumber(controlData, 'cpMemory', 16)
  const cpDisk = getControlNumber(controlData, 'cpDiskSize', 100)
  const workerGroups = getWorkerGroupRows(getControlByID(controlData, 'workerGroups')?.active || [])
  const workers = workerGroups.reduce(
    (totals, group) => {
      totals.vms += group.replicas
      totals.cores += group.replicas * group.cores
      totals.memory += group.replicas * group.memory
      totals.disk += group.replicas * group.disk
      return totals
    },
    { vms: 0, cores: 0, memory: 0, disk: 0 }
  )

  return {
    cpReplicas,
    cpCores,
    cpMemory,
    cpDisk,
    workerGroups,
    workerVms: workers.vms,
    totalVms: cpReplicas + workers.vms,
    totalCores: cpReplicas * cpCores + workers.cores,
    totalMemory: cpReplicas * cpMemory + workers.memory,
    totalDisk: cpReplicas * cpDisk + workers.disk,
  }
}

export const formatControlPlaneSizeSummary = (controlData, t) => {
  const summary = computeStandaloneResourceSummary(controlData || [])
  return formatVmSize({ cores: summary.cpCores, memory: summary.cpMemory, disk: summary.cpDisk }, t)
}

export const formatWorkerGroupSizeSummary = (groupControls, t) => {
  const byId = Object.fromEntries((groupControls || []).map((control) => [control.id, control]))
  const cores = toNumber(byId.workerCores?.active ?? byId.workerCores?.initial, 4)
  const memory = toNumber(byId.workerMemory?.active ?? byId.workerMemory?.initial, 8)
  const disk = toNumber(byId.workerDiskSize?.active ?? byId.workerDiskSize?.initial, 100)
  return formatVmSize({ cores, memory, disk }, t)
}

const resolveStorageClass = (control) => {
  if (!control) {
    return { name: '', recommended: false }
  }
  const available = control.available || []
  const availableMap = control.availableMap || {}
  const recommendedName = available.find((candidate) => availableMap[candidate]?.recommended)
  const name = control.active || recommendedName || available[0] || ''
  if (!name) {
    return { name: '', recommended: false }
  }
  // Recommended comes from StorageClass annotations (virt default, then cluster default).
  const recommended = !!availableMap[name]?.recommended || (!Object.keys(availableMap).length && available[0] === name)
  return { name, recommended }
}

const formatStorageClassSuffix = (storageClass, recommended, t) => {
  if (!storageClass) {
    return null
  }
  return (
    <>
      {' · '}
      {storageClass}
      {recommended ? ` (${t('Recommended')})` : ''}
    </>
  )
}

export const getStandaloneResourceBreakdownRows = (controlData, t) => {
  const summary = computeStandaloneResourceSummary(controlData || [])
  return [
    {
      role: t('Control plane'),
      vms: summary.cpReplicas,
      cores: summary.cpCores,
      memory: summary.cpMemory,
      disk: summary.cpDisk,
    },
    ...summary.workerGroups.map((group) => ({
      role: t('Worker — {{name}}', { name: group.name }),
      vms: group.replicas,
      cores: group.cores,
      memory: group.memory,
      disk: group.disk,
    })),
  ]
}

/** Format `3×8 + 2×4` or `3×8 + 0 workers` for tile detail lines. */
export const formatWorkerScaledDetail = (cpCount, cpSize, workerGroups, sizeKey) => {
  const workerParts = (workerGroups || [])
    .filter((group) => group.replicas > 0)
    .map((group) => `${group.replicas}×${group[sizeKey]}`)
  const workerSuffix = workerParts.length ? workerParts.join(' + ') : '0 workers'
  return `${cpCount}×${cpSize} + ${workerSuffix}`
}

export const StandaloneResourceSummary = ({ controlData, t }) => {
  const summary = computeStandaloneResourceSummary(controlData)
  const breakdownRows = getStandaloneResourceBreakdownRows(controlData, t)
  const tiles = [
    {
      label: t('VMs'),
      value: summary.totalVms,
      detail: t('{{cp}} control plane + {{workers}} worker VMs', {
        cp: summary.cpReplicas,
        workers: summary.workerVms,
      }),
    },
    {
      label: t('CPU cores'),
      value: summary.totalCores,
      detail: formatWorkerScaledDetail(summary.cpReplicas, summary.cpCores, summary.workerGroups, 'cores'),
    },
    {
      label: t('Memory'),
      value: formatGiB(summary.totalMemory, t),
      detail: formatWorkerScaledDetail(summary.cpReplicas, summary.cpMemory, summary.workerGroups, 'memory'),
    },
    {
      label: t('System disk storage'),
      value: formatGiB(summary.totalDisk, t),
      detail: formatWorkerScaledDetail(summary.cpReplicas, summary.cpDisk, summary.workerGroups, 'disk'),
    },
  ]

  return (
    <section className="resource-summary" aria-labelledby="resource-summary-title">
      <h3 id="resource-summary-title">
        <CloudServerIcon aria-hidden="true" />
        {t('Resources for this cluster')}
      </h3>
      <p className="hint">{t('Requested VM resources on the infrastructure cluster.')}</p>
      <ul className="resource-tiles" aria-label={t('Requested cluster resources')}>
        {tiles.map((tile) => (
          <li key={tile.label} className="resource-tile">
            <div className="resource-tile__label">{tile.label}</div>
            <div className="resource-tile__value">{tile.value}</div>
            <div className="resource-tile__detail">{tile.detail}</div>
          </li>
        ))}
      </ul>
      <details className="resource-breakdown-disclosure">
        <summary>
          <AngleRightIcon aria-hidden="true" />
          {t('View resource breakdown')}
        </summary>
        <div className="resource-breakdown">
          <Table aria-label={t('Resource breakdown')} variant="compact">
            <Thead>
              <Tr>
                <Th>{t('Role')}</Th>
                <Th>{t('VMs')}</Th>
                <Th>{t('CPU cores')}</Th>
                <Th>{t('Memory')}</Th>
                <Th>{t('System disk')}</Th>
              </Tr>
            </Thead>
            <Tbody>
              {breakdownRows.map((row) => (
                <Tr key={row.role}>
                  <Td>{row.role}</Td>
                  <Td>{row.vms}</Td>
                  <Td>{row.cores}</Td>
                  <Td>{formatGiB(row.memory, t)}</Td>
                  <Td>{formatGiB(row.disk, t)}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </div>
      </details>
    </section>
  )
}

/** Control plane size line + storage/minimum guidance. */
export const ControlPlaneSizeSummaryView = ({ controlData, t }) => {
  const { name: storageClass, recommended } = resolveStorageClass(getControlByID(controlData, 'cpStorageClass'))
  return (
    <div className="creation-view-size-summary-block">
      <p className="creation-view-size-summary">
        {t('Control plane VM size:')} <strong>{formatControlPlaneSizeSummary(controlData, t)}</strong>
        {formatStorageClassSuffix(storageClass, recommended, t)}
      </p>
      <p className="creation-view-hint creation-view-hint--storage">
        <strong>{t('Control plane storage:')}</strong>{' '}
        {t(
          'Choose reliable storage for cluster management data. Technical requirement: it must meet etcd performance and access needs.'
        )}
      </p>
      <p className="creation-view-hint">
        {t('Each control plane VM needs at least 4 CPU cores, 16 GiB memory, and a 100 GiB system disk.')}
      </p>
    </div>
  )
}

export const WorkerGroupSizeSummaryView = ({ control, t }) => {
  const byId = Object.fromEntries((control?.groupControlData || []).map((field) => [field.id, field]))
  const { name: storageClass, recommended } = resolveStorageClass(byId.workerStorageClass)
  return (
    <p className="creation-view-size-summary">
      {t('Worker VM size:')} <strong>{formatWorkerGroupSizeSummary(control?.groupControlData || [], t)}</strong>
      {formatStorageClassSuffix(storageClass, recommended, t)}
    </p>
  )
}

export const EmptyWorkerGroupsMessage = ({ t }) => (
  <p className="creation-view-pool-empty">
    <strong>{t('No worker groups configured.')}</strong>
    <br />
    {t(
      'Application workloads will run on the schedulable control plane nodes. Add a worker group when workloads need dedicated worker capacity.'
    )}
  </p>
)

export const standaloneResourceSummaryEntries = (controlData, t) => {
  const summary = computeStandaloneResourceSummary(controlData)
  return [
    {
      term: t('VMs'),
      desc: `${summary.totalVms} (${summary.cpReplicas} CP + ${summary.workerVms} workers)`,
    },
    { term: t('CPU cores'), desc: String(summary.totalCores) },
    { term: t('Memory'), desc: formatGiB(summary.totalMemory, t) },
    { term: t('System disk storage'), desc: formatGiB(summary.totalDisk, t) },
  ]
}
