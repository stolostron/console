/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import { render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { getControlDataKubeVirtStandalone } from './ControlDataKubeVirtStandalone'
import { reverseKubeVirtMachineStorageClass, setAvailableStorageClasses } from './ControlDataHelpers'
import { getControlByID } from '../../../../../../lib/temptifly-utils'
import { useOperatorCatalog } from '../../../../../../lib/operator-catalog-utils'

jest.mock('../../../../../../lib/operator-catalog-utils')

jest.mock('./ControlDataHelpers', () => {
  const actual = jest.requireActual('./ControlDataHelpers')
  return {
    ...actual,
    LOAD_OCP_IMAGES: jest.fn(() => ({ query: jest.fn().mockResolvedValue([]) })),
    LOAD_ETCD_CLASSES: jest.fn(() => ({ query: jest.fn().mockResolvedValue([]) })),
  }
})

const t = i18next.t.bind(i18next)

describe('getControlDataKubeVirtStandalone review wiring', () => {
  beforeEach(() => {
    useOperatorCatalog.mockReturnValue({ buildSearchUrl: jest.fn(() => '#') })
  })

  const getControlData = () => getControlDataKubeVirtStandalone(t, jest.fn(), null, {}, true)

  it('opts into strict wizard gating, key/value labels, and ranked storage classes', () => {
    const controlData = getControlData()
    for (const id of ['kubevirtStandaloneDetailStep', 'workerGroupsStep', 'networkingStep', 'review']) {
      expect(getControlByID(controlData, id).validateRequiredFields).toBe(true)
    }
    expect(getControlByID(controlData, 'additionalLabels').variant).toBe('keyValue')
    expect(getControlByID(controlData, 'cpStorageClass').rankStorageClasses).toBe(true)
    expect(getControlByID(controlData, 'cpStorageClass').reverse).toBe(reverseKubeVirtMachineStorageClass)
    const workerStorageClass = getControlByID(controlData, 'workerGroups').controlData.find(
      (control) => control.id === 'workerStorageClass'
    )
    expect(workerStorageClass.rankStorageClasses).toBe(true)
    expect(workerStorageClass.reverse).toBe(reverseKubeVirtMachineStorageClass)
  })

  it('ranks and preselects storage classes when rankStorageClasses is set', () => {
    const control = {
      controlId: 'cpStorageClass',
      availableMap: {},
      available: [],
      rankStorageClasses: true,
    }
    const result = {
      loading: false,
      data: [
        {
          metadata: {
            name: 'ocs-storagecluster-cephfs',
            annotations: {
              'storageclass.kubernetes.io/is-default-class': 'true',
            },
          },
        },
        {
          metadata: {
            name: 'ocs-storagecluster-ceph-rbd-virtualization',
            annotations: {
              'storageclass.kubernetes.io/is-default-class': 'false',
              'storageclass.kubevirt.io/is-default-virt-class': 'true',
            },
          },
        },
        {
          metadata: {
            name: 'lvms-vg1',
          },
        },
      ],
    }
    setAvailableStorageClasses(control, result)
    expect(control.active).toBe('ocs-storagecluster-ceph-rbd-virtualization')
    expect(control.available[0]).toBe('ocs-storagecluster-ceph-rbd-virtualization')
    expect(control.availableMap['ocs-storagecluster-ceph-rbd-virtualization'].recommended).toBe(true)
    expect(control.availableMap['ocs-storagecluster-cephfs'].recommended).toBe(false)
  })

  it('wires review header, info comment, and omitFromReview on raw size fields', () => {
    const controlData = getControlData()
    const review = getControlByID(controlData, 'review')

    expect(review.commentVariant).toBe('info')
    expect(review.reviewLayout).toBe('standalone')
    expect(typeof review.header).toBe('function')

    render(review.header(controlData, t))
    expect(screen.getByText('Resources for this cluster')).toBeInTheDocument()

    for (const id of ['cpCores', 'cpMemory', 'cpDiskSize', 'cpStorageClass']) {
      expect(getControlByID(controlData, id).omitFromReview).toBe(true)
    }

    const workerGroups = getControlByID(controlData, 'workerGroups')
    for (const id of ['workerCores', 'workerMemory', 'workerDiskSize', 'workerStorageClass']) {
      expect(workerGroups.controlData.find((control) => control.id === id).omitFromReview).toBe(true)
    }

    // Size fields remain in wizard control data for the customize sections.
    expect(getControlByID(controlData, 'cpCores').type).toBe('number')
    expect(workerGroups.controlData.find((control) => control.id === 'workerCores').type).toBe('number')
  })

  it('provides condensed summary rows for control plane and worker size customs', () => {
    const controlData = getControlData()
    getControlByID(controlData, 'cpCores').active = '8'
    getControlByID(controlData, 'cpMemory').active = '16'
    getControlByID(controlData, 'cpDiskSize').active = '100'
    getControlByID(controlData, 'cpStorageClass').active = 'ocs-storagecluster-ceph-rbd'

    const cpSummary = getControlByID(controlData, 'controlPlaneSizeSummary').summary({}, t)
    expect(cpSummary).toEqual([
      {
        term: 'Control plane VM size',
        desc: expect.stringContaining('ocs-storagecluster-ceph-rbd'),
      },
    ])

    const workerSizeSummary = getControlByID(controlData, 'workerGroups').controlData.find(
      (control) => control.id === 'workerGroupSizeSummary'
    )
    const workerRows = workerSizeSummary.summary(
      {
        groupControlData: [
          { id: 'workerCores', active: '4' },
          { id: 'workerMemory', active: '8' },
          { id: 'workerDiskSize', active: '100' },
          { id: 'workerStorageClass', active: 'shared' },
        ],
      },
      t
    )
    expect(workerRows[0].term).toBe('Worker VM size')
    expect(workerRows[0].desc).toContain('shared')

    const emptySummary = getControlByID(controlData, 'empty-worker-groups-message').summary({}, t)
    expect(emptySummary).toEqual([
      {
        term: 'Worker groups',
        desc: 'None — applications run on available control plane nodes',
      },
    ])
  })

  it('keeps card labels for topology and networking mode', () => {
    const controlData = getControlData()
    expect(getControlByID(controlData, 'controlPlaneTopology').name).toBe('Control plane configuration')
    expect(getControlByID(controlData, 'networkingMode').name).toBe('Networking mode')
  })

  it('rejects reserved worker group name controlplane', () => {
    const controlData = getControlData()
    const workerGroups = getControlByID(controlData, 'workerGroups')
    const nameControl = workerGroups.controlData.find((control) => control.id === 'workerGroupName')
    expect(nameControl.validation.contextTester('controlplane', controlData)).toMatch(/reserved/)
    expect(nameControl.validation.contextTester('compute', controlData)).toBeUndefined()
  })

  it('clears distributionVersion when the selected image has no parseable version', () => {
    const controlData = getControlData()
    const releaseImage = getControlByID(controlData, 'releaseImage')
    const distributionVersion = getControlByID(controlData, 'distributionVersion')
    const ocpMajorMinor = getControlByID(controlData, 'ocpMajorMinor')

    distributionVersion.active = '4.19.0'
    ocpMajorMinor.active = '4.19'
    releaseImage.availableMap = { 'img-no-version': { replacements: {} } }
    releaseImage.active = 'img-no-version'
    releaseImage.onSelect(releaseImage, controlData)

    expect(distributionVersion.active).toBe('')
    expect(ocpMajorMinor.active).toBe('')
    expect(distributionVersion.validation.required).toBe(true)
  })

  it('enforces control-plane VM size minimums', () => {
    const controlData = getControlData()
    expect(getControlByID(controlData, 'cpCores').validation.tester.test('4')).toBe(true)
    expect(getControlByID(controlData, 'cpCores').validation.tester.test('3')).toBe(false)
    expect(getControlByID(controlData, 'cpMemory').validation.tester.test('16')).toBe(true)
    expect(getControlByID(controlData, 'cpMemory').validation.tester.test('15')).toBe(false)
    expect(getControlByID(controlData, 'cpDiskSize').validation.tester.test('100')).toBe(true)
    expect(getControlByID(controlData, 'cpDiskSize').validation.tester.test('99')).toBe(false)
  })

  it('updates golden PVC only when it still matches the previous default', () => {
    const controlData = getControlData()
    const releaseImage = getControlByID(controlData, 'releaseImage')
    const ocpMajorMinor = getControlByID(controlData, 'ocpMajorMinor')
    const goldenImagePvc = getControlByID(controlData, 'goldenImagePvc')

    ocpMajorMinor.active = '4.18'
    goldenImagePvc.active = 'rhcos-golden-4.18'
    releaseImage.availableMap = {
      'img-419': { replacements: { releaseImageVersion: '4.19.0' } },
    }
    releaseImage.active = 'img-419'
    releaseImage.onSelect(releaseImage, controlData)
    expect(goldenImagePvc.active).toBe('rhcos-golden-4.19')
    expect(ocpMajorMinor.active).toBe('4.19')

    goldenImagePvc.active = 'my-custom-golden'
    releaseImage.availableMap['img-420'] = { replacements: { releaseImageVersion: '4.20.1' } }
    releaseImage.active = 'img-420'
    releaseImage.onSelect(releaseImage, controlData)
    expect(goldenImagePvc.active).toBe('my-custom-golden')
    expect(ocpMajorMinor.active).toBe('4.20')
  })

  it('clears auto-generated golden PVC when the release image version is cleared', () => {
    const controlData = getControlData()
    const releaseImage = getControlByID(controlData, 'releaseImage')
    const distributionVersion = getControlByID(controlData, 'distributionVersion')
    const ocpMajorMinor = getControlByID(controlData, 'ocpMajorMinor')
    const goldenImagePvc = getControlByID(controlData, 'goldenImagePvc')

    ocpMajorMinor.active = '4.19'
    goldenImagePvc.active = 'rhcos-golden-4.19'
    distributionVersion.active = '4.19.0'
    releaseImage.availableMap = { 'img-cleared': { replacements: {} } }
    releaseImage.active = 'img-cleared'
    releaseImage.onSelect(releaseImage, controlData)

    expect(distributionVersion.active).toBe('')
    expect(ocpMajorMinor.active).toBe('')
    expect(goldenImagePvc.active).toBe('')

    releaseImage.availableMap['img-420'] = { replacements: { releaseImageVersion: '4.20.0' } }
    releaseImage.active = 'img-420'
    releaseImage.onSelect(releaseImage, controlData)
    expect(goldenImagePvc.active).toBe('rhcos-golden-4.20')
  })

  it('replaces a stale generated PVC using lastGeneratedDefault after ocpMajorMinor was cleared', () => {
    const controlData = getControlData()
    const releaseImage = getControlByID(controlData, 'releaseImage')
    const ocpMajorMinor = getControlByID(controlData, 'ocpMajorMinor')
    const goldenImagePvc = getControlByID(controlData, 'goldenImagePvc')

    ocpMajorMinor.active = '4.19'
    goldenImagePvc.active = 'rhcos-golden-4.19'
    releaseImage.availableMap = {
      'img-419': { replacements: { releaseImageVersion: '4.19.0' } },
    }
    releaseImage.active = 'img-419'
    releaseImage.onSelect(releaseImage, controlData)
    expect(goldenImagePvc.lastGeneratedDefault).toBe('rhcos-golden-4.19')

    // Simulate ocpMajorMinor cleared without going through the image-clear path.
    ocpMajorMinor.active = ''
    goldenImagePvc.active = 'rhcos-golden-4.19'
    releaseImage.availableMap['img-420'] = { replacements: { releaseImageVersion: '4.20.0' } }
    releaseImage.active = 'img-420'
    releaseImage.onSelect(releaseImage, controlData)
    expect(goldenImagePvc.active).toBe('rhcos-golden-4.20')
  })

  it('does not overwrite a customized rhcos-golden-prefixed PVC name', () => {
    const controlData = getControlData()
    const releaseImage = getControlByID(controlData, 'releaseImage')
    const ocpMajorMinor = getControlByID(controlData, 'ocpMajorMinor')
    const goldenImagePvc = getControlByID(controlData, 'goldenImagePvc')

    ocpMajorMinor.active = '4.19'
    goldenImagePvc.active = 'rhcos-golden-custom-pool'
    releaseImage.availableMap = {
      'img-420': { replacements: { releaseImageVersion: '4.20.0' } },
    }
    releaseImage.active = 'img-420'
    releaseImage.onSelect(releaseImage, controlData)
    expect(goldenImagePvc.active).toBe('rhcos-golden-custom-pool')
  })

  it('uses live controlData for the control-plane review summary', () => {
    const factoryControlData = getControlData()
    const summaryControl = getControlByID(factoryControlData, 'controlPlaneSizeSummary')

    const liveControlData = [
      { id: 'cpCores', active: '12' },
      { id: 'cpMemory', active: '32' },
      { id: 'cpDiskSize', active: '200' },
      { id: 'cpStorageClass', active: 'live-storage' },
    ]
    const rows = summaryControl.summary({}, t, liveControlData)
    expect(rows[0].term).toBe('Control plane VM size')
    expect(rows[0].desc).toContain('live-storage')
    expect(rows[0].desc).toMatch(/12/)
  })

  it('updates control plane topology replicas and mastersSchedulable', () => {
    const controlData = getControlData()
    const topology = getControlByID(controlData, 'controlPlaneTopology')
    const replicas = getControlByID(controlData, 'controlPlaneReplicas')
    const mastersSchedulable = getControlByID(controlData, 'mastersSchedulable')

    topology.active = 'sno'
    topology.onSelect(topology, controlData)
    expect(replicas.active).toBe('1')
    expect(mastersSchedulable.active).toBe(true)

    topology.active = 'ha'
    topology.onSelect(topology, controlData)
    expect(replicas.active).toBe('3')
  })

  it('rejects invalid DNS and duplicate worker group names', () => {
    const controlData = getControlData()
    const workerGroups = getControlByID(controlData, 'workerGroups')
    const nameControl = workerGroups.controlData.find((control) => control.id === 'workerGroupName')
    expect(nameControl.validation.contextTester('BAD_NAME', controlData)).toBeTruthy()

    workerGroups.active = [
      [{ id: 'workerGroupName', active: 'compute' }],
      [{ id: 'workerGroupName', active: 'compute' }],
    ]
    expect(nameControl.validation.contextTester('compute', controlData)).toMatch(/unique/)
  })

  it('applies worker group presets and unique indexed names on add', () => {
    const controlData = getControlData()
    const workerGroups = getControlByID(controlData, 'workerGroups')
    const makeGroup = (name = '') => [
      { id: 'workerGroupName', active: name },
      { id: 'workerReplicas', active: '' },
      { id: 'workerMemory', active: '' },
    ]

    workerGroups.active = [makeGroup()]
    workerGroups.onChange(workerGroups)
    expect(workerGroups.active[0].find((f) => f.id === 'workerGroupName').active).toBe('compute')
    expect(workerGroups.active[0].find((f) => f.id === 'workerReplicas').active).toBe('2')
    expect(workerGroups.active[0].find((f) => f.id === 'workerMemory').active).toBe('8')

    workerGroups.active = [makeGroup('compute'), makeGroup()]
    workerGroups.onChange(workerGroups)
    expect(workerGroups.active[1].find((f) => f.id === 'workerGroupName').active).toBe('memory-optimized')
    expect(workerGroups.active[1].find((f) => f.id === 'workerReplicas').active).toBe('1')
    expect(workerGroups.active[1].find((f) => f.id === 'workerMemory').active).toBe('32')

    workerGroups.active = [makeGroup('compute'), makeGroup('memory-optimized'), makeGroup('worker-2'), makeGroup()]
    workerGroups.onChange(workerGroups)
    expect(workerGroups.active[3].find((f) => f.id === 'workerGroupName').active).toBe('worker-3')
    expect(workerGroups.active[3].find((f) => f.id === 'workerReplicas').active).toBe('1')
    expect(workerGroups.active[3].find((f) => f.id === 'workerMemory').active).toBe('32')
  })

  it('picks the next free worker-N when a preset name is already taken', () => {
    const controlData = getControlData()
    const workerGroups = getControlByID(controlData, 'workerGroups')
    const makeGroup = (name = '') => [
      { id: 'workerGroupName', active: name },
      { id: 'workerReplicas', active: '' },
      { id: 'workerMemory', active: '' },
    ]
    workerGroups.active = [makeGroup('memory-optimized'), makeGroup()]
    workerGroups.onChange(workerGroups)
    expect(workerGroups.active[1].find((f) => f.id === 'workerGroupName').active).toBe('worker-2')
  })

  it('syncs namespace from cluster name when namespace is empty or previously auto-filled', () => {
    const controlData = getControlData()
    const clusterName = getControlByID(controlData, 'clusterName')
    const namespace = getControlByID(controlData, 'namespace')

    namespace.active = ''
    clusterName.active = 'demo'
    clusterName.onSelect(clusterName, controlData)
    expect(namespace.active).toBe('demo')
    expect(namespace.lastClusterName).toBe('demo')

    namespace.setActive = jest.fn()
    clusterName.active = 'demo-2'
    clusterName.onSelect(clusterName, controlData)
    expect(namespace.setActive).toHaveBeenCalledWith('demo-2')

    delete namespace.setActive
    namespace.active = 'custom-ns'
    namespace.lastClusterName = 'demo-2'
    clusterName.active = 'demo-3'
    clusterName.onSelect(clusterName, controlData)
    expect(namespace.active).toBe('custom-ns')
  })

  it('hides the empty worker groups message when groups exist', () => {
    const controlData = getControlData()
    const emptyMessage = getControlByID(controlData, 'empty-worker-groups-message')
    expect(emptyMessage.hidden({}, [{ id: 'workerGroups', active: [] }])).toBe(false)
    expect(emptyMessage.hidden({}, [{ id: 'workerGroups', active: [[{ id: 'workerGroupName', active: 'a' }]] }])).toBe(
      true
    )
  })

  it('uses worker group name in the section subtitle when present', () => {
    const controlData = getControlData()
    const workerGroups = getControlByID(controlData, 'workerGroups')
    const section = workerGroups.controlData.find((control) => control.id === 'workerGroupSection')
    expect(section.subtitle({ content: [{ id: 'workerGroupName', active: 'compute' }] }, controlData, t)).toBe(
      'compute'
    )
    expect(typeof section.subtitle({ content: [] }, controlData, t)).toBe('string')
  })

  it('renders the operator alert with an install link when consoleURL is set', () => {
    useOperatorCatalog.mockReturnValue({ buildSearchUrl: jest.fn(() => '/operatorhub?keyword=ovn') })
    const controlData = getControlDataKubeVirtStandalone(
      t,
      jest.fn(),
      null,
      { consoleURL: 'https://console.example' },
      true
    )
    const alert = getControlByID(controlData, 'kubevirt-operator-alert')
    render(alert.component)
    const link = screen.getByRole('link', { name: /Install operator/i })
    expect(link).toHaveAttribute('href', 'https://console.example/operatorhub?keyword=ovn')
  })

  it('appends a warning control when provided', () => {
    const warning = { id: 'warning', type: 'custom' }
    const controlData = getControlDataKubeVirtStandalone(t, jest.fn(), warning, {}, true)
    expect(controlData.some((control) => control.id === 'warning')).toBe(true)
  })

  it('wires ControlPlaneSizeSummaryView onto the size summary control', () => {
    const controlData = getControlData()
    const sizeSummary = getControlByID(controlData, 'controlPlaneSizeSummary')
    expect(sizeSummary.component).toBeTruthy()
    getControlByID(controlData, 'cpCores').active = '8'
    getControlByID(controlData, 'cpMemory').active = '16'
    getControlByID(controlData, 'cpDiskSize').active = '100'
    getControlByID(controlData, 'cpStorageClass').active = 'ocs'
    getControlByID(controlData, 'cpStorageClass').available = ['ocs']
    getControlByID(controlData, 'cpStorageClass').availableMap = { ocs: { recommended: true } }
    render(sizeSummary.component)
    expect(screen.getByText(/Control plane VM size:/)).toBeInTheDocument()
  })

  it('fills distributionVersion and golden PVC from a parseable image selection', () => {
    const controlData = getControlData()
    const releaseImage = getControlByID(controlData, 'releaseImage')
    const distributionVersion = getControlByID(controlData, 'distributionVersion')
    const ocpMajorMinor = getControlByID(controlData, 'ocpMajorMinor')
    const goldenImagePvc = getControlByID(controlData, 'goldenImagePvc')
    goldenImagePvc.active = ''
    releaseImage.availableMap = {
      'img-419': { replacements: { releaseImageVersion: '4.19.7' } },
    }
    releaseImage.active = 'img-419'
    releaseImage.onSelect(releaseImage, controlData)
    expect(distributionVersion.active).toBe('4.19.7')
    expect(ocpMajorMinor.active).toBe('4.19')
    expect(goldenImagePvc.active).toBe('rhcos-golden-4.19')
  })
})
