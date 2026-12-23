/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import { cloneElement } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { axe } from 'jest-axe'
import Handlebars from 'handlebars'
import i18next from 'i18next'
import jsyaml from 'js-yaml'
import { getControlDataKubeVirtStandalone, syncSnoBridgeAvailability } from './ControlDataKubeVirtStandalone'
import {
  isBridgeOrLocalnetNad,
  reverseKubeVirtMachineStorageClass,
  setAvailableNetworkAttachments,
  setAvailableStorageClasses,
  toK8sDnsLabel,
  yamlDoubleQuoted,
} from './ControlDataHelpers'
import { generateSourceFromTemplate } from '../../../../../../components/TemplateEditor/utils/refresh-source-from-templates'
import kubevirtStandaloneTemplate from '../templates/kubevirt-standalone-template.hbs'
import { getControlByID } from '../../../../../../lib/temptifly-utils'
import { getMaxEnabledStepIndex } from '../../../../../../components/TemplateEditor/utils/controlPredicates'
import {
  cloneControlData,
  initializeControls,
  reverseTemplate,
} from '../../../../../../components/TemplateEditor/utils/source-utils'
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

  it('keeps Cluster set under Advanced unless the hub requires joining a ManagedClusterSet', () => {
    const optional = getControlData()
    const optionalClusterSet = optional.findIndex((control) => control.id === 'clusterSet')
    const optionalAdvanced = optional.findIndex((control) => control.id === 'advancedDetailsSection')
    expect(optionalClusterSet).toBeGreaterThan(optionalAdvanced)
    expect(getControlByID(optional, 'clusterSet').validation.required).toBe(false)

    const required = getControlDataKubeVirtStandalone(t, jest.fn(), null, {}, true, true)
    const requiredClusterSet = required.findIndex((control) => control.id === 'clusterSet')
    const requiredAdvanced = required.findIndex((control) => control.id === 'advancedDetailsSection')
    expect(requiredClusterSet).toBeLessThan(requiredAdvanced)
    expect(requiredClusterSet).toBeGreaterThan(required.findIndex((control) => control.id === 'pullSecret'))
    expect(getControlByID(required, 'clusterSet').validation.required).toBe(true)
    // SSH key and labels stay under Advanced either way.
    expect(required.findIndex((control) => control.id === 'ssh-publickey')).toBeGreaterThan(requiredAdvanced)
    expect(required.findIndex((control) => control.id === 'additionalLabels')).toBeGreaterThan(requiredAdvanced)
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

  it('enables bridge fields only in bridge mode and rejects a VIP outside the machine network', () => {
    const controlData = getControlData()
    const mode = getControlByID(controlData, 'networkingMode')
    const cidr = getControlByID(controlData, 'machineNetworkCidr')
    const apiVip = getControlByID(controlData, 'apiVIP')
    const ingressVip = getControlByID(controlData, 'ingressVIP')
    const networkName = getControlByID(controlData, 'bridgeNetworkName')

    const ovnMtu = getControlByID(controlData, 'ovnMtu')
    const genevePort = getControlByID(controlData, 'genevePort')
    const advancedNetworkTitle = getControlByID(controlData, 'advancedNetworkTitle')
    const enableCCM = getControlByID(controlData, 'enableCCM')
    const enableCSI = getControlByID(controlData, 'enableCSI')
    expect(mode.availableMap.bridge.disabled).toBeUndefined()
    for (const control of [cidr, apiVip, ingressVip, networkName]) {
      expect(control.hidden(control, controlData)).toBe(true)
    }
    for (const control of [ovnMtu, genevePort, advancedNetworkTitle]) {
      expect(control.hidden(control, controlData)).toBe(false)
    }
    expect(enableCCM.variant).toBe('switch')
    expect(enableCCM.switchTitle).toBe('Load balancer integration')
    expect(enableCCM.hidden(enableCCM, controlData)).toBe(false)
    expect(enableCSI.variant).toBe('switch')
    expect(enableCSI.switchTitle).toBe('Persistent storage')

    mode.active = 'bridge'
    for (const control of [cidr, apiVip, ingressVip, networkName]) {
      expect(control.hidden(control, controlData)).toBe(false)
    }
    for (const control of [ovnMtu, genevePort, advancedNetworkTitle]) {
      expect(control.hidden(control, controlData)).toBe(true)
    }
    expect(enableCCM.hidden(enableCCM, controlData)).toBe(true)
    expect(enableCCM.active).toBe(true)
    expect(enableCSI.hidden).toBeUndefined()

    cidr.active = '192.168.10.0/24'
    ingressVip.active = '192.168.10.11'
    expect(apiVip.validation.contextTester('10.0.0.5', controlData, {}, t)).toContain('192.168.10.0/24')
    expect(apiVip.validation.contextTester('192.168.10.10', controlData, {}, t)).toBeUndefined()
    cidr.active = '2001:db8::/32'
    ingressVip.active = '2001:0db8:0000:0000:0000:0000:0000:0001'
    expect(apiVip.validation.contextTester('2001:db8::1', controlData, {}, t)).toMatch(/different/)
    ingressVip.active = '2001:db8::2'
    expect(apiVip.validation.contextTester('2001:db8::1', controlData, {}, t)).toBeUndefined()
    cidr.active = '192.168.10.0/24'
    ingressVip.active = '192.168.10.11'

    getControlByID(controlData, 'clusterName').active = 'virt-cluster-01'
    getControlByID(controlData, 'baseDomain').active = 'apps.example.com'
    expect(apiVip.info(apiVip, controlData, t)).toContain('api.virt-cluster-01.apps.example.com')
    expect(apiVip.info(apiVip, controlData, t)).toMatch(/A or AAAA/)
    expect(ingressVip.info(ingressVip, controlData, t)).toMatch(/A or AAAA/)
    expect(cidr.tip).toMatch(/A or AAAA/)

    getControlByID(controlData, 'namespace').active = 'tenant'
    networkName.available = ['tenant/vlan']
    expect(networkName.type).toBe('combobox')
    expect(networkName.creatable).toBe(false)
    expect(networkName.validation.contextTester('tenant/vlan', controlData, {}, t)).toBeUndefined()
    expect(networkName.validation.contextTester('a/b/c', controlData, {}, t)).toBeTruthy()

    apiVip.exception = 'stale'
    mode.active = 'pod'
    mode.onSelect(mode, controlData)
    expect(apiVip.exception).toBeNull()
    expect(cidr.hidden(cidr, controlData)).toBe(true)
    expect(ovnMtu.hidden(ovnMtu, controlData)).toBe(false)
    expect(genevePort.hidden(genevePort, controlData)).toBe(false)
    expect(ovnMtu.active).toBe('1300')
    expect(genevePort.active).toBe('9880')
    expect(ovnMtu.info).toBe('Recommended default of 1300, adjusted for OVN encapsulation.')
    expect(genevePort.info).toBe('Recommended default of 9880.')
    expect(ovnMtu.formRow).toBe('ovnSettings')
    expect(genevePort.formRow).toBe('ovnSettings')
    expect(getControlByID(controlData, 'bridgeNetworkingTitle').tooltip).toContain('Technical terms')
    expect(getControlByID(controlData, 'bridgeNetworkingTitle').info).toBeUndefined()
    expect(networkName.tooltip).toBeUndefined()
    expect(networkName.tip).toContain('CUDN is not supported')
    expect(apiVip.formRow).toBe('bridgeVips')
    expect(ingressVip.formRow).toBe('bridgeVips')
    expect(enableCCM.hidden(enableCCM, controlData)).toBe(false)
    expect(enableCCM.active).toBe(true)
    enableCCM.active = false
    mode.active = 'bridge'
    mode.onSelect(mode, controlData)
    expect(enableCCM.active).toBe(false)
    expect(enableCCM.hidden(enableCCM, controlData)).toBe(true)
    mode.active = 'pod'
    mode.onSelect(mode, controlData)
    expect(enableCCM.active).toBe(false)
    expect(enableCCM.hidden(enableCCM, controlData)).toBe(false)
    expect(enableCSI.active).toBe(true)
    expect(getControlByID(controlData, 'csiStorageClass').reverse).toBe(
      'OpenshiftAssistedControlPlane[0].spec.config.csiDriver.infraStorageClass'
    )
    expect(getControlByID(controlData, 'csiStorageClass').hidden({}, controlData)).toBe(false)
    getControlByID(controlData, 'enableCSI').active = false
    expect(getControlByID(controlData, 'csiStorageClass').hidden({}, controlData)).toBe(true)
    const secondary = getControlByID(controlData, 'secondaryNetworkName')
    const disclosure = getControlByID(controlData, 'secondaryNetworkDisclosure')
    const removeSecondary = getControlByID(controlData, 'removeSecondaryNetwork')
    expect(disclosure.type).toBe('disclosure')
    expect(disclosure.title).toBe('Choose secondary network')
    expect(disclosure.collapsedTitle).toBe('Add secondary network')
    expect(disclosure.collapsed).toBe(false)
    const clusterCidrIndex = controlData.findIndex(({ id }) => id === 'clusterNetworkCidr')
    const serviceCidrIndex = controlData.findIndex(({ id }) => id === 'serviceNetworkCidr')
    const disclosureIndex = controlData.findIndex(({ id }) => id === 'secondaryNetworkDisclosure')
    expect(clusterCidrIndex).toBeLessThan(serviceCidrIndex)
    expect(serviceCidrIndex).toBeLessThan(disclosureIndex)
    expect(secondary.disclosure).toBe('secondaryNetworkDisclosure')
    expect(secondary.hidden).toBeUndefined()
    expect(secondary.validation.required).toBe(false)
    expect(secondary.validation.contextTester('', controlData, {}, t)).toBeUndefined()
    expect(removeSecondary.hidden(removeSecondary, controlData)).toBe(true)
    secondary.active = 'tenant/vlan'
    secondary.exception = 'stale'
    expect(removeSecondary.hidden(removeSecondary, controlData)).toBe(false)
    removeSecondary.onSelect(removeSecondary, controlData)
    expect(secondary.active).toBe('')
    expect(secondary.exception).toBeNull()
    expect(removeSecondary.hidden(removeSecondary, controlData)).toBe(true)
  })

  it('reads the CSI storage class from infraStorageClass instead of the VM disk class', () => {
    const liveControls = initializeControls(
      cloneControlData(getControlData()),
      { forceUpdate() {}, currentData: () => [] },
      () => {},
      t
    )
    const csiStorageClass = getControlByID(liveControls, 'csiStorageClass')
    csiStorageClass.active = 'previous'
    csiStorageClass.reverse(csiStorageClass, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        {
          $raw: { metadata: { name: 'demo-controlplane' } },
          $synced: {
            spec: {
              $v: {
                template: {
                  $v: {
                    spec: {
                      $v: {
                        virtualMachineTemplate: {
                          $v: {
                            spec: {
                              $v: {
                                dataVolumeTemplates: {
                                  $v: [
                                    {
                                      $v: {
                                        spec: {
                                          $v: {
                                            storage: { $v: { storageClassName: { $v: 'disk-class' } } },
                                          },
                                        },
                                      },
                                    },
                                  ],
                                },
                              },
                            },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ],
      OpenshiftAssistedControlPlane: [
        {
          $synced: {
            spec: {
              $v: {
                config: {
                  $v: {
                    csiDriver: { $v: { infraStorageClass: { $v: 'csi-class' } } },
                  },
                },
              },
            },
          },
        },
      ],
    })
    expect(csiStorageClass.active).toBe('csi-class')
  })

  it('syncs networking YAML edits onto the form controls', () => {
    const liveControls = initializeControls(
      cloneControlData(getControlData()),
      { forceUpdate() {}, currentData: () => [] },
      () => {},
      t
    )
    const ovnMtu = getControlByID(liveControls, 'ovnMtu')
    ovnMtu.reverse(ovnMtu, {
      OpenshiftAssistedControlPlane: [
        {
          $synced: {
            spec: {
              $v: {
                config: {
                  $v: {
                    network: {
                      $v: {
                        ovnKubernetes: { $v: { mtu: { $v: 1400 } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      ],
    })
    expect(ovnMtu.active).toBe(1400)

    const machine = (name, primary, secondary) => ({
      $raw: {
        metadata: { name },
        spec: {
          template: {
            spec: {
              virtualMachineTemplate: {
                spec: {
                  template: {
                    spec: {
                      networks: [
                        { name: 'default', multus: { networkName: primary } },
                        ...(secondary ? [{ name: 'secondary', multus: { networkName: secondary } }] : []),
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      },
    })
    const bridgeDocument = {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      OpenshiftAssistedControlPlane: [
        {
          $raw: {
            spec: {
              config: {
                apiVIPs: ['192.168.10.10'],
                cloudControllerManager: { enabled: true },
              },
              machineTemplate: { infrastructureRef: { name: 'demo-controlplane' } },
            },
          },
        },
      ],
      KubevirtMachineTemplate: [
        machine('demo-workers', 'worker/vlan', 'worker-secondary'),
        machine('demo-controlplane', 'tenant/vlan'),
      ],
    }
    const mode = getControlByID(liveControls, 'networkingMode')
    const enableCCM = getControlByID(liveControls, 'enableCCM')
    const bridgeNetwork = getControlByID(liveControls, 'bridgeNetworkName')
    const secondary = getControlByID(liveControls, 'secondaryNetworkName')
    mode.active = 'pod'
    enableCCM.active = false
    bridgeNetwork.active = ''
    secondary.active = 'stale-secondary'
    mode.reverse(mode, bridgeDocument)
    enableCCM.reverse(enableCCM, bridgeDocument)
    bridgeNetwork.reverse(bridgeNetwork, bridgeDocument)
    secondary.reverse(secondary, bridgeDocument)
    expect(mode.active).toBe('bridge')
    expect(enableCCM.active).toBe(false)
    expect(bridgeNetwork.active).toBe('tenant/vlan')
    expect(secondary.active).toBe('')

    enableCCM.active = true
    enableCCM.reverse(enableCCM, {
      OpenshiftAssistedControlPlane: [{ $raw: { spec: { config: { cloudControllerManager: { enabled: false } } } } }],
    })
    expect(enableCCM.active).toBe(false)

    const topology = getControlByID(liveControls, 'controlPlaneTopology')
    topology.active = 'sno'
    topology.onSelect(topology, liveControls)
    reverseTemplate(liveControls, bridgeDocument)
    expect(mode.active).toBe('bridge')
    expect(topology.active).toBe('sno')
    expect(topology.availableMap.sno.disabled).toBeUndefined()
    expect(mode.availableMap.bridge.disabled).toBeUndefined()
    expect(mode.validation.contextTester('bridge', liveControls)).toMatch(/not supported/i)
  })

  it('emits bridge VIPs, Multus, and a disabled cloud controller from the factory controls', () => {
    Handlebars.registerHelper('and', (left, right) => left && right)
    Handlebars.registerHelper('or', (...args) => args.slice(0, -1).some(Boolean))
    Handlebars.registerHelper('toK8sDnsLabel', toK8sDnsLabel)
    Handlebars.registerHelper('yamlDoubleQuoted', yamlDoubleQuoted)
    const controlData = getControlData()
    getControlByID(controlData, 'clusterName').active = 'virt-cluster-01'
    getControlByID(controlData, 'namespace').active = 'virt-cluster-01'
    getControlByID(controlData, 'networkingMode').active = 'bridge'
    getControlByID(controlData, 'bridgeNetworkName').active = 'tenant/vlan'
    getControlByID(controlData, 'apiVIP').active = '192.168.10.10'
    getControlByID(controlData, 'ingressVIP').active = '192.168.10.11'
    getControlByID(controlData, 'machineNetworkCidr').active = '192.168.10.0/24'
    getControlByID(controlData, 'enableCCM').active = true
    getControlByID(controlData, 'ssh-publickey').active = 'ssh-rsa AAAAB3 demo'
    const template = Handlebars.compile(kubevirtStandaloneTemplate)
    const { templateYAML } = generateSourceFromTemplate(template, controlData, [])
    const docs = jsyaml.loadAll(templateYAML).filter(Boolean)
    const controlPlane = docs.find((doc) => doc.kind === 'OpenshiftAssistedControlPlane')
    expect(controlPlane.spec.config.apiVIPs).toEqual(['192.168.10.10'])
    expect(controlPlane.spec.config.ingressVIPs).toEqual(['192.168.10.11'])
    expect(controlPlane.spec.config.cloudControllerManager.enabled).toBe(false)
    expect(controlPlane.spec.config.network?.ovnKubernetes).toBeUndefined()
    const machines = docs.filter((doc) => doc.kind === 'KubevirtMachineTemplate')
    expect(machines.length).toBeGreaterThan(0)
    for (const machine of machines) {
      const vm = machine.spec.template.spec.virtualMachineTemplate.spec.template
      expect(vm.spec.networks[0]).toEqual({ name: 'default', multus: { networkName: 'tenant/vlan' } })
      expect(vm.metadata?.annotations).toBeUndefined()
      expect(vm.spec.evictionStrategy).toBeUndefined()
    }
    const sshSecret = docs.find((doc) => doc.kind === 'Secret' && doc.type === 'cluster.x-k8s.io/secret')
    expect(sshSecret.metadata.name).toBe('virt-cluster-01-ssh-keys')
    expect(sshSecret.stringData.pub).toBe('ssh-rsa AAAAB3 demo')
    const kvCluster = docs.find((doc) => doc.kind === 'KubevirtCluster')
    expect(kvCluster.spec.sshKeys).toEqual({ configRef: { name: 'virt-cluster-01-ssh-keys' } })
  })

  it('rejects infra-cluster-credentials when the credential has a kubeconfig', async () => {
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
    getControlByID(controlData, 'clusterName').active = 'virt'
    getControlByID(controlData, 'ssh-publickey').active = 'ssh-rsa AAAAB3'
    expect(validate('virt-ssh-keys')[0].text).toBe('Secret name "virt-ssh-keys" is reserved.')
    expect(validate('cluster-pull')).toEqual([])
    getControlByID(controlData, 'ssh-publickey').active = '   '
    expect(validate('virt-ssh-keys')).toEqual([])
    getControlByID(controlData, 'ssh-publickey').active = 'ssh-rsa AAAAB3'

    delete replacements.externalInfraNamespace
    expect(validate('infra-cluster-credentials')[0].text).toMatch(/reserved/)

    delete replacements.kubeconfig
    expect(validate('infra-cluster-credentials')).toEqual([])

    replacements.kubeconfig = 'apiVersion: v1'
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

    const secretName = screen.getByPlaceholderText('Enter a secret name')
    await user.clear(secretName)
    await user.type(secretName, 'virt-ssh-keys')
    expect(screen.getByText('Secret name "virt-ssh-keys" is reserved.')).toBeInTheDocument()
    expect(secretName).toBeInvalid()
    await user.clear(secretName)
    await user.type(secretName, 'cluster-pull')
    expect(screen.queryByText(/is reserved/)).not.toBeInTheDocument()
    expect(secretName).toBeValid()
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

  it('requires an infrastructure kubeconfig when the load balancer or persistent storage is on', () => {
    const controlData = getControlData()
    const mode = getControlByID(controlData, 'networkingMode')
    const connection = getControlByID(controlData, 'connection')
    const enableCCM = getControlByID(controlData, 'enableCCM')
    const enableCSI = getControlByID(controlData, 'enableCSI')
    const message = /kubeconfig/

    expect(mode.validation.contextTester('pod', controlData)).toMatch(message)

    connection.availableMap = { cred: { replacements: { kubeconfig: 'apiVersion: v1' } } }
    connection.active = 'cred'
    expect(mode.validation.contextTester('pod', controlData)).toBeUndefined()

    delete connection.availableMap.cred.replacements.kubeconfig
    enableCCM.active = false
    enableCSI.active = false
    expect(mode.validation.contextTester('bridge', controlData)).toBeUndefined()
    expect(mode.validation.contextTester('pod', controlData)).toBeUndefined()

    enableCSI.active = true
    expect(mode.validation.contextTester('bridge', controlData)).toMatch(message)

    enableCSI.active = false
    enableCCM.active = true
    expect(mode.validation.contextTester('pod', controlData)).toMatch(message)
    expect(mode.validation.contextTester('bridge', controlData)).toBeUndefined()
  })

  it('disables single node with bridge until that combination is supported', () => {
    const controlData = getControlData()
    const topology = getControlByID(controlData, 'controlPlaneTopology')
    const mode = getControlByID(controlData, 'networkingMode')

    expect(mode.availableMap.bridge.disabled).toBeUndefined()
    expect(topology.availableMap.sno.disabled).toBeUndefined()

    topology.active = 'sno'
    topology.onSelect(topology, controlData)
    expect(mode.availableMap.bridge.disabled).toBe(true)
    expect(mode.availableMap.bridge.tooltip).toBe('Not supported')
    expect(mode.availableMap.bridge.text).toBe('Not supported')
    expect(topology.availableMap.sno.disabled).toBeUndefined()

    topology.active = 'ha'
    topology.onSelect(topology, controlData)
    expect(mode.availableMap.bridge.disabled).toBeUndefined()
    expect(mode.availableMap.bridge.tooltip).toBeUndefined()
    expect(mode.availableMap.bridge.text).toMatch(/directly/)

    mode.active = 'bridge'
    mode.onSelect(mode, controlData)
    expect(topology.availableMap.sno.disabled).toBe(true)
    expect(topology.availableMap.sno.tooltip).toBe('Not supported')
    expect(topology.availableMap.sno.text).toBe('Not supported')
    expect(mode.availableMap.bridge.disabled).toBeUndefined()

    syncSnoBridgeAvailability(controlData, true, t)
    expect(topology.availableMap.sno.disabled).toBeUndefined()
    expect(topology.availableMap.sno.tooltip).toBeUndefined()
    expect(topology.availableMap.sno.text).toMatch(/one control plane/)
    expect(mode.availableMap.bridge.disabled).toBeUndefined()
  })

  it('shows and clears the single-node bridge error from either card', () => {
    const controlData = getControlData()
    const topology = getControlByID(controlData, 'controlPlaneTopology')
    const mode = getControlByID(controlData, 'networkingMode')

    mode.active = 'bridge'
    topology.active = 'sno'
    topology.onSelect(topology, controlData)
    expect(topology.exception).toMatch(/not supported/i)
    expect(mode.exception).toMatch(/not supported/i)
    expect(topology.validation.contextTester('sno', controlData)).toMatch(/not supported/i)

    topology.active = 'ha'
    topology.onSelect(topology, controlData)
    expect(topology.exception).toBeNull()
    expect(mode.exception).toBeNull()

    topology.active = 'sno'
    mode.onSelect(mode, controlData)
    expect(topology.exception).toMatch(/not supported/i)
    expect(mode.exception).toMatch(/not supported/i)

    mode.active = 'pod'
    mode.onSelect(mode, controlData)
    expect(topology.exception).toBeNull()
    expect(mode.exception).toBeNull()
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

  it('lists bridge and localnet networks and skips CUDN', () => {
    const localnet = {
      metadata: { name: 'tenant-localnet', namespace: 'infra' },
      spec: { config: JSON.stringify({ type: 'ovn-k8s-cni-overlay', topology: 'localnet' }) },
    }
    const bridge = {
      metadata: { name: 'br-eth0', namespace: 'infra' },
      spec: { config: JSON.stringify({ type: 'bridge', bridge: 'br-eth0' }) },
    }
    const cudn = {
      metadata: {
        name: 'cudn-net',
        namespace: 'infra',
        ownerReferences: [{ kind: 'ClusterUserDefinedNetwork' }],
      },
      spec: { config: JSON.stringify({ type: 'ovn-k8s-cni-overlay', topology: 'localnet' }) },
    }
    expect(isBridgeOrLocalnetNad(localnet)).toBe(true)
    expect(isBridgeOrLocalnetNad(bridge)).toBe(true)
    expect(isBridgeOrLocalnetNad(cudn)).toBe(false)
    expect(isBridgeOrLocalnetNad({ metadata: { name: 'broken' }, spec: { config: '{bad' } })).toBe(false)
    expect(isBridgeOrLocalnetNad({ metadata: {} })).toBe(false)

    const control = { nadFilter: 'bridge', available: [] }
    setAvailableNetworkAttachments(control, { data: [cudn, bridge, localnet] })
    expect(control.available).toEqual(['infra/br-eth0', 'infra/tenant-localnet'])
    expect(control.availableInfo['infra/tenant-localnet']).toBe('VLAN-backed localnet')

    const loading = { available: [] }
    setAvailableNetworkAttachments(loading, { loading: true })
    expect(loading.isLoading).toBe(true)

    const failed = { available: [] }
    setAvailableNetworkAttachments(failed, { error: new Error('list failed') })
    expect(failed.isFailed).toBe(true)

    const macvlan = {
      metadata: { name: 'mac', namespace: 'infra' },
      spec: { config: JSON.stringify({ type: 'macvlan' }) },
    }
    const secondary = { available: [] }
    setAvailableNetworkAttachments(secondary, { data: [cudn, bridge, macvlan, { metadata: { name: 'no-ns' } }] })
    expect(secondary.available).toEqual(['infra/br-eth0'])
    expect(secondary.unsupportedNetworks).toEqual(['infra/mac', 'no-ns'])
  })

  it('validates OVN ranges, secondary networks, and clearing CSI or secondary selections', () => {
    const controlData = getControlData()
    const ovnMtu = getControlByID(controlData, 'ovnMtu')
    const genevePort = getControlByID(controlData, 'genevePort')
    const enableCSI = getControlByID(controlData, 'enableCSI')
    const csiStorageClass = getControlByID(controlData, 'csiStorageClass')
    const secondary = getControlByID(controlData, 'secondaryNetworkName')
    const removeSecondary = getControlByID(controlData, 'removeSecondaryNetwork')
    const ingressVip = getControlByID(controlData, 'ingressVIP')

    expect(ovnMtu.validation.tester.test('1300')).toBe(true)
    expect(ovnMtu.validation.tester.test('abc')).toBe(false)
    expect(ovnMtu.validation.tester.test('500')).toBe(false)
    expect(genevePort.validation.tester.test('9880')).toBe(true)
    expect(genevePort.validation.tester.test('70000')).toBe(false)

    secondary.available = ['tenant/vlan']
    getControlByID(controlData, 'namespace').active = 'tenant'
    expect(secondary.validation.contextTester('tenant/vlan', controlData, {}, t)).toBeUndefined()
    expect(secondary.validation.contextTester('missing/net', controlData, {}, t)).toMatch(/secondary network/)

    csiStorageClass.exception = 'required'
    enableCSI.active = false
    enableCSI.onSelect(enableCSI, controlData)
    expect(csiStorageClass.exception).toBeNull()

    csiStorageClass.exception = 'required'
    enableCSI.active = true
    enableCSI.onSelect(enableCSI, controlData)
    expect(csiStorageClass.exception).toBe('required')

    secondary.active = 'tenant/vlan'
    secondary.exception = 'stale'
    removeSecondary.onSelect(removeSecondary, controlData)
    expect(secondary.active).toBe('')
    expect(secondary.exception).toBeNull()

    getControlByID(controlData, 'clusterName').active = 'virt'
    getControlByID(controlData, 'baseDomain').active = 'example.com'
    expect(ingressVip.info(ingressVip, controlData, t)).toContain('*.apps.virt.example.com')

    const bridgeNetwork = getControlByID(controlData, 'bridgeNetworkName')
    const namespace = getControlByID(controlData, 'namespace')
    const distributionVersion = getControlByID(controlData, 'distributionVersion')
    const connection = getControlByID(controlData, 'connection')
    namespace.active = 'gal'
    distributionVersion.active = '4.19.0'
    bridgeNetwork.available = ['gal/blue', 'default/blue', 'other/blue']
    const bridgeError = (value) => bridgeNetwork.validation.contextTester(value, controlData, {}, t)
    expect(bridgeError('gal/blue')).toBeUndefined()
    expect(bridgeError('default/blue')).toBeUndefined()
    expect(bridgeError('openshift-multus/blue')).toMatch(/bridge network/)
    expect(bridgeError('blue')).toBeUndefined()
    expect(bridgeError('missing')).toMatch(/bridge network/)
    expect(bridgeError('other/blue')).toMatch(/virtual machine namespace/)
    namespace.active = ''
    expect(bridgeError('blue')).toMatch(/bridge network/)
    namespace.active = 'gal'

    secondary.available = ['gal/vlan', 'openshift-multus/vlan', 'default/blue', 'other/vlan']
    const secondaryError = (value) => secondary.validation.contextTester(value, controlData, {}, t)
    secondary.unsupportedNetworks = ['infra/mac']
    expect(secondaryError('infra/mac')).toMatch(/bridge or localnet/)
    expect(secondaryError('')).toBeUndefined()
    expect(secondaryError('vlan')).toBeUndefined()
    expect(secondaryError('missing')).toMatch(/secondary network/)
    expect(secondaryError('gal/vlan')).toBeUndefined()
    expect(secondaryError('openshift-multus/vlan')).toBeUndefined()
    expect(secondaryError('other/vlan')).toMatch(/global namespace/)
    distributionVersion.active = '4.7.0'
    expect(secondaryError('default/blue')).toBeUndefined()
    expect(secondaryError('openshift-multus/vlan')).toMatch(/global namespace/)

    connection.availableMap = { cred: { replacements: { externalInfraNamespace: 'vms' } } }
    connection.active = 'cred'
    distributionVersion.active = '4.22.27'
    bridgeNetwork.available = ['vms/blue', 'gal/blue', 'openshift-sriov-network-operator/blue']
    expect(bridgeError('vms/blue')).toBeUndefined()
    expect(bridgeError('openshift-sriov-network-operator/blue')).toBeUndefined()
    expect(bridgeError('gal/blue')).toMatch(/virtual machine namespace/)
  })

  it('explains the current standalone feature limits', () => {
    const alert = getControlByID(getControlData(), 'capoa-preview-alert')
    render(alert.component)
    expect(screen.getByText('Technology preview')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Standalone OpenShift on OpenShift Virtualization uses Cluster API (CAPOA and CAPK). Choose pod or bridge networking. Load balancer integration and persistent storage are configured under Networking and services.'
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
