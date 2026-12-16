/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import { cloneElement } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import i18next from 'i18next'
import { getControlDataKubeVirtStandalone } from './ControlDataKubeVirtStandalone'
import { reverseKubeVirtMachineStorageClass, setAvailableStorageClasses } from './ControlDataHelpers'
import { getControlByID } from '../../../../../../lib/temptifly-utils'
import { getMaxEnabledStepIndex } from '../../../../../../components/TemplateEditor/utils/controlPredicates'
import { cloneControlData, initializeControls } from '../../../../../../components/TemplateEditor/utils/source-utils'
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

/** Group flat control data the way ControlPanel builds wizard steps, then attach controls. */
const groupWizardSteps = (controlData) => {
  const steps = []
  let sections = []
  let content = []
  controlData.forEach((control) => {
    if (control.type === 'step' || control.type === 'review') {
      sections = []
      content = []
      steps.push({ title: control, sections })
      return
    }
    if (control.type === 'section') {
      content = []
      sections.push({ title: control, content })
      return
    }
    if (!sections.length) {
      content = []
      sections.push({ title: { type: 'section' }, content })
    }
    content.push(control)
  })
  steps.forEach((step) => {
    step.controls = step.sections.flatMap((section) => section.content || [])
  })
  return steps
}

describe('getControlDataKubeVirtStandalone review wiring', () => {
  beforeEach(() => {
    useOperatorCatalog.mockReturnValue({ buildSearchUrl: jest.fn(() => '#') })
  })

  const getControlData = () => getControlDataKubeVirtStandalone(t, jest.fn(), null, {}, true)

  it('shows the credential pull secret on cluster details without copying it into review', async () => {
    const user = userEvent.setup()
    const controlData = getControlData()
    const pullSecret = getControlByID(controlData, 'pullSecret')
    const pullSecretName = getControlByID(controlData, 'pullSecretName')
    const baseDomain = getControlByID(controlData, 'baseDomain')
    const pullSecretExceptions = () => {
      const exceptions = []
      pullSecret.validation(exceptions, controlData)
      return exceptions
    }
    expect(controlData.indexOf(pullSecret)).toBeGreaterThan(controlData.indexOf(baseDomain))
    expect(pullSecretName.type).toBe('hidden')
    expect(pullSecretName.active).toBe('pull-secret')
    expect(pullSecret.mustValidate).toBe(true)
    expect(pullSecret.isComplete).toBe(false)
    expect(pullSecret.literalTemplateValue).toBe(true)
    expect(pullSecret.skipYAMLEscape).toBe(true)
    expect(getControlByID(controlData, 'pullSecretIsNew').active).toBe(false)
    expect(typeof pullSecret.validation).toBe('function')
    expect(pullSecretExceptions()[0].text).toMatch(/infrastructure credential/)
    expect(pullSecret.summary(pullSecret, t)).toEqual([{ term: 'Pull secret', desc: 'Not selected' }])

    const view = render(
      cloneElement(pullSecret.component, {
        control: pullSecret,
        controlData,
        handleChange: jest.fn(),
        i18n: t,
      })
    )
    expect(await axe(view.container)).toHaveNoViolations()
    expect(screen.getByText('Not selected')).toBeInTheDocument()
    expect(screen.getByText('Select an infrastructure credential first')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByText(/auths/)).not.toBeInTheDocument()

    const connection = getControlByID(controlData, 'connection')
    connection.availableMap = { cred: { replacements: { pullSecret: '{\n  "auths": {}\n}' } } }
    connection.active = 'cred'
    connection.onSelect(connection, controlData)
    expect(pullSecret.active).toBe('{"auths":{}}')
    expect(getControlByID(controlData, 'pullSecretIsNew').active).toBe(false)
    expect(pullSecretName.active).toBe('pull-secret')
    expect(pullSecret.isComplete).toBe(true)
    expect(pullSecretExceptions()).toEqual([])
    for (const invalidJson of ['[]', 'null', '1', 'not-json']) {
      pullSecret.active = invalidJson
      expect(pullSecretExceptions()[0].text).toMatch(/JSON/)
    }
    pullSecret.active = '{"auths":{}}'
    expect(pullSecretExceptions()).toEqual([])
    view.rerender(
      cloneElement(pullSecret.component, {
        control: pullSecret,
        controlData,
        handleChange: jest.fn(),
        i18n: t,
      })
    )
    expect(screen.getByText('pull-secret')).toBeInTheDocument()
    expect(screen.getByText('From cred')).toBeInTheDocument()
    expect(pullSecret.summary(pullSecret, t)).toEqual([{ term: 'Pull secret', desc: 'pull-secret' }])

    await user.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByRole('button', { name: 'Done' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('radio', { name: 'Use existing secret' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Add new secret' })).toBeInTheDocument()
    const existingSecretToggle = screen.getByRole('button', { name: 'Existing pull secret' })
    expect(existingSecretToggle).toHaveTextContent('pull-secret')
    expect(existingSecretToggle).toHaveTextContent('From cred')
    expect(within(document.getElementById('pull-change-panel')).getByRole('separator')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Search pull secrets')).not.toBeInTheDocument()
    expect(screen.queryByText(/auths/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Add new secret' }))
    expect(screen.getByText('New pull secret')).toBeInTheDocument()
    expect(screen.getByText('New secret')).toBeInTheDocument()
    expect(screen.getByText('Enter a name for the new pull secret.')).toBeInTheDocument()
    expect(pullSecretExceptions()[0].text).toMatch(/name for the new pull secret/)
    expect(pullSecret.isComplete).toBe(false)

    await user.type(screen.getByPlaceholderText('Enter a secret name'), 'Bad_Name')
    expect(screen.getByText('Use lowercase letters, numbers, or hyphens for the secret name.')).toBeInTheDocument()
    expect(pullSecretExceptions()[0].text).toMatch(/lowercase/)

    await user.clear(screen.getByPlaceholderText('Enter a secret name'))
    await user.type(screen.getByPlaceholderText('Enter a secret name'), 'cluster-pull')
    const jsonInput = screen.getByPlaceholderText('Paste pull secret JSON')
    await user.click(jsonInput)
    await user.paste('not-json')
    expect(screen.getByText('Enter valid pull secret JSON.')).toBeInTheDocument()
    expect(pullSecretExceptions()[0].text).toMatch(/JSON/)

    await user.clear(jsonInput)
    const prettyPullSecret =
      '{\n  "auths": {\n    "registry.example.com": {\n      "email": "o\'brien@example.com"\n    }\n  }\n}'
    await user.paste(prettyPullSecret)
    expect(pullSecretExceptions()).toEqual([])
    expect(pullSecret.isComplete).toBe(true)
    expect(pullSecret.active).toBe(
      JSON.stringify({ auths: { 'registry.example.com': { email: "o'brien@example.com" } } })
    )
    expect(jsonInput).toHaveValue(prettyPullSecret)

    await user.clear(jsonInput)
    const barePullSecret = '{"quay.io":{"auth":"dG9rZW4="}}'
    await user.paste(barePullSecret)
    expect(pullSecretExceptions()).toEqual([])
    expect(pullSecret.active).toBe(JSON.stringify({ auths: { 'quay.io': { auth: 'dG9rZW4=' } } }))
    expect(jsonInput).toHaveValue(barePullSecret)
    expect(pullSecretName.active).toBe('cluster-pull')
    expect(getControlByID(controlData, 'pullSecretIsNew').active).toBe(true)
    expect(pullSecret.summary(pullSecret, t)).toEqual([{ term: 'Pull secret', desc: 'cluster-pull' }])
    expect(pullSecret.summary(pullSecret, t)[0].desc).not.toContain('auths')

    connection.availableMap.other = { replacements: { pullSecret: '{"auths":{"registry":{}}}' } }
    connection.active = 'other'
    connection.onSelect(connection, controlData)
    expect(pullSecret.pullSecretSource).toBe('existing')
    expect(pullSecret.active).toBe('{"auths":{"registry":{}}}')
    expect(pullSecretName.active).toBe('pull-secret')
    expect(pullSecret.isComplete).toBe(true)
    expect(getControlByID(controlData, 'pullSecretIsNew').active).toBe(false)
    view.rerender(
      cloneElement(pullSecret.component, {
        control: pullSecret,
        controlData,
        handleChange: jest.fn(),
        i18n: t,
      })
    )
    expect(screen.getByText('From other')).toBeInTheDocument()
    expect(screen.queryByText('cluster-pull')).not.toBeInTheDocument()
    expect(screen.queryByText(/auths/)).not.toBeInTheDocument()
  })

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

  it('keeps later steps disabled until cluster details and the pull secret are complete', () => {
    const controlData = getControlData()
    const steps = groupWizardSteps(controlData)
    const strict = { validateRequiredFields: true }
    expect(getMaxEnabledStepIndex(steps, strict)).toBe(0)

    const details = steps[0].controls
    details.forEach((control) => {
      if (control.validation?.required && (control.active === undefined || control.active === '')) {
        control.active = control.id === 'baseDomain' ? 'apps.example.com' : 'demo'
      }
    })
    const pullSecret = details.find((control) => control.id === 'pullSecret')
    expect(getMaxEnabledStepIndex(steps, strict)).toBe(0)

    pullSecret.isComplete = true
    expect(getMaxEnabledStepIndex(steps, strict)).toBeGreaterThan(0)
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

  it('rejects infra-cluster-credentials only when external infrastructure credentials are emitted', async () => {
    const user = userEvent.setup()
    const controlData = getControlData()
    const pullSecret = getControlByID(controlData, 'pullSecret')
    const connection = getControlByID(controlData, 'connection')
    const replacements = {
      pullSecret: '{"auths":{}}',
      kubeconfig: 'apiVersion: v1',
      externalInfraNamespace: 'vms',
    }
    connection.availableMap = { cred: { replacements } }
    connection.active = 'cred'
    connection.onSelect(connection, controlData)

    pullSecret.pullSecretSource = 'new'
    pullSecret.newPullSecretJson = '{"auths":{}}'
    const validate = (name) => {
      pullSecret.pullSecretNameDraft = name
      const exceptions = []
      pullSecret.validation(exceptions, controlData)
      return exceptions
    }

    expect(validate('pull-secret')).toEqual([])
    expect(validate('infra-cluster-credentials')[0].text).toMatch(/reserved/)

    delete replacements.externalInfraNamespace
    expect(validate('infra-cluster-credentials')).toEqual([])

    replacements.externalInfraNamespace = 'vms'
    pullSecret.pullSecretNameDraft = 'infra-cluster-credentials'
    render(
      cloneElement(pullSecret.component, {
        control: pullSecret,
        controlData,
        handleChange: jest.fn(),
        i18n: t,
      })
    )
    await user.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByText(/Secret name "infra-cluster-credentials" is reserved/)).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Enter a secret name')).toBeInvalid()
  })

  it('rejects infra-cluster-credentials on initialized controls for an external credential', () => {
    const factory = getControlData()
    const liveControls = initializeControls(
      cloneControlData(factory),
      { forceUpdate() {}, currentData: () => [] },
      () => {},
      t
    )
    const connection = getControlByID(liveControls, 'connection')
    connection.availableMap = {
      cred: {
        replacements: {
          pullSecret: '{"auths":{}}',
          kubeconfig: 'apiVersion: v1',
          externalInfraNamespace: 'vms',
        },
      },
    }
    connection.active = 'cred'
    const pullSecret = getControlByID(liveControls, 'pullSecret')
    pullSecret.sourceCredential = 'cred'
    pullSecret.pullSecretSource = 'new'
    pullSecret.newPullSecretJson = '{"auths":{}}'

    expect(getControlByID(factory, 'connection').active).toBeFalsy()

    const validate = (name) => {
      pullSecret.pullSecretNameDraft = name
      const exceptions = []
      pullSecret.validation(exceptions, liveControls)
      return exceptions
    }

    expect(validate('infra-cluster-credentials')[0].text).toMatch(/reserved/)
    expect(validate('pull-secret')).toEqual([])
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

  it('explains the current standalone feature limits', () => {
    const alert = getControlByID(getControlData(), 'capoa-preview-alert')
    render(alert.component)
    expect(screen.getByText('Technology preview')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Standalone OpenShift on OpenShift Virtualization uses Cluster API (CAPOA and CAPK) with pod networking. Cloud controller manager and load balancer services are not enabled in this wizard. KubeVirt CSI stays disabled until volume expansion support is verified.'
      )
    ).toBeInTheDocument()
  })

  it('updates control plane topology replicas and mastersSchedulable', () => {
    const controlData = getControlData()
    const topology = getControlByID(controlData, 'controlPlaneTopology')
    const replicas = getControlByID(controlData, 'controlPlaneReplicas')
    const mastersSchedulable = getControlByID(controlData, 'mastersSchedulable')

    const workerGroups = getControlByID(controlData, 'workerGroups')
    const preset = [{ id: 'workerGroupName', active: 'compute' }]
    workerGroups.active = [preset]

    topology.active = 'sno'
    topology.onSelect(topology, controlData)
    expect(replicas.active).toBe('1')
    expect(mastersSchedulable.active).toBe(true)
    expect(workerGroups.active).toEqual([])
    expect(workerGroups.hidden(workerGroups, controlData)).toBe(true)

    // A second single-node selection must not replace the stashed groups with the empty list.
    topology.onSelect(topology, controlData)

    topology.active = 'ha'
    topology.onSelect(topology, controlData)
    expect(replicas.active).toBe('3')
    expect(workerGroups.active).toEqual([preset])
    expect(workerGroups.stashedActive).toBeUndefined()
    expect(workerGroups.hidden(workerGroups, controlData)).toBe(false)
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
    expect(
      emptyMessage.hidden({}, [
        { id: 'controlPlaneTopology', active: 'sno' },
        { id: 'workerGroups', active: [] },
      ])
    ).toBe(true)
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
