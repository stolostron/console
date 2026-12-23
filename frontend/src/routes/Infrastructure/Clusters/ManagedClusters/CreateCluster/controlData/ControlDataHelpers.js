/* Copyright Contributors to the Open Cluster Management project */

import { ExternalLinkAltIcon } from '@patternfly/react-icons'
import { sha256 } from 'js-sha256'
import jsYaml from 'js-yaml'
import _ from 'lodash'
import { AutomationProviderHint } from '../../../../../../components/AutomationProviderHint.tsx'
import {
  getCIDRValidator,
  getNoProxyValidator,
  getNumericValidator,
  getSourcePath,
  getURLValidator,
  getValue,
  VALIDATE_BASE_DNS_NAME_REQUIRED,
  VALID_DNS_LABEL,
} from '../../../../../../components/TemplateEditor'
import { TemplateLinkOutControl, TemplateSummaryControl } from '../../../../../../components/TemplateSummaryModal'
import { getControlByID } from '../../../../../../lib/temptifly-utils'
import { NavigationPath } from '../../../../../../NavigationPath'
import {
  getChannelFromVersion,
  getClusterImageSetVersion,
  getVersionFromReleaseString,
  listClusterImageSets,
  listNetworkAttachmentDefinitions,
  listStorageClasses,
  unpackProviderConnection,
} from '../../../../../../resources'

const createAutomationTemplate = (t) => ({
  prompt: t('creation.ocp.cloud.add.template'),
  type: 'link',
  url: NavigationPath.addAnsibleAutomation,
  positionBottomRight: true,
  id: 'add-automation-template',
  icon: <ExternalLinkAltIcon />,
})
export const LOAD_OCP_IMAGES = (provider, t) => {
  return {
    query: () => {
      return listClusterImageSets().promise
    },
    emptyDesc: t('creation.ocp.cloud.no.ocp.images'),
    loadingDesc: t('creation.ocp.cloud.loading.ocp.images'),
    setAvailable: setAvailableOCPImages.bind(null, provider),
    setAvailableMap: setAvailableOCPMap.bind(null),
  }
}

export const LOAD_ETCD_CLASSES = (t) => {
  return {
    query: () => {
      return listStorageClasses().promise
    },
    emptyDesc: t('No etcd storage classes. Enter an etcd storage classes name.'),
    loadingDesc: t('Loading etcd storage classes...'),
    setAvailable: setAvailableStorageClasses.bind(null),
  }
}

const CUDN_OWNER_KINDS = new Set(['ClusterUserDefinedNetwork', 'UserDefinedNetwork'])

const parseNadConfig = (nad) => {
  const raw = nad?.spec?.config
  if (!raw || typeof raw !== 'string') {
    return null
  }
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

const nadPlugins = (config) => {
  if (!config) {
    return []
  }
  return Array.isArray(config.plugins) ? config.plugins : [config]
}

export const nadOptionId = (nad) => {
  const name = nad?.metadata?.name
  if (!name) {
    return ''
  }
  const namespace = nad?.metadata?.namespace
  return namespace ? `${namespace}/${name}` : name
}

export const isCudnNetworkAttachment = (nad) => {
  const owners = nad?.metadata?.ownerReferences || []
  if (owners.some((owner) => CUDN_OWNER_KINDS.has(owner.kind))) {
    return true
  }
  const annotations = nad?.metadata?.annotations || {}
  const labels = nad?.metadata?.labels || {}
  return Boolean(annotations['k8s.ovn.org/user-defined-network'] || labels['k8s.ovn.org/user-defined-network'])
}

export const isBridgeOrLocalnetNad = (nad) => {
  if (isCudnNetworkAttachment(nad) || !nadOptionId(nad)) {
    return false
  }
  return nadPlugins(parseNadConfig(nad)).some((plugin) => {
    const type = String(plugin?.type || '')
    const topology = String(plugin?.topology || '')
    return topology === 'localnet' || type === 'bridge' || type.endsWith('-bridge')
  })
}

// Secondary NICs are emitted with a bridge binding, so the list matches that binding.
const isSelectableSecondaryNad = (nad) => isBridgeOrLocalnetNad(nad)

const nadOptionDescription = (nad) => {
  const localnet = nadPlugins(parseNadConfig(nad)).some((plugin) => plugin?.topology === 'localnet')
  return localnet ? 'VLAN-backed localnet' : 'Bridge'
}

export const setAvailableNetworkAttachments = (control, result) => {
  const items = result?.data
  control.isLoading = false
  control.available = control.available || []
  control.availableMap = control.availableMap || {}
  control.availableInfo = control.availableInfo || {}
  if (!items) {
    if (result?.error) {
      control.isFailed = true
    } else {
      control.isLoading = Boolean(result?.loading)
    }
    return
  }
  control.isLoaded = true
  control.isFailed = false
  control.available = []
  control.availableMap = {}
  control.availableInfo = {}
  // Secondary NICs use a bridge binding. Other device types stay out of the list and are reported separately.
  control.unsupportedNetworks = []
  const bridgeOnly = control.nadFilter === 'bridge'
  items.forEach((nad) => {
    const bridgeOrLocalnet = isBridgeOrLocalnetNad(nad)
    if (bridgeOnly ? !bridgeOrLocalnet : !isSelectableSecondaryNad(nad)) {
      const id = nadOptionId(nad)
      if (!bridgeOnly && id && !isCudnNetworkAttachment(nad)) {
        control.unsupportedNetworks.push(id)
      }
      return
    }
    const id = nadOptionId(nad)
    if (!id || control.available.includes(id)) {
      return
    }
    control.available.push(id)
    control.availableMap[id] = id
    control.availableInfo[id] = nadOptionDescription(nad)
  })
  control.available.sort((left, right) => left.localeCompare(right))
}

export const loadNetworkAttachments = (t) => ({
  query: () => listNetworkAttachmentDefinitions().promise,
  emptyDesc: t('No networks found.'),
  loadingDesc: t('Loading networks...'),
  setAvailable: setAvailableNetworkAttachments,
})

const getImageName = (image) => {
  return `img${image
    .split(':')
    .pop()
    .replaceAll(/[^\w.]|_/g, '-')}`
}

export const getSimplifiedImageName = (image, control) => {
  let version = control?.availableMap?.[image]?.replacements?.releaseImageVersion
  if (!version) {
    const match = /.+:(.*)-/gm.exec(image)
    if (match && match.length > 1) {
      version = match[1]
    }
  }

  if (version) {
    return `OpenShift ${version}`
  }
}

export const numberedControlNameFunction = (i18nFunc) => (control, controlData, i18n) => {
  const { grpNum } = control
  return i18nFunc(i18n, [grpNum + 1])
}

export const getWorkerName = numberedControlNameFunction((i18n, num) =>
  i18n('creation.ocp.node.worker.pool.title', num)
)

export const setAvailableOCPImages = (provider, control, result) => {
  const { loading } = result
  const { data } = result
  const imageSets = data
  control.isLoading = false
  const error = imageSets ? null : result.error
  if (!control.available) {
    control.available = []
    control.availableMap = {}
  }
  if (control.available.length === 0 && (error || imageSets)) {
    if (error) {
      control.hasReplacements = true
      control.noHandlebarReplacements = true
      control.isFailed = true
    } else if (imageSets) {
      control.isLoaded = true
      control.hasReplacements = true
      control.noHandlebarReplacements = true
      imageSets.forEach((item) => {
        const { metadata, spec } = item
        const name = metadata?.name
        const visible = metadata?.labels?.visible
        const releaseImage = spec?.releaseImage
        const version = getClusterImageSetVersion(item)

        // We only hide when visible is false. We consider visible the default
        if (visible !== 'false') {
          switch (provider) {
            case 'bmc':
              if (name.includes('img4.3')) {
                return
              }
              break
            case 'vmw':
              if (name.includes('img4.3') || name.includes('img4.4')) {
                return
              }
              break
            case 'kubevirt':
              if (!versionGreater(version, 4, 13)) {
                // Has to be 4.14 or greater
                return
              }
              break
            default:
              break
          }
          control.available.push(releaseImage)
          control.availableMap[releaseImage] = {
            replacements: {
              releaseImageReference: name,
              clusterImageSetComment: releaseImage,
              releaseImageVersion: version,
              releaseImageChannel: getChannelFromVersion(version, 'fast'),
            },
          }
        }
      })
      control.available.reverse()
    }
  } else {
    control.isLoading = loading
  }
}

export const setAvailableOCPMap = (control) => {
  const { active, availableMap, isFailed } = control
  if (active && !availableMap[active]) {
    // User entered a new release image URL; try to parse OCP version from it
    const version = getVersionFromReleaseString(active)
    availableMap[active] = !isFailed
      ? {
          replacements: {
            clusterReleaseImage: active,
            clusterImageSetName: getImageName(active),
            releaseImageVersion: version,
            releaseImageChannel: getChannelFromVersion(version, 'fast'),
          },
        }
      : {
          replacements: {
            releaseImage: active,
          },
        }
  }
}

const STORAGE_CLASS_ANNOTATION_DEFAULT = 'storageclass.kubernetes.io/is-default-class'
const STORAGE_CLASS_ANNOTATION_VIRT_DEFAULT = 'storageclass.kubevirt.io/is-default-virt-class'

const isStorageClassAnnotationTrue = (key, annotations = {}) => annotations?.[key] === 'true'

/** Prefer virt default, then cluster default, then everything else (A–Z). */
const getStorageClassRecommendationRank = (annotations = {}) => {
  if (isStorageClassAnnotationTrue(STORAGE_CLASS_ANNOTATION_VIRT_DEFAULT, annotations)) {
    return 0
  }
  if (isStorageClassAnnotationTrue(STORAGE_CLASS_ANNOTATION_DEFAULT, annotations)) {
    return 1
  }
  return 2
}

/** Opt-in: list every class, rank virt/cluster defaults, and preselect the recommendation. */
const setRankedAvailableStorageClasses = (control, storageclasses) => {
  control.available = []
  control.availableMap = {}

  const sorted = [...storageclasses].sort((a, b) => {
    const rankDiff =
      getStorageClassRecommendationRank(a.metadata?.annotations) -
      getStorageClassRecommendationRank(b.metadata?.annotations)
    if (rankDiff !== 0) {
      return rankDiff
    }
    return (a.metadata?.name || '').localeCompare(b.metadata?.name || '')
  })

  const recommendedName = sorted.find((item) => getStorageClassRecommendationRank(item.metadata?.annotations) < 2)
    ?.metadata?.name

  sorted.forEach((item) => {
    const name = item.metadata?.name
    if (!name) {
      return
    }
    control.available.push(name)
    control.availableMap[name] = {
      recommended: name === recommendedName,
      replacements: {
        storageClassName: name,
      },
    }
  })

  // Prefer the recommended / default class when nothing is selected yet.
  // Use setActive so the template refreshes even when the YAML editor is closed.
  if (!control.active && control.available.length > 0) {
    const selected = recommendedName || control.available[0]
    if (control.setActive) {
      control.setActive(selected)
    } else {
      control.active = selected
    }
  }
}

export const setAvailableStorageClasses = (control, result) => {
  const { loading } = result
  const { data } = result
  const storageclasses = data
  control.isLoading = false
  const error = storageclasses ? null : result.error
  if (!control.available) {
    control.available = []
    control.availableMap = {}
  }
  if (control.available.length === 0 && (error || storageclasses)) {
    if (error) {
      control.hasReplacements = true
      control.noHandlebarReplacements = true
      control.isFailed = true
    } else if (storageclasses) {
      control.isLoaded = true
      control.hasReplacements = true
      control.noHandlebarReplacements = true
      if (control.rankStorageClasses) {
        setRankedAvailableStorageClasses(control, storageclasses)
      } else {
        storageclasses.forEach((item) => {
          const {
            metadata: { name, annotations },
          } = item
          const defaultClassAnnotation = annotations?.['storageclass.kubernetes.io/is-default-class']
          if (defaultClassAnnotation) {
            control.available.push(name)
            control.availableMap[name] = {
              replacements: {
                storageClassName: name,
              },
            }
          }
        })
        control.available.reverse()
      }
    }
  } else {
    control.isLoading = loading
  }
}

export const setAvailableConnections = (control, secrets) => {
  const connections = secrets.filter((secret) => {
    const credentialsType = secret.metadata.labels?.['cluster.open-cluster-management.io/type']
    return Array.isArray(control.providerId)
      ? control.providerId.includes(credentialsType)
      : control.providerId === credentialsType
  })
  control.availableMap = {}
  connections?.forEach?.((c) => {
    const unpackedSecret = unpackProviderConnection(c)
    const replacements = { ...(unpackedSecret.stringData ?? {}) }
    if (replacements['sshKnownHosts']) {
      replacements['sshKnownHosts'] = replacements['sshKnownHosts'].split('\n')
    }
    // handlebars don't like periods in ids, so use a substitute tag - OpenStack
    if (replacements['clouds.yaml']) {
      replacements['cloudsYaml'] = replacements['clouds.yaml']
    }
    // handlebars don't like periods in ids, so use a substitute tag - Azure
    if (replacements['osServicePrincipal.json']) {
      replacements['osServicePrincipalJson'] = replacements['osServicePrincipal.json']
    }
    // handlebars don't like periods in ids, so use a substitute tag - GCP
    if (replacements['osServiceAccount.json']) {
      replacements['osServiceAccountJson'] = replacements['osServiceAccount.json']
    }
    // RHV
    if (replacements['ovirt_ca_bundle']) {
      replacements['ovirtCaBundle'] = replacements['ovirt_ca_bundle']
    }
    if (!replacements['additionalTrustBundle']) {
      delete replacements['additionalTrustBundle']
    }
    if (!replacements['disconnectedAdditionalTrustBundle']) {
      delete replacements['disconnectedAdditionalTrustBundle']
    }
    control.availableMap[c.metadata.name] = { replacements }
    control.hasReplacements = true
    control.noHandlebarReplacements = true
    control.isLoaded = true
  })
  control.available = connections.map((secret) => secret.metadata.name).sort((a, b) => a.localeCompare(b))
  const perPostSection = control.groupControlData?.find(({ id }) => id === 'perPostSection')
  if (
    !(Array.isArray(control.providerId) ? control.providerId : [control.providerId]).some((provider) =>
      ['hostinventory', 'nutanix'].includes(provider)
    )
  ) {
    // unset default ansible secret for subscription wizard as it's not required
    if (control.setActive && !control.active && !perPostSection) {
      control.setActive(control.available[0])
    }
  }
}

export const setAvailableTemplates = (control, templates) => {
  control.available = templates.map((template) => template.metadata.name)
}

const PROXY_CONTROLS = ['httpProxy', 'httpsProxy', 'noProxy', 'additionalTrustBundle']

const onChangeProxy = (control, controlData) => {
  const infrastructure = getControlByID(controlData, 'connection')
  const { active, availableMap = {} } = infrastructure
  const replacements = _.get(availableMap[active], 'replacements')
  const useProxy = control.active
  PROXY_CONTROLS.forEach((pid) => {
    const ctrl = getControlByID(controlData, pid)
    if (ctrl) {
      ctrl.disabled = !useProxy
      if (ctrl.disabled) {
        ctrl.saveActive = ctrl.active
        ctrl.active = undefined
        if (replacements) {
          delete replacements[ctrl.id]
        }
      } else {
        ctrl.active = ctrl.saveActive
        if (replacements) {
          replacements[ctrl.id] = ctrl.saveActive
        }
      }
    }
  })
}

const someControlsHaveReplacements = (controls, replacements) => controls.some((control) => !!replacements[control])
const enableControls = (controls, controlData) =>
  controls.forEach((control) => {
    const controlObject = getControlByID(controlData, control)
    if (controlObject) {
      controlObject.disabled = false
    }
  })

export const onChangeConnection = (control, controlData) => {
  const { active, availableMap = {} } = control
  const replacements = _.get(availableMap[active], 'replacements')
  if (replacements) {
    controlData.forEach((control) => {
      switch (control.id) {
        case 'hasProxy':
          control.active = someControlsHaveReplacements(PROXY_CONTROLS, replacements)
          if (control.active) {
            enableControls(PROXY_CONTROLS, controlData) // enable all controls; values will be set in default case block
          } else {
            onChangeProxy(control, controlData) // new connection does not specify proxy; stash current values
          }
          break
        case 'isDisconnected':
          control.active = someControlsHaveReplacements(DISCONNECTED_CONTROLS, replacements)
          if (control.active) {
            enableControls(DISCONNECTED_CONTROLS, controlData) // enable all controls; values will be set in default case block
          } else {
            onChangeDisconnect(control, controlData) // new connection does not specify disconnected; stash current values
          }
          break
        default:
          if (replacements[control.id]) {
            switch (control.type) {
              case 'values':
                control.active = replacements[control.id].split(',')
                break
              default:
                control.active = replacements[control.id]
                break
            }
          }
          break
      }
    })
  }
}

const DISCONNECTED_CONTROLS = ['clusterOSImage', 'imageContentSources', 'disconnectedAdditionalTrustBundle']

export const onChangeDisconnect = (control, controlData) => {
  const infrastructure = getControlByID(controlData, 'connection')
  const { active, availableMap = {} } = infrastructure
  const replacements = _.get(availableMap[active], 'replacements')
  const isDisconnected = control.active
  DISCONNECTED_CONTROLS.forEach((pid) => {
    const ctrl = getControlByID(controlData, pid)
    if (ctrl) {
      ctrl.disabled = !isDisconnected
      if (ctrl.disabled) {
        ctrl.saveActive = ctrl.active
        ctrl.active = undefined
        if (replacements) {
          delete replacements[ctrl.id]
        }
      } else {
        ctrl.active = ctrl.saveActive
        if (replacements) {
          replacements[ctrl.id] = ctrl.saveActive
        }
      }
    }
  })
}

export const onImageChange = (control, controlData) => {
  const networkDefault = getControlByID(controlData, 'networkType')
  if (networkDefault) {
    const { setActive } = networkDefault
    const version = getImageSetVersion(control)
    if (!version || versionGreater(version, 4, 14)) {
      // assume OCP 4.15+ if version not available
      networkDefault.type = 'text'
      networkDefault.active = 'OVNKubernetes'
      networkDefault.disabled = true
    } else {
      networkDefault.type = 'singleselect'
      networkDefault.disabled = false
      if (!version || versionGreater(version, 4, 11)) {
        setActive('OVNKubernetes')
      } else {
        setActive('OpenShiftSDN')
      }
    }
  }
}

export const reverseImageSet = (control, templateObject) => {
  const active = _.get(templateObject, getSourcePath('ClusterDeployment[0].spec.provisioning.imageSetRef.name'))
  if (active && !control.active) {
    control.active = active.$v
  }
  return control
}

export const reverseStorageClass = (control, templateObject) => {
  const active = _.get(
    templateObject,
    getSourcePath('HostedCluster[0].spec.etcd.managed.storage.persistentVolume.storageClassName')
  )
  if (active && !control.active) {
    control.active = active.$v
  }
  return control
}

const KUBEVIRT_MACHINE_STORAGE_CLASS_PATH =
  'spec.template.spec.virtualMachineTemplate.spec.dataVolumeTemplates[0].spec.storage.storageClassName'

const isHandlebarsOptions = (value) =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, 'hash')

/** Join name parts into a DNS-1123 label within the 63-character Kubernetes limit. */
export const toK8sDnsLabel = (...args) => {
  const values = isHandlebarsOptions(args[args.length - 1]) ? args.slice(0, -1) : args
  const parts = values.filter((part) => part != null && part !== '')
  const name = parts.join('-')
  if (name.length <= 63) {
    return name
  }
  // Keep a readable prefix and append an 8-char digest so distinct full names stay unique.
  const digest = sha256(name).slice(0, 8)
  const prefix = name.slice(0, 54).replace(/-+$/g, '')
  return `${prefix}-${digest}`
}

/** Emit a single-line double-quoted YAML scalar (newlines escaped). */
export const yamlDoubleQuoted = (...args) => {
  const values = isHandlebarsOptions(args[args.length - 1]) ? args.slice(0, -1) : args
  const value = values[0]
  if (value == null) {
    return '""'
  }
  return JSON.stringify(String(value).replace(/\s+$/u, ''))
}

const clusterNameFromTemplateObject = (templateObject) =>
  templateObject?.ManagedCluster?.[0]?.$raw?.metadata?.name || templateObject?.Cluster?.[0]?.$raw?.metadata?.name

const findKubeVirtMachineTemplate = (templateObject, expectedName) => {
  const templates = templateObject?.KubevirtMachineTemplate
  if (!expectedName || !Array.isArray(templates)) {
    return undefined
  }
  return templates.find((item) => item?.$raw?.metadata?.name === expectedName)
}

// Prefer OACP infrastructureRef, else exact <cluster>-controlplane (not a suffix —
// workers can be named *-controlplane and would falsely match endsWith).
const controlPlaneMachineTemplateName = (templateObject) => {
  const clusterName = clusterNameFromTemplateObject(templateObject)
  const infrastructureRefName =
    templateObject?.OpenshiftAssistedControlPlane?.[0]?.$raw?.spec?.machineTemplate?.infrastructureRef?.name
  return infrastructureRefName || (clusterName ? `${clusterName}-controlplane` : undefined)
}

const controlPlaneMachineTemplate = (templateObject) =>
  findKubeVirtMachineTemplate(templateObject, controlPlaneMachineTemplateName(templateObject))

const machineNetworks = (template) => {
  const networks = template?.$raw?.spec?.template?.spec?.virtualMachineTemplate?.spec?.template?.spec?.networks
  return Array.isArray(networks) ? networks : undefined
}

const assistedControlPlaneConfig = (templateObject) =>
  templateObject?.OpenshiftAssistedControlPlane?.[0]?.$raw?.spec?.config

const hasApiVips = (templateObject) => {
  const apiVIPs = assistedControlPlaneConfig(templateObject)?.apiVIPs
  return Array.isArray(apiVIPs) && apiVIPs.length > 0
}

/** Bridge when the install config lists API VIPs. There is no networkingMode key. */
export const reverseNetworkingMode = (control, templateObject) => {
  const next = hasApiVips(templateObject) ? 'bridge' : 'pod'
  if (control.active !== next) {
    control.active = next
  }
  return control
}

/** Pod mode follows the YAML flag. Bridge hides the switch and always emits false, so leave the switch alone. */
export const reverseEnableCCM = (control, templateObject) => {
  if (hasApiVips(templateObject)) {
    return control
  }
  const enabled = assistedControlPlaneConfig(templateObject)?.cloudControllerManager?.enabled
  if (typeof enabled === 'boolean' && control.active !== enabled) {
    control.active = enabled
  }
  return control
}

/** Primary Multus name from the control-plane machine template. */
export const reverseBridgeNetworkName = (control, templateObject) => {
  const networks = machineNetworks(controlPlaneMachineTemplate(templateObject))
  if (!networks) {
    return control
  }
  const networkName = networks.find((network) => network?.name === 'default')?.multus?.networkName
  if (networkName && networkName !== control.active) {
    control.active = networkName
  }
  return control
}

/** Secondary Multus name from the control-plane machine template. Clear it when that NIC is gone. */
export const reverseSecondaryNetworkName = (control, templateObject) => {
  const networks = machineNetworks(controlPlaneMachineTemplate(templateObject))
  if (!networks) {
    return control
  }
  const networkName = networks.find((network) => network?.name === 'secondary')?.multus?.networkName || ''
  if (control.active !== networkName) {
    control.active = networkName
  }
  return control
}

/** Reverse storage class from a CAPOA/CAPK KubevirtMachineTemplate (Standalone). */
export const reverseKubeVirtMachineStorageClass = (control, templateObject) => {
  const templates = templateObject?.KubevirtMachineTemplate
  if (!Array.isArray(templates) || templates.length === 0) {
    return control
  }

  let matchedTemplate
  const groupControls = control.groupControlData
  if (Array.isArray(groupControls)) {
    const workerGroupName = groupControls.find(({ id }) => id === 'workerGroupName')?.active
    const clusterName = clusterNameFromTemplateObject(templateObject)
    if (workerGroupName && clusterName) {
      // Match the exact name the template emits (including truncated+hashed labels).
      matchedTemplate = findKubeVirtMachineTemplate(templateObject, toK8sDnsLabel(clusterName, workerGroupName))
    }
  } else {
    matchedTemplate = controlPlaneMachineTemplate(templateObject)
  }

  if (!matchedTemplate) {
    return control
  }

  const active = getValue(
    { KubevirtMachineTemplate: [matchedTemplate] },
    `KubevirtMachineTemplate[0].${KUBEVIRT_MACHINE_STORAGE_CLASS_PATH}`
  )
  // Prefer a non-empty YAML value whenever it differs from the form (YAML edits).
  if (active && active !== control.active) {
    control.active = active
  }
  return control
}

export const clusterDetailsControlData = (t) => {
  return [
    {
      name: t('creation.ocp.name'),
      tooltip: t('tooltip.creation.ocp.name'),
      placeholder: t('creation.ocp.name.placeholder'),
      id: 'name',
      type: 'text',
      validation: {
        constraint: VALID_DNS_LABEL,
        notification: t('import.form.invalid.dns.label'),
        required: true,
      },
      reverse: 'ClusterDeployment[0].metadata.name',
    },
    {
      name: t('creation.ocp.clusterSet'),
      tooltip: t('tooltip.creation.ocp.clusterSet'),
      id: 'clusterSet',
      type: 'singleselect',
      placeholder: t('placeholder.creation.ocp.clusterSet'),
      validation: {
        required: false,
      },
      available: [],
    },
    {
      name: t('creation.ocp.baseDomain'),
      tooltip: t('tooltip.creation.ocp.baseDomain'),
      placeholder: t('placeholder.creation.ocp.baseDomain'),
      id: 'baseDomain',
      type: 'text',
      validation: VALIDATE_BASE_DNS_NAME_REQUIRED,
      tip: t(
        'All DNS records must be subdomains of this base and include the cluster name. This cannot be changed after cluster installation.'
      ),
    },
    {
      name: t('cluster.create.ocp.fips'),
      id: 'fips',
      type: 'checkbox',
      active: false,
      tip: t(
        'Use the Federal Information Processing Standards (FIPS) modules provided with Red Hat Enterprise Linux CoreOS instead of the default Kubernetes cryptography suite.'
      ),
    },
    {
      id: 'showSecrets',
      type: 'hidden',
      active: false,
    },
    {
      id: 'localHubName',
      type: 'hidden',
      active: 'local-cluster',
    },
  ]
}

export const clusterPoolDetailsControlData = (t) => {
  return [
    {
      name: t('creation.ocp.name'),
      tooltip: t('tooltip.creation.ocp.name'),
      placeholder: t('creation.ocp.name.placeholder'),
      id: 'name',
      type: 'text',
      validation: {
        constraint: VALID_DNS_LABEL,
        notification: t('import.form.invalid.dns.label'),
        required: true,
      },
      reverse: 'ClusterPool[0].metadata.name',
    },
    {
      name: t('creation.ocp.clusterSet'),
      tooltip: t('tooltip.creation.ocp.clusterSet'),
      id: 'clusterSet',
      type: 'singleselect',
      placeholder: t('placeholder.creation.ocp.clusterSet'),
      validation: {
        required: false,
      },
      available: [],
    },
    {
      name: t('creation.ocp.baseDomain'),
      tooltip: t('tooltip.creation.ocp.baseDomain'),
      placeholder: t('placeholder.creation.ocp.baseDomain'),
      id: 'baseDomain',
      type: 'text',
      validation: VALIDATE_BASE_DNS_NAME_REQUIRED,
      tip: t(
        'All DNS records must be subdomains of this base and include the cluster name. This cannot be changed after cluster installation.'
      ),
    },
    {
      name: t('cluster.create.ocp.fips'),
      id: 'fips',
      type: 'checkbox',
      active: false,
      tip: t(
        'Use the Federal Information Processing Standards (FIPS) modules provided with Red Hat Enterprise Linux CoreOS instead of the default Kubernetes cryptography suite.'
      ),
    },
  ]
}

export const networkingControlData = (t) => {
  return [
    ///////////////////////  networking  /////////////////////////////////////
    {
      id: 'networkInfo',
      type: 'title',
      info: t('Configure network access for your cluster. One network is created by default.'),
    },
    {
      id: 'networkType',
      name: t('creation.ocp.cluster.network.type'),
      tooltip: t('tooltip.creation.ocp.cluster.network.type'),
      type: 'singleselect',
      active: 'OVNKubernetes',
      available: ['OpenShiftSDN', 'OVNKubernetes'],
      validation: {
        notification: t('creation.ocp.cluster.valid.key'),
        required: true,
      },
    },
    {
      id: 'networks',
      type: 'group',
      prompts: {
        addPrompt: t('creation.ocp.cluster.add.network'),
        deletePrompt: t('creation.ocp.cluster.delete.network'),
      },
      controlData: [
        {
          id: 'networkGroup',
          type: 'section',
          collapsable: true,
          subtitle: numberedControlNameFunction((i18n, num) => i18n('creation.ocp.node.network.title', num)),
          info: t('creation.ocp.node.network.info'),
        },
        {
          id: 'clusterNetwork',
          type: 'text',
          name: t('creation.ocp.cluster.network'),
          tooltip: t('tooltip.creation.ocp.cluster.network'),
          placeholder: t('creation.ocp.cluster.network.placeholder'),
          active: '10.128.0.0/14',
          validation: getCIDRValidator(t),
        },
        {
          id: 'hostPrefix',
          type: 'text',
          name: t('creation.ocp.cluster.network.host.prefix'),
          tooltip: t('tooltip.creation.ocp.cluster.network.host.prefix'),
          placeholder: t('creation.ocp.cluster.network.host.prefix.placeholder'),
          active: '23',
          validation: getNumericValidator(t),
        },
        {
          id: 'serviceNetwork',
          type: 'text',
          name: t('creation.ocp.service.network'),
          tooltip: t('tooltip.creation.ocp.service.network'),
          placeholder: t('creation.ocp.service.network.placeholder'),
          active: '172.30.0.0/16',
          validation: getCIDRValidator(t),
        },
        {
          id: 'machineCIDR',
          type: 'text',
          name: t('creation.ocp.machine.cidr'),
          tooltip: t('tooltip.creation.ocp.machine.cidr'),
          placeholder: t('creation.ocp.machine.cidr.placeholder'),
          active: '10.0.0.0/16',
          validation: getCIDRValidator(t),
        },
      ],
    },
  ]
}

export const proxyControlData = (t) => {
  return [
    {
      id: 'proxyStep',
      type: 'step',
      title: t('Proxy'),
    },
    {
      id: 'proxyInfo',
      type: 'title',
      info: t(
        'Production environments can deny direct access to the Internet and instead have an HTTP or HTTPS proxy available. You can configure a new OpenShift Container Platform cluster to use a proxy by configuring the proxy settings.'
      ),
    },
    {
      name: t('Use proxy'),
      id: 'hasProxy',
      type: 'checkbox',
      active: false,
      onSelect: onChangeProxy,
    },
    {
      id: 'httpProxy',
      type: 'text',
      name: t('HTTP proxy'),
      disabled: true,
      tip: t('Requires this format: http://<username>:<pswd>@<ip>:<port>'),
      validation: getURLValidator(t),
    },
    {
      id: 'httpsProxy',
      type: 'text',
      name: t('HTTPS proxy'),
      tip: t('Requires this format: https://<username>:<pswd>@<ip>:<port>'),
      disabled: true,
      validation: getURLValidator(t),
    },
    {
      active: [],
      id: 'noProxy',
      type: 'values',
      name: t('No proxy'),
      disabled: true,
      tip: t('noProxyTip'),
      validation: getNoProxyValidator(t),
    },
    {
      id: 'additionalTrustBundle',
      type: 'textarea',
      name: t('Additional trust bundle'),
      disabled: true,
      placeholder: '-----BEGIN CERTIFICATE-----\n<MY_TRUSTED_CA_CERT>\n-----END CERTIFICATE-----',
    },
  ]
}

// ACM-39253: automation Secrets are created in the cluster's namespace. Hosted Control Plane
// clusters (e.g. OpenShift Virtualization) share a namespace, so the Secret name is differentiated
// by cluster name to avoid collisions. Hive clusters use a namespace per cluster (namespace ===
// name) and keep the undifferentiated name expected by the Update/Remove automation actions.
export const secretName = (curation, name, namespace) =>
  name && namespace && name !== namespace ? `toweraccess-${curation}-${name}` : `toweraccess-${curation}`

// Render-time rewrite of the ClusterCurator spec YAML so each towerAuthSecret matches the current,
// live cluster name (ACM-39253). Derived from the same name/namespace as the Secret name so the
// reference and the Secret can never drift, even as the cluster name changes in the editor.
export const differentiateCuratorSecrets = (specYaml, name, namespace) => {
  if (!specYaml) {
    return specYaml
  }
  const parsed = jsYaml.load(specYaml)
  const curations = ['install', 'upgrade', 'scale', 'destroy']
  curations.forEach((curation) => {
    if (parsed?.spec?.[curation]?.towerAuthSecret) {
      parsed.spec[curation].towerAuthSecret = secretName(curation, name, namespace)
    }
  })
  return jsYaml.dump(parsed)
}

export const onChangeAutomationTemplate = (control, controlData, isAI) => {
  const clusterCuratorSpec = getControlByID(controlData, 'clusterCuratorSpec')
  const reconcilePause = getControlByID(controlData, 'reconcilePause')
  // TODO: include namespace in key
  const clusterCuratorTemplate = control.availableData.find((cc) => cc.metadata.name === control.active)
  const curations = getControlByID(controlData, 'supportedCurations')?.active
  if (control.active && clusterCuratorTemplate) {
    const clusterCurator = _.cloneDeep(clusterCuratorTemplate)
    if (!isAI && (clusterCurator.spec?.install?.prehook?.length || clusterCurator.spec?.install?.posthook?.length)) {
      clusterCurator.spec.desiredCuration = 'install'
    }
    if (clusterCurator.spec?.install?.prehook?.length) {
      reconcilePause.active = 'true'
    }
    curations.forEach((curation) => {
      if (clusterCurator?.spec?.[curation]?.towerAuthSecret) {
        // Create copies of each Ansible secret
        const secretControl = getControlByID(controlData, `toweraccess-${curation}`)
        const matchingSecret = control.availableSecrets.find(
          (s) =>
            s.metadata.name === clusterCurator.spec[curation].towerAuthSecret &&
            s.metadata.namespace === clusterCuratorTemplate.metadata.namespace
        )
        secretControl.active = _.cloneDeep(matchingSecret)
        clusterCurator.spec[curation].towerAuthSecret = `toweraccess-${curation}`
      }
    })
    clusterCuratorSpec.active = jsYaml.dump({ spec: clusterCurator.spec })
  } else {
    // Clear Ansible secrets
    curations.forEach((curation) => {
      const secretControl = getControlByID(controlData, `toweraccess-${curation}`)
      secretControl.active = ''
    })
    clusterCuratorSpec.active = ''
    reconcilePause.active = ''
  }
}

const reverseClusterCuratorSpec = (control, templateObject) => {
  // preserve user modifications to ClusterCurator if valid YAML
  const active = getValue(templateObject, 'ClusterCurator[0].spec')
  if (active) {
    control.active = jsYaml.dump({ spec: active })
  }
}

export const automationControlData = (t, isAI) => {
  return [
    ///////////////////////  automation  /////////////////////////////////////
    {
      id: 'automationStep',
      type: 'step',
      title: t('template.clusterCreate.title'),
    },
    {
      id: 'chooseTemplate',
      type: 'title',
      info: t('template.clusterCreate.info'),
    },
    {
      type: 'custom',
      id: 'automationProviderHint',
      component: <AutomationProviderHint component="hint" className="creation-view-controls-hint" />,
    },
    {
      name: t('template.clusterCreate.name'),
      id: 'templateName',
      type: 'singleselect',
      tooltip: t('template.clusterCreate.tooltip'),
      placeholder: t('template.clusterCreate.select.placeholder'),
      onSelect: (control, controlData) => onChangeAutomationTemplate(control, controlData, isAI),
      validation: {
        required: false,
      },
      prompts: createAutomationTemplate(t),
    },
    {
      type: 'custom',
      id: 'curatorLinkOut',
      component: <TemplateLinkOutControl />,
    },
    {
      type: 'custom',
      id: 'curatorSummary',
      component: <TemplateSummaryControl />,
    },
    {
      id: 'clusterCuratorSpec',
      type: 'hidden',
      active: '',
      reverse: reverseClusterCuratorSpec,
    },
    {
      id: 'supportedCurations',
      type: 'values',
      hidden: true,
      active: [],
    },
    {
      id: 'toweraccess-install',
      type: 'hidden',
      active: '',
    },
    {
      id: 'toweraccess-upgrade',
      type: 'hidden',
      active: '',
    },
    {
      id: 'toweraccess-scale',
      type: 'hidden',
      active: '',
    },
    {
      id: 'toweraccess-destroy',
      type: 'hidden',
      active: '',
    },
    {
      active: '',
      id: 'reconcilePause',
      type: 'hidden',
    },
  ]
}

export const architectureData = (t) => {
  return [
    {
      name: t('CPU architecture'),
      placeholder: t('Enter CPU architecture'),
      tooltip: t('tooltip.architecture'),
      id: 'architecture',
      type: 'singleselect',
      available: ['amd64', 'arm64', 's390x', 'ppc64le'],
      cacheUserValueKey: 'create.cluster.architecture',
    },
  ]
}

export const getName = ({ data }) =>
  data.root.ai?.name ?? data.root.hypershift?.name ?? data.root.clusterName ?? data.root.name

export const getNamespace = ({ data }) =>
  data.root.ai?.name ?? data.root.hypershift?.name ?? data.root.namespace ?? data.root.clusterName ?? data.root.name

const versionRegex = /([\d]{1,5})\.([\d]{1,5})\.([\d]{1,5})/
function versionGreater(version, x, y) {
  const matches = version?.match(versionRegex)
  if (matches) {
    const major = Number.parseInt(matches[1], 10)
    const minor = Number.parseInt(matches[2], 10)
    return major > x || (major === x && minor > y)
  }
  return false
}

const getImageSetVersion = (control) => {
  return control?.active ? control?.availableMap?.[control.active]?.replacements?.releaseImageVersion : undefined
}

export const isHidden_SNO_FF = (control, controlData) => {
  const singleNodeFeatureFlag = getControlByID(controlData, 'singleNodeFeatureFlag')
  if (singleNodeFeatureFlag && singleNodeFeatureFlag.active) {
    const version = getImageSetVersion(getControlByID(controlData, 'imageSet'))
    if (version) {
      return !versionGreater(version, 4, 7)
    } else {
      return false // assume OCP version is 4.8 or higher if version cannot be found
    }
  }
  return true // always hidden unless the feature flag is enabled
}

export const isHidden_lt_OCP47 = (control, controlData) => {
  const version = getImageSetVersion(getControlByID(controlData, 'imageSet'))
  if (version) {
    return !versionGreater(version, 4, 6)
  }
  return false // assume OCP version is 4.7 or higher
}

export const isHidden_SNO = (control, controlData) => {
  const singleNode = getControlByID(controlData, 'singleNode')
  return singleNode && singleNode.active && !isHidden_SNO_FF(control, controlData)
}

export const onChangeSNO = (control, controlData) => {
  const groupDataArray = getControlByID(controlData, 'workerPools').active
  groupDataArray.forEach((group) => {
    var computeNodeCount = group.find(({ id }) => id === 'computeNodeCount')
    if (!control.active) {
      if (computeNodeCount) {
        computeNodeCount.active = '3'
      }
    }
  })
}

export const addSnoText = (controlData, t) => {
  const masterPool = controlData.find((object) => object.id == 'masterPool')
  const poolControlData = masterPool.controlData.find((object) => object.id == 'masterPool')
  poolControlData.info = t('creation.ocp.node.controlplane.pool.info.sno_enabled')
}

export const arrayItemHasKey = (options, key) => {
  return options && options.some((o) => o[key])
}

export const append = (...args) => Array.prototype.slice.call(args, 0, -1).join('')

export const appendKlusterletAddonConfig = (includeKlusterletAddonConfig, controlData) => {
  const klusterletAddonConfigIdx = controlData.findIndex((control) => control.id === 'includeKlusterletAddonConfig')
  if (klusterletAddonConfigIdx > -1) {
    controlData[klusterletAddonConfigIdx].active = includeKlusterletAddonConfig
    return
  }
  controlData.push({
    id: 'includeKlusterletAddonConfig',
    type: 'hidden',
    active: includeKlusterletAddonConfig,
  })
}

export const appendWarning = (warning, controlData) => {
  const warningIdx = controlData.findIndex((control) => control.id === 'warning')
  if (warningIdx > -1) {
    controlData[warningIdx].active = warning
  }
  controlData.push({
    id: 'warning',
    type: 'custom',
    component: warning,
  })
}

export const disabledForFirstInGroup = (control) => {
  return control.grpNum === 0
}

const createNewMultiTextControlData = (ctrl) => ({
  id: ctrl.controlData[0].id,
  type: 'multitextMember',
  active: '',
  validation: ctrl.validation,
})

const resetMultitextControlData = (ctrl) => {
  ctrl.controlData = [createNewMultiTextControlData(ctrl)]
}

const updateMultitextControlData = (ctrl, entriesArray) => {
  const controlDataLength = ctrl.controlData.length
  const entriesArrayLength = entriesArray.length

  if (entriesArrayLength > controlDataLength) {
    for (let i = controlDataLength; i < entriesArrayLength; i++) {
      ctrl.controlData.push(createNewMultiTextControlData(ctrl))
    }
  } else if (entriesArrayLength === 0) {
    ctrl.controlData = [createNewMultiTextControlData(ctrl)]
  } else if (entriesArrayLength < controlDataLength) {
    ctrl.controlData.splice(0, controlDataLength - entriesArrayLength)
  }
}

export const reverseMultitext = (valuePath) => (ctrl, path) => {
  const multitextVal = _.get(path, getSourcePath(`unknown[0].${valuePath}`))

  if (multitextVal && multitextVal?.['$v']?.length) {
    const multitextArray = multitextVal['$v'].map((object) => {
      const value = object['$v']
      return typeof value === 'string' ? value : ''
    })

    updateMultitextControlData(ctrl, multitextArray)
    ctrl.active.multitextEntries = multitextArray

    multitextArray.forEach((entry, index) => {
      if (ctrl.controlData?.[index]) {
        ctrl.controlData[index].active = entry
      }
    })
  } else if (ctrl.controlData.length > 1 && multitextVal) {
    resetMultitextControlData(ctrl)
    ctrl.active.multitextEntries = ['']
  }
}

export const updateDefaultPodNetwork = (_nameControl, globalControl) => {
  const nodepools = globalControl.find(({ id: idCtrl }) => idCtrl === 'nodepools')
  if (nodepools) {
    const activeNodePools = nodepools?.active || []

    activeNodePools.forEach((nodepool) => {
      const additionalNetworks = nodepool.find(({ id }) => id === 'additionalNetworks')
      const attachDefaultNetwork = nodepool.find(({ id }) => id === 'attachDefaultNetwork')

      if (additionalNetworks && attachDefaultNetwork) {
        // check if there are any networks
        const hasNetworks = additionalNetworks.active?.multitextEntries?.some((entry) => entry.trim() !== '') || false

        if (hasNetworks) {
          // if networks exist, enable checkbox
          attachDefaultNetwork.disabled = false
        } else {
          // if no networks, force it to be checked and disabled
          attachDefaultNetwork.disabled = true
          attachDefaultNetwork.active = true
        }
      }
    })
  }
}
