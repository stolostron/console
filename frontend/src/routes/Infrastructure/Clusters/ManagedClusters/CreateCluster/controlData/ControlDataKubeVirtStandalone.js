/* Copyright Contributors to the Open Cluster Management project */
import { Alert, Stack, StackItem } from '@patternfly/react-core'
import { ExternalLinkAltIcon } from '@patternfly/react-icons'
import { CreateCredentialModal } from '../../../../../../components/CreateCredentialModal'
import {
  getCIDRValidator,
  getIPValidator,
  getNumericGTValidator,
  getNumericValidator,
  VALIDATE_BASE_DNS_NAME_REQUIRED,
  VALID_DNS_LABEL,
} from '../../../../../../components/TemplateEditor'
import { AcmButton } from '../../../../../../ui-components'
import { getControlByID } from '../../../../../../lib/temptifly-utils'
import { useOperatorCatalog } from '../../../../../../lib/operator-catalog-utils'
import {
  appendWarning,
  getSimplifiedImageName,
  LOAD_ETCD_CLASSES,
  loadNetworkAttachments,
  LOAD_OCP_IMAGES,
  numberedControlNameFunction,
  onChangeConnection,
  reverseBridgeNetworkName,
  reverseEnableCCM,
  reverseImageSet,
  reverseKubeVirtMachineStorageClass,
  reverseNetworkingMode,
  reverseSecondaryNetworkName,
} from './ControlDataHelpers'
import {
  ControlPlaneSizeSummaryView,
  EmptyWorkerGroupsMessage,
  formatControlPlaneSizeSummary,
  formatWorkerGroupSizeSummary,
  StandaloneResourceSummary,
  WorkerGroupSizeSummaryView,
} from './StandaloneResourceSummary'
import PullSecretField, {
  CREDENTIAL_PULL_SECRET_NAME,
  pullSecretError,
  pullSecretSummary,
  syncCredentialPullSecret,
} from './PullSecretField'

const WORKER_GROUP_DNS_LABEL = new RegExp(VALID_DNS_LABEL)
const INVALID_DNS_LABEL = 'import.form.invalid.dns.label'
const WORKER_GROUPS_LABEL = 'Worker groups'
const RESERVED_WORKER_GROUP_NAME = 'controlplane'

const getWorkerGroupNameFromRow = (row = []) => {
  const name = row.find(({ id }) => id === 'workerGroupName')?.active
  return typeof name === 'string' && name.length > 0 ? name : undefined
}

const nextUniqueWorkerIndexedName = (existingNames = []) => {
  let index = 2
  while (existingNames.includes(`worker-${index}`)) {
    index += 1
  }
  return `worker-${index}`
}

const pickUniqueWorkerGroupName = (preferred, existingNames = []) =>
  existingNames.includes(preferred) ? nextUniqueWorkerIndexedName(existingNames) : preferred

const INFRA_KUBECONFIG_REQUIRED =
  'This credential needs a kubeconfig to use load balancer integration or persistent storage.'

const credentialHasKubeconfig = (controlData = []) => {
  const connection = getControlByID(controlData, 'connection')
  const kubeconfig = connection?.availableMap?.[connection.active]?.replacements?.kubeconfig
  return typeof kubeconfig === 'string' && kubeconfig.length > 0
}

/**
 * Assisted-service rejects single node with bridge networking.
 * Set this to true when that combination is accepted. No other change is required.
 */
export const SNO_BRIDGE_SUPPORTED = false

const NOT_SUPPORTED = 'Not supported'
const SNO_BRIDGE_UNSUPPORTED = 'Single node with bridge networking is not supported.'

const setCardChoiceAvailability = (choice, available, t) => {
  if (!choice) {
    return
  }
  if (choice.defaultText === undefined) {
    choice.defaultText = choice.text
  }
  if (available) {
    delete choice.disabled
    delete choice.tooltip
    choice.text = choice.defaultText
    return
  }
  choice.disabled = true
  choice.tooltip = t(NOT_SUPPORTED)
  choice.text = t(NOT_SUPPORTED)
}

/** Disable the card that cannot combine with the current selection while SNO_BRIDGE_SUPPORTED is false. */
export const syncSnoBridgeAvailability = (
  controlData = [],
  supported = SNO_BRIDGE_SUPPORTED,
  t = (message) => message
) => {
  const topology = getControlByID(controlData, 'controlPlaneTopology')
  const networking = getControlByID(controlData, 'networkingMode')
  const singleNode = topology?.active === 'sno'
  const bridge = getNetworkingMode(controlData) === 'bridge'
  // An already selected unsupported pair stays clickable so the user can change one side.
  const unsupportedPair = !supported && singleNode && bridge
  setCardChoiceAvailability(networking?.availableMap?.bridge, supported || !singleNode || unsupportedPair, t)
  setCardChoiceAvailability(topology?.availableMap?.sno, supported || !bridge || unsupportedPair, t)
}

/** Keep the unsupported-pair error on both cards. Clearing one side clears that message only. */
const syncSnoBridgeException = (controlData = [], t = (message) => message) => {
  const unsupported =
    !SNO_BRIDGE_SUPPORTED &&
    getControlByID(controlData, 'controlPlaneTopology')?.active === 'sno' &&
    getNetworkingMode(controlData) === 'bridge'
  const message = unsupported ? t(SNO_BRIDGE_UNSUPPORTED) : null
  for (const id of ['networkingMode', 'controlPlaneTopology']) {
    const control = getControlByID(controlData, id)
    if (!control) {
      continue
    }
    if (message) {
      control.exception = message
    } else if (control.exception === t(SNO_BRIDGE_UNSUPPORTED)) {
      control.exception = null
    }
  }
}

/**
 * Persistent storage needs the infrastructure kubeconfig.
 * Pod networking also needs it when the load balancer is on. Bridge leaves the load balancer off.
 */
const infraFeaturesNeedKubeconfig = (mode, controlData = []) => {
  if (getControlByID(controlData, 'enableCSI')?.active) {
    return true
  }
  if (mode === 'bridge') {
    return false
  }
  return Boolean(getControlByID(controlData, 'enableCCM')?.active)
}

const getUniqueWorkerGroupNameValidator = (t) => ({
  required: true,
  contextTester: (active, controls) => {
    if (!WORKER_GROUP_DNS_LABEL.test(active || '')) {
      return t(INVALID_DNS_LABEL)
    }
    // Reserved: control-plane MachineTemplate is named <cluster>-controlplane.
    if (active === RESERVED_WORKER_GROUP_NAME) {
      return t('Worker group name "controlplane" is reserved.')
    }
    const workerGroups = getControlByID(controls, 'workerGroups')
    const names = (workerGroups?.active || []).map(getWorkerGroupNameFromRow).filter(Boolean)
    if (names.filter((name) => name === active).length > 1) {
      return t('Worker group name "{{name}}" must be unique.', { name: active })
    }
    return undefined
  },
})

const OperatorAlert = ({ localCluster, t }) => {
  const { buildSearchUrl } = useOperatorCatalog()

  return (
    <Alert isInline variant={'danger'} title={t('Operator required')}>
      <Stack hasGutter>
        <StackItem>
          {t(
            'OpenShift Virtualization operator is required to create a cluster when not using external infrastructure.'
          )}
        </StackItem>
        <StackItem>
          <AcmButton
            variant="link"
            component="a"
            isInline
            href={
              localCluster?.consoleURL ? `${localCluster.consoleURL}${buildSearchUrl('Openshift Virtualization')}` : ''
            }
            target="_blank"
            icon={<ExternalLinkAltIcon />}
            iconPosition="right"
          >
            {t('Install operator')}
          </AcmButton>
        </StackItem>
      </Stack>
    </Alert>
  )
}

const setControlActive = (control, value) => {
  if (!control) {
    return
  }
  if (control.setActive) {
    control.setActive(value)
  } else {
    control.active = value
  }
}

const WORKER_PRESETS = [
  { name: 'compute', replicas: '2', memory: '8' },
  { name: 'memory-optimized', replicas: '1', memory: '32' },
]

const generatedGoldenPvcName = (majorMinor) => (majorMinor ? `rhcos-golden-${majorMinor}` : '')

const onStandaloneImageChange = (control, controls) => {
  const version = control?.availableMap?.[control.active]?.replacements?.releaseImageVersion
  const distributionVersion = getControlByID(controls, 'distributionVersion')
  const ocpMajorMinor = getControlByID(controls, 'ocpMajorMinor')
  const goldenImagePvc = getControlByID(controls, 'goldenImagePvc')
  // Retain last generated default so a later version select can still recognize a stale PVC
  // after ocpMajorMinor was cleared (instead of treating the generated name as customized).
  const previousDefaultPvc = generatedGoldenPvcName(ocpMajorMinor?.active) || goldenImagePvc?.lastGeneratedDefault || ''
  if (!version) {
    if (goldenImagePvc && previousDefaultPvc && goldenImagePvc.active === previousDefaultPvc) {
      setControlActive(goldenImagePvc, '')
    }
    setControlActive(distributionVersion, '')
    setControlActive(ocpMajorMinor, '')
    return
  }
  const currentPvc = String(goldenImagePvc?.active || '')
  const shouldUpdatePvc = !currentPvc || currentPvc === previousDefaultPvc

  setControlActive(distributionVersion, version)
  const majorMinor = version.split('.').slice(0, 2).join('.')
  setControlActive(ocpMajorMinor, majorMinor)
  // Keep auto-generated defaults in sync; preserve user-customized PVC names.
  if (goldenImagePvc && shouldUpdatePvc) {
    const nextDefaultPvc = generatedGoldenPvcName(majorMinor)
    setControlActive(goldenImagePvc, nextDefaultPvc)
    goldenImagePvc.lastGeneratedDefault = nextDefaultPvc
  }
}

const BRIDGE_FIELD_IDS = ['bridgeNetworkName', 'apiVIP', 'ingressVIP', 'machineNetworkCidr']

const getNetworkingMode = (controlData) => {
  const active = getControlByID(controlData, 'networkingMode')?.active
  return (Array.isArray(active) ? active[0] : active) || 'pod'
}

const clusterDnsHost = (controlData, record) => {
  const clusterName = getControlByID(controlData, 'clusterName')?.active || '<name>'
  const baseDomain = getControlByID(controlData, 'baseDomain')?.active || '<base domain>'
  const prefix = record === 'ingress' ? '*.apps' : 'api'
  return `${prefix}.${clusterName}.${baseDomain}`
}

const getIntegerRangeValidator = (t, min, max, message) => ({
  required: true,
  tester: {
    test: (value) => {
      if (!/^\d+$/.test(String(value ?? ''))) {
        return false
      }
      const parsed = Number.parseInt(value, 10)
      return parsed >= min && parsed <= max
    },
  },
  notification: t(message),
})

// OpenShift Multus namespace isolation. 4.8 and later allow these namespaces from any VM namespace.
const MULTUS_GLOBAL_NAMESPACES = ['default', 'openshift-multus', 'openshift-sriov-network-operator']
const MULTUS_GLOBAL_NAMESPACES_BEFORE_4_8 = ['default']
const NETWORK_NAMESPACE_MESSAGE = 'Select a network in the virtual machine namespace or a cluster global namespace.'

const virtualMachineNamespace = (controlData) => {
  const connection = getControlByID(controlData, 'connection')
  const external = connection?.availableMap?.[connection.active]?.replacements?.externalInfraNamespace
  if (typeof external === 'string' && external.trim()) {
    return external.trim()
  }
  const namespace = getControlByID(controlData, 'namespace')?.active
  return typeof namespace === 'string' ? namespace.trim() : ''
}

const multusGlobalNamespaces = (controlData) => {
  const version = String(getControlByID(controlData, 'distributionVersion')?.active || '')
  const match = /^(\d+)\.(\d+)/.exec(version)
  if (!match) {
    return MULTUS_GLOBAL_NAMESPACES
  }
  const major = Number(match[1])
  const minor = Number(match[2])
  if (major < 4 || (major === 4 && minor < 8)) {
    return MULTUS_GLOBAL_NAMESPACES_BEFORE_4_8
  }
  return MULTUS_GLOBAL_NAMESPACES
}

/** namespace/name must be the VM namespace or a global one. Callers qualify bare names first. */
const networkNamespaceAllowed = (active, controlData) => {
  const value = String(active ?? '')
  const slash = value.indexOf('/')
  if (slash === -1) {
    return true
  }
  const selectedNamespace = value.slice(0, slash)
  if (!selectedNamespace) {
    return false
  }
  if (selectedNamespace === virtualMachineNamespace(controlData)) {
    return true
  }
  return multusGlobalNamespaces(controlData).includes(selectedNamespace)
}

/** Bare names are networks in the VM namespace. namespace/name is left as written. */
const resolvedNetworkName = (active, controlData) => {
  const value = String(active ?? '')
  if (!value || value.includes('/')) {
    return value
  }
  const namespace = virtualMachineNamespace(controlData)
  return namespace ? `${namespace}/${value}` : value
}

const selectedNetworkValidator = (controlId, message) => ({
  required: true,
  contextTester: (active, controlData, _templateObjectMap, i18n) => {
    const control = getControlByID(controlData, controlId)
    const selected = resolvedNetworkName(active, controlData)
    if (!control?.available?.includes(selected)) {
      return i18n(message)
    }
    if (!networkNamespaceAllowed(selected, controlData)) {
      return i18n(NETWORK_NAMESPACE_MESSAGE)
    }
    return undefined
  },
})

const isBridgeFieldHidden = (_control, controlData) => getNetworkingMode(controlData) !== 'bridge'
const isPodOnlyFieldHidden = (_control, controlData) => getNetworkingMode(controlData) !== 'pod'
const isBridgeMode = (_control, controlData) => getNetworkingMode(controlData) === 'bridge'

const clearBridgeFieldExceptions = (_control, controlData) => {
  if (getNetworkingMode(controlData) === 'bridge') {
    return
  }
  BRIDGE_FIELD_IDS.forEach((id) => {
    const field = getControlByID(controlData, id)
    if (field) {
      field.exception = null
    }
  })
}

// getIPValidator subnet checks walk a group. Point that group at the sibling CIDR.
// Sentinel id must not collide with a real control id on this wizard.
const BRIDGE_NETWORK_GROUP_ID = '__bridgeNetworkGroup'

const getBridgeVipValidator = (otherId) => {
  const ipValidator = getIPValidator({
    subnet: { controlID: 'machineNetworkCidr', groupID: BRIDGE_NETWORK_GROUP_ID },
    differentFrom: [otherId],
  })
  return {
    required: true,
    contextTester: (active, controlData, templateObjectMap, i18n) => {
      const cidrControl = getControlByID(controlData, 'machineNetworkCidr')
      return ipValidator.contextTester(
        active,
        controlData.concat({
          id: BRIDGE_NETWORK_GROUP_ID,
          active: [[{ id: 'machineNetworkCidr', name: cidrControl?.name, active: cidrControl?.active }]],
        }),
        templateObjectMap,
        i18n
      )
    },
  }
}

const onControlPlaneTopologySelect = (control, controls) => {
  const topology = control.active
  const replicas = getControlByID(controls, 'controlPlaneReplicas')
  const mastersSchedulable = getControlByID(controls, 'mastersSchedulable')
  const workerGroups = getControlByID(controls, 'workerGroups')
  if (topology === 'sno') {
    setControlActive(replicas, '1')
    setControlActive(mastersSchedulable, true)
    // Assisted treats one control plane as single-node and rejects any workers.
    // Keep the groups so switching back to highly available restores them.
    if (workerGroups?.active?.length) {
      workerGroups.stashedActive = workerGroups.active
    }
    setControlActive(workerGroups, [])
  } else {
    setControlActive(replicas, '3')
    if (workerGroups?.stashedActive && !workerGroups.active?.length) {
      setControlActive(workerGroups, workerGroups.stashedActive)
      delete workerGroups.stashedActive
    }
  }
}

const createVmSizeControl = (t) => {
  return ({ id, name, tooltip, initial, formRow, min = 1 }) => ({
    name: t(name),
    tooltip: tooltip ? t(tooltip) : undefined,
    id,
    type: 'number',
    variant: 'plain',
    formRow,
    initial,
    // getNumericGTValidator is exclusive (> gt); pass min - 1 for an inclusive minimum.
    validation: getNumericGTValidator(t, min - 1),
    omitFromReview: true,
  })
}

const createStorageClassControl = (t) => {
  return ({ id, name, tooltip, info, formRow }) => ({
    id,
    name: t(name),
    ...(tooltip ? { tooltip: t(tooltip) } : {}),
    ...(info ? { info: t(info) } : {}),
    type: 'combobox',
    formRow,
    placeholder: t('Select a storage class'),
    fetchAvailable: LOAD_ETCD_CLASSES(t),
    validation: { notification: t('Select a storage class'), required: true },
    reverse: reverseKubeVirtMachineStorageClass,
    rankStorageClasses: true,
    omitFromReview: true,
  })
}

const createClusterSetControl = (t, required) => ({
  name: t('creation.ocp.clusterSet'),
  tooltip: t('tooltip.creation.ocp.clusterSet'),
  id: 'clusterSet',
  type: 'singleselect',
  placeholder: t('placeholder.creation.ocp.clusterSet'),
  validation: {
    required,
  },
  available: [],
})

const getClusterDetailsControls = (
  t,
  handleModalToggle,
  localCluster,
  includeKlusterletAddonConfig,
  mustJoinClusterSet = false
) => [
  {
    id: 'kubevirtStandaloneDetailStep',
    type: 'step',
    title: t('Cluster details'),
    description: t('Enter basic cluster information and select the credentials needed to create it.'),
    validateRequiredFields: true,
  },
  {
    id: 'infrastructure',
    name: t('Infrastructure'),
    active: t('OpenShift Virtualization'),
    type: 'reviewinfo',
  },
  {
    id: 'controlplane',
    name: t('Control plane type'),
    active: t('Standalone'),
    type: 'reviewinfo',
  },
  {
    name: '',
    id: 'kubevirt-operator-alert',
    type: 'custom',
    hidden: false,
    component: <OperatorAlert localCluster={localCluster} t={t} />,
  },
  {
    name: '',
    id: 'capoa-preview-alert',
    type: 'custom',
    component: (
      <Alert isInline variant="info" title={t('Technology preview')}>
        {t(
          'Standalone OpenShift on OpenShift Virtualization uses Cluster API (CAPOA and CAPK). ' +
            'Choose pod or bridge networking. Load balancer integration and persistent storage are configured under Networking and services.'
        )}
      </Alert>
    ),
  },
  {
    name: t('Infrastructure credential'),
    tooltip: t(
      'Select an existing infrastructure credential. The wizard writes a secret named infra-cluster-credentials from the kubeconfig on that credential. ' +
        'The credential also contains the pull secret; an SSH key is optional.'
    ),
    id: 'connection',
    type: 'singleselect',
    placeholder: t('creation.ocp.cloud.select.connection'),
    providerId: 'kubevirt',
    validation: {
      notification: t('creation.ocp.cluster.must.select.connection'),
      required: true,
    },
    available: [],
    footer: <CreateCredentialModal handleModalToggle={handleModalToggle} />,
    onSelect: (control, controlData) => {
      onChangeConnection(control, controlData)
      syncCredentialPullSecret(controlData, t)
    },
    hasReplacements: true,
  },
  {
    id: 'showSecrets',
    type: 'hidden',
    active: true,
  },
  {
    id: 'includeKlusterletAddonConfig',
    type: 'hidden',
    active: includeKlusterletAddonConfig,
  },
  {
    name: t('creation.ocp.name'),
    tooltip: t('A unique name is suggested. Change it to match your naming conventions.'),
    placeholder: t('creation.ocp.name.placeholder'),
    id: 'clusterName',
    type: 'text',
    validation: {
      constraint: VALID_DNS_LABEL,
      notification: t(INVALID_DNS_LABEL),
      required: true,
    },
    onSelect: (control, controls) => {
      const ns = getControlByID(controls, 'namespace')
      if (ns && (!ns.active || ns.active === ns.lastClusterName)) {
        if (ns.setActive) {
          ns.setActive(control.active)
        } else {
          ns.active = control.active
        }
        ns.lastClusterName = control.active
      }
    },
  },
  {
    name: t('Cluster namespace'),
    tooltip: t(
      'Kubernetes namespace on the infrastructure cluster where CAPOA and CAPK resources for this standalone cluster are created. Defaults to the cluster name.'
    ),
    id: 'namespace',
    type: 'text',
    validation: {
      constraint: VALID_DNS_LABEL,
      notification: t(INVALID_DNS_LABEL),
      required: true,
    },
  },
  {
    name: t('cluster.create.ocp.image'),
    tooltip: t('tooltip.cluster.create.ocp.image'),
    id: 'releaseImage',
    type: 'combobox',
    simplified: getSimplifiedImageName,
    placeholder: t('creation.ocp.cloud.select.ocp.image'),
    fetchAvailable: LOAD_OCP_IMAGES('kubevirt', t),
    validation: {
      notification: t('creation.ocp.cluster.must.select.ocp.image'),
      required: true,
    },
    onSelect: onStandaloneImageChange,
    reverse: reverseImageSet,
  },
  {
    id: 'distributionVersion',
    type: 'hidden',
    active: '',
    validation: {
      notification: t('creation.ocp.cluster.must.select.ocp.image'),
      required: true,
    },
  },
  {
    id: 'ocpMajorMinor',
    type: 'hidden',
    active: '',
  },
  {
    name: '',
    id: 'golden-image-alert',
    type: 'custom',
    component: (
      <Alert isInline variant="info" title={t('RHCOS golden image required')}>
        {t(
          'Before create, ensure a PVC with this name exists in the infrastructure namespace where virtual machines are created ' +
            '(the cluster namespace, or the credential external infrastructure namespace). CAPK clones it for each root disk.'
        )}
      </Alert>
    ),
  },
  {
    name: t('RHCOS golden image PVC'),
    tooltip: t(
      'Existing PVC on the infrastructure cluster that CAPK clones for VM root disks. Defaults to rhcos-golden-<major.minor> from the selected OpenShift image.'
    ),
    id: 'goldenImagePvc',
    type: 'text',
    active: '',
    placeholder: t('rhcos-golden-4.19'),
    validation: {
      required: true,
      notification: t('Enter the name of an existing RHCOS golden image PVC'),
    },
  },
  {
    name: t('creation.ocp.baseDomain'),
    tooltip: t(
      'All DNS records must be subdomains of this base and include the cluster name. This cannot be changed after cluster installation.'
    ),
    placeholder: t('placeholder.creation.ocp.baseDomain'),
    id: 'baseDomain',
    type: 'text',
    validation: VALIDATE_BASE_DNS_NAME_REQUIRED,
  },
  {
    name: t('Pull secret'),
    id: 'pullSecret',
    type: 'custom',
    active: '',
    mustValidate: true,
    isComplete: false,
    // Keep the raw string so connection replacements cannot turn active into a snippet array.
    literalTemplateValue: true,
    // The template inserts this in a literal block; apostrophes in the JSON are content.
    skipYAMLEscape: true,
    component: <PullSecretField />,
    // validation(exceptions) is attached in getControlDataKubeVirtStandalone so it can
    // see the selected credential and reject reserved secret names.
    summary: pullSecretSummary,
  },
  {
    id: 'pullSecretName',
    type: 'hidden',
    active: CREDENTIAL_PULL_SECRET_NAME,
  },
  {
    id: 'pullSecretIsNew',
    type: 'hidden',
    active: false,
  },
  // When the hub requires a ManagedClusterSet, surface Cluster set on the main
  // details step so Next is not blocked by a required field under Advanced.
  ...(mustJoinClusterSet ? [createClusterSetControl(t, true)] : []),
  {
    id: 'advancedDetailsSection',
    type: 'section',
    title: t('Advanced configuration (optional)'),
    collapsable: true,
    collapsed: true,
    titleWeight: 'normal',
  },
  ...(mustJoinClusterSet ? [] : [createClusterSetControl(t, false)]),
  {
    name: t('SSH public key'),
    tooltip: t(
      'Optional SSH public key installed on cluster nodes. You can also provide an SSH key through the infrastructure credential.'
    ),
    id: 'ssh-publickey',
    type: 'textarea',
    active: '',
    placeholder: t('ssh-rsa AAAA…'),
    // Keep the raw string for yamlDoubleQuoted; multiline must not become a deferred snippet key.
    literalTemplateValue: true,
    validation: {
      required: false,
    },
  },
  {
    name: t('creation.ocp.addition.labels'),
    id: 'additionalLabels',
    type: 'labels',
    variant: 'keyValue',
    active: [],
    tooltip: t(
      'Use labels to organize and place application subscriptions and policies on this cluster. ' +
        'The placement of resources are controlled by label selectors. If your cluster has the labels that match the ' +
        'resource placement’s label selector, the resource will be installed on your cluster after creation.'
    ),
  },
]

const getWorkerGroupsStepControls = (t, vmSizeControl, storageClassControl, allControls) => [
  {
    id: 'workerGroupsStep',
    type: 'step',
    title: t(WORKER_GROUPS_LABEL),
    description: t('Configure the control plane and worker nodes. Use the recommended sizes or customize them.'),
    validateRequiredFields: true,
  },
  {
    id: 'controlPlaneTitle',
    type: 'title',
    title: t('Control plane'),
    overline: true,
  },
  // String available + availableMap keeps newEditorMode unset so later controls are not spliced away.
  {
    id: 'controlPlaneTopology',
    type: 'cards',
    name: t('Control plane configuration'),
    sort: false,
    active: 'ha',
    validation: {
      required: true,
      contextTester: (active, controlData) => {
        if (!SNO_BRIDGE_SUPPORTED && active === 'sno' && getNetworkingMode(controlData) === 'bridge') {
          return t(SNO_BRIDGE_UNSUPPORTED)
        }
        return undefined
      },
    },
    available: ['sno', 'ha'],
    availableMap: {
      sno: {
        id: 'sno',
        title: t('Single node'),
        text: t('Creates one control plane VM that also runs workloads. Does not provide high availability.'),
      },
      ha: {
        id: 'ha',
        title: t('Highly available'),
        badge: t('Recommended'),
        text: t('Creates three control plane VMs and continues operating if one VM fails.'),
      },
    },
    onSelect: (control, controls) => {
      onControlPlaneTopologySelect(control, controls)
      syncSnoBridgeAvailability(controls, SNO_BRIDGE_SUPPORTED, t)
      syncSnoBridgeException(controls, t)
    },
  },
  {
    id: 'controlPlaneReplicas',
    type: 'hidden',
    active: '3',
  },
  {
    id: 'mastersSchedulable',
    type: 'hidden',
    active: true,
  },
  {
    name: '',
    id: 'controlPlaneSizeSummary',
    type: 'custom',
    component: null,
    summary: (_control, i18n, liveControlData) => {
      const data = liveControlData || allControls
      const size = formatControlPlaneSizeSummary(data, i18n)
      const storageClass = getControlByID(data, 'cpStorageClass')?.active
      return [
        {
          term: i18n('Control plane VM size'),
          desc: storageClass ? `${size} · ${storageClass}` : size,
        },
      ]
    },
  },
  {
    id: 'customizeControlPlaneSection',
    type: 'section',
    title: t('Customize control plane size'),
    collapsable: true,
    collapsed: true,
    titleWeight: 'normal',
  },
  vmSizeControl({
    name: 'Cores',
    tooltip:
      'Number of CPU cores for each control plane virtual machine. Each control plane VM needs at least 4 CPU cores, 16 GiB memory, and a 100 GiB system disk.',
    id: 'cpCores',
    initial: '8',
    formRow: 'cpSize',
    min: 4,
  }),
  vmSizeControl({
    name: 'Memory (GiB)',
    tooltip: 'Memory in GiB for each control plane virtual machine.',
    id: 'cpMemory',
    initial: '16',
    formRow: 'cpSize',
    min: 16,
  }),
  vmSizeControl({
    name: 'System disk size (GiB)',
    tooltip: 'Root disk size for each control plane virtual machine.',
    id: 'cpDiskSize',
    initial: '100',
    formRow: 'cpSize',
    min: 100,
  }),
  storageClassControl({
    id: 'cpStorageClass',
    name: 'System disk storage class',
    tooltip:
      'Storage class for control plane root disks. Must support ReadWriteMany and Block volume mode for live migration.',
    formRow: 'cpSize',
  }),
  {
    id: 'workerGroupsTitle',
    type: 'title',
    title: t(WORKER_GROUPS_LABEL),
    overline: true,
  },
  {
    name: '',
    id: 'empty-worker-groups-message',
    type: 'custom',
    hidden: (_control, controls) =>
      getControlByID(controls, 'controlPlaneTopology')?.active === 'sno' ||
      (getControlByID(controls, 'workerGroups')?.active?.length || 0) > 0,
    component: <EmptyWorkerGroupsMessage t={t} />,
    summary: (_control, i18n) => [
      {
        term: i18n(WORKER_GROUPS_LABEL),
        desc: i18n('None — applications run on available control plane nodes'),
      },
    ],
  },
  {
    id: 'workerGroups',
    type: 'group',
    startWithNone: true,
    initialGroupCount: 1,
    hidden: (_control, controlData) => getControlByID(controlData, 'controlPlaneTopology')?.active === 'sno',
    prompts: {
      addPrompt: t('Add worker group'),
      deletePrompt: t('Remove worker group'),
      deleteLabel: t('Remove'),
    },
    onChange: (control) => {
      // Position-based defaults so clearing all groups and re-adding restarts at compute.
      // Names stay unique after mid-list deletes (fill next free worker-N).
      // onChange runs only on add (not init seed or delete).
      const groups = control.active || []
      const index = groups.length - 1
      const newGroup = groups[index]
      if (!newGroup || index < 0) {
        return
      }
      const byId = Object.fromEntries(newGroup.map((field) => [field.id, field]))
      const priorNames = groups.slice(0, index).map(getWorkerGroupNameFromRow).filter(Boolean)
      const preset = WORKER_PRESETS[index]
      if (preset) {
        if (byId.workerGroupName) {
          byId.workerGroupName.active = pickUniqueWorkerGroupName(preset.name, priorNames)
        }
        if (byId.workerReplicas) {
          byId.workerReplicas.active = preset.replicas
        }
        if (byId.workerMemory) {
          byId.workerMemory.active = preset.memory
        }
        return
      }
      if (byId.workerGroupName) {
        byId.workerGroupName.active = nextUniqueWorkerIndexedName(priorNames)
      }
      if (byId.workerReplicas) {
        byId.workerReplicas.active = '1'
      }
      if (byId.workerMemory) {
        byId.workerMemory.active = '32'
      }
    },
    controlData: [
      {
        id: 'workerGroupSection',
        type: 'section',
        collapsable: false,
        subtitle: (control, controls, i18n) => {
          const nameControl = (control.content || []).find(({ id: fieldId }) => fieldId === 'workerGroupName')
          if (nameControl?.active) {
            return nameControl.active
          }
          return numberedControlNameFunction((translate, num) => translate('Worker group {{num}}', { num }))(
            control,
            controls,
            i18n
          )
        },
      },
      {
        id: 'workerGroupName',
        type: 'text',
        name: t('Worker group name'),
        placeholder: t('Enter worker group name'),
        formRow: 'workerIdentity',
        active: 'compute',
        validation: getUniqueWorkerGroupNameValidator(t),
      },
      {
        name: t('Worker nodes'),
        id: 'workerReplicas',
        type: 'number',
        variant: 'plain',
        formRow: 'workerIdentity',
        initial: '2',
        validation: getNumericValidator(t),
      },
      {
        name: '',
        id: 'workerGroupSizeSummary',
        type: 'custom',
        component: <WorkerGroupSizeSummaryView t={t} />,
        summary: (control, i18n) => {
          const groupControls = control.groupControlData || []
          const byId = Object.fromEntries(groupControls.map((field) => [field.id, field]))
          const size = formatWorkerGroupSizeSummary(groupControls, i18n)
          const storageClass = byId.workerStorageClass?.active
          return [
            {
              term: i18n('Worker VM size'),
              desc: storageClass ? `${size} · ${storageClass}` : size,
            },
          ]
        },
      },
      {
        id: 'customizeWorkerSizeSection',
        type: 'section',
        title: t('Customize worker VM size'),
        collapsable: true,
        collapsed: true,
        titleWeight: 'normal',
      },
      vmSizeControl({
        name: 'Cores',
        id: 'workerCores',
        initial: '4',
        formRow: 'workerSize',
      }),
      vmSizeControl({
        name: 'Memory (GiB)',
        id: 'workerMemory',
        initial: '8',
        formRow: 'workerSize',
      }),
      vmSizeControl({
        name: 'System disk size (GiB)',
        id: 'workerDiskSize',
        initial: '100',
        formRow: 'workerSize',
      }),
      storageClassControl({
        id: 'workerStorageClass',
        name: 'System disk storage class',
        info: 'Choose shared storage so running VMs can move between infrastructure hosts. Technical requirement: ReadWriteMany (RWX).',
        formRow: 'workerSize',
      }),
    ],
  },
]

const getNetworkingAndReviewControls = (t) => [
  {
    id: 'networkingStep',
    type: 'step',
    title: t('Networking & services'),
    description: t(
      'Choose how cluster VMs connect. Additional network and service settings appear based on your selection.'
    ),
    validateRequiredFields: true,
  },
  {
    name: t('Networking mode'),
    id: 'networkingMode',
    type: 'cards',
    sort: false,
    active: 'pod',
    validation: {
      required: true,
      contextTester: (active, controlData) => {
        const singleNodeBridge =
          !SNO_BRIDGE_SUPPORTED &&
          active === 'bridge' &&
          getControlByID(controlData, 'controlPlaneTopology')?.active === 'sno'
        if (singleNodeBridge) {
          return t(SNO_BRIDGE_UNSUPPORTED)
        }
        if (!infraFeaturesNeedKubeconfig(active, controlData) || credentialHasKubeconfig(controlData)) {
          return undefined
        }
        return t(INFRA_KUBECONFIG_REQUIRED)
      },
    },
    available: ['pod', 'bridge'],
    availableMap: {
      pod: {
        id: 'pod',
        title: t('Pod networking'),
        text: t('Use the infrastructure cluster network. No additional IP addresses or DNS setup needed.'),
      },
      bridge: {
        id: 'bridge',
        title: t('Bridge networking'),
        text: t('Connect directly to your network. Requires two IP addresses and DNS records.'),
      },
    },
    onSelect: (control, controlData) => {
      clearBridgeFieldExceptions(control, controlData)
      syncSnoBridgeAvailability(controlData, SNO_BRIDGE_SUPPORTED, t)
      syncSnoBridgeException(controlData, t)
    },
    reverse: (control, templateObject, _activeTabId, reversedControlData) => {
      reverseNetworkingMode(control, templateObject)
      if (Array.isArray(reversedControlData)) {
        // Leave the YAML pair on the controls. Validation rejects single node plus bridge.
        syncSnoBridgeAvailability(reversedControlData, SNO_BRIDGE_SUPPORTED, t)
      }
      return control
    },
    tooltipHeader: t('Pod networking or bridge networking'),
    tooltip: (
      <p>
        <strong>{t('Pod networking')}</strong>{' '}
        {t(
          'uses the infrastructure cluster network and does not require new IP addresses or DNS records. It uses an API Route and infrastructure DNS passthrough.'
        )}{' '}
        <strong>{t('Bridge networking')}</strong>{' '}
        {t(
          'gives the cluster direct network access and requires dedicated IP addresses and DNS records. ' +
            'These are configured as API and Ingress VIPs within a machine network CIDR.'
        )}
      </p>
    ),
  },
  // Template sentinel: true when networkingMode is bridge (drives Multus + VIP YAML).
  {
    id: 'isBridgeNetworking',
    type: 'hidden',
    active: false,
    getActive: (_control, controlData) => getNetworkingMode(controlData) === 'bridge',
  },
  {
    id: 'customizeNetworkingSection',
    type: 'section',
    title: t('Customize networking and services'),
    collapsable: true,
    collapsed: false,
  },
  {
    id: 'bridgeNetworkingTitle',
    type: 'title',
    title: t('Bridge networking (VIPs)'),
    tooltip: t(
      'Provide dedicated IP addresses for the cluster API and applications, plus the IP range used by cluster VMs. Technical terms: API VIP, Ingress VIP, and machine network CIDR.'
    ),
    hidden: isBridgeFieldHidden,
  },
  {
    id: 'bridgeNetworkName',
    name: t('Bridge network / localnet'),
    tip: t('Select a pre-existing bridge network or localnet for cluster VMs. CUDN is not supported in Tech Preview.'),
    type: 'combobox',
    creatable: false,
    nadFilter: 'bridge',
    active: '',
    available: [],
    placeholder: t('Select a bridge network or localnet'),
    fetchAvailable: loadNetworkAttachments(t),
    hidden: isBridgeFieldHidden,
    reverse: reverseBridgeNetworkName,
    validation: selectedNetworkValidator('bridgeNetworkName', 'Select a bridge network or localnet.'),
  },
  {
    id: 'apiVIP',
    name: t('API VIP'),
    formRow: 'bridgeVips',
    info: (_control, controlData, i18n) =>
      i18n('Create a DNS A or AAAA record for {{host}} → API VIP before installation.', {
        host: clusterDnsHost(controlData, 'api'),
      }),
    type: 'text',
    active: '',
    placeholder: '192.168.1.100',
    hidden: isBridgeFieldHidden,
    reverse: 'OpenshiftAssistedControlPlane[0].spec.config.apiVIPs[0]',
    validation: getBridgeVipValidator('ingressVIP'),
  },
  {
    id: 'ingressVIP',
    name: t('Ingress VIP'),
    formRow: 'bridgeVips',
    info: (_control, controlData, i18n) =>
      i18n('Create a wildcard DNS A or AAAA record for {{host}} → Ingress VIP before installation.', {
        host: clusterDnsHost(controlData, 'ingress'),
      }),
    type: 'text',
    active: '',
    placeholder: '192.168.1.101',
    hidden: isBridgeFieldHidden,
    reverse: 'OpenshiftAssistedControlPlane[0].spec.config.ingressVIPs[0]',
    validation: getBridgeVipValidator('apiVIP'),
  },
  {
    id: 'machineNetworkCidr',
    name: t('Machine network CIDR'),
    tip: t(
      'In bridge mode, create both DNS A or AAAA records before installation. DNS resolution is checked after the VMs boot; the UI cannot verify it before creation.'
    ),
    type: 'text',
    active: '',
    placeholder: '192.168.1.0/24',
    hidden: isBridgeFieldHidden,
    reverse: 'OpenshiftAssistedControlPlane[0].spec.config.machineNetwork[0].cidr',
    validation: getCIDRValidator(t),
  },
  {
    id: 'advancedNetworkTitle',
    type: 'title',
    title: t('Advanced network settings'),
    hidden: isPodOnlyFieldHidden,
  },
  {
    id: 'ovnMtu',
    name: t('OVN MTU'),
    formRow: 'ovnSettings',
    hidden: isPodOnlyFieldHidden,
    info: t('Recommended default of 1300, adjusted for OVN encapsulation.'),
    type: 'text',
    active: '1300',
    reverse: 'OpenshiftAssistedControlPlane[0].spec.config.network.ovnKubernetes.mtu',
    validation: getIntegerRangeValidator(t, 576, 9000, 'Enter an integer from 576 to 9000.'),
  },
  {
    id: 'genevePort',
    name: t('Geneve port'),
    formRow: 'ovnSettings',
    hidden: isPodOnlyFieldHidden,
    tooltip: t(
      'Must differ from the infrastructure cluster default (usually 6081) so the new cluster and infrastructure cluster OVN overlays do not collide.'
    ),
    info: t('Recommended default of 9880.'),
    type: 'text',
    active: '9880',
    reverse: 'OpenshiftAssistedControlPlane[0].spec.config.network.ovnKubernetes.genevePort',
    validation: getIntegerRangeValidator(t, 1, 65535, 'Enter a port from 1 to 65535.'),
  },
  {
    id: 'clusterServicesTitle',
    type: 'title',
    title: t('Cluster services'),
    info: t('Choose whether the cluster uses infrastructure load balancers and persistent storage.'),
  },
  {
    id: 'enableCCM',
    name: t('Enable load balancer integration'),
    switchTitle: t('Load balancer integration'),
    type: 'checkbox',
    variant: 'switch',
    active: true,
    hidden: isBridgeMode,
    reverse: reverseEnableCCM,
    tip: t(
      'Make applications available through infrastructure load balancers. Technical component: KubeVirt cloud controller manager.'
    ),
  },
  {
    id: 'enableCSI',
    name: t('Enable persistent storage'),
    switchTitle: t('Persistent storage'),
    type: 'checkbox',
    variant: 'switch',
    active: true,
    tip: t('Keep application data after applications restart. Technical component: KubeVirt CSI driver.'),
    onSelect: (_control, controlData) => {
      if (getControlByID(controlData, 'enableCSI')?.active) {
        return
      }
      const storageClass = getControlByID(controlData, 'csiStorageClass')
      if (storageClass) {
        storageClass.exception = null
      }
    },
  },
  {
    ...createStorageClassControl(t)({
      id: 'csiStorageClass',
      name: 'Storage class',
      tooltip:
        'Choose where persistent application data is stored. The KubeVirt CSI driver uses this storage class from the infrastructure cluster.',
      info: 'Choose where persistent application data is stored. The recommended option is selected automatically.',
    }),
    omitFromReview: false,
    reverse: 'OpenshiftAssistedControlPlane[0].spec.config.csiDriver.infraStorageClass',
    hidden: (_control, controlData) => !getControlByID(controlData, 'enableCSI')?.active,
  },
  {
    name: t('Cluster network CIDR'),
    tooltip: t('Pod network CIDR for the tenant cluster. Must not overlap the hub pod network.'),
    id: 'clusterNetworkCidr',
    type: 'text',
    active: '10.132.0.0/14',
    reverse: 'Cluster[0].spec.clusterNetwork.pods.cidrBlocks[0]',
    validation: getCIDRValidator(t),
  },
  {
    name: t('Service network CIDR'),
    tooltip: t('Service network CIDR for the tenant cluster. Must not overlap the hub service network.'),
    id: 'serviceNetworkCidr',
    type: 'text',
    active: '172.31.0.0/16',
    reverse: 'Cluster[0].spec.clusterNetwork.services.cidrBlocks[0]',
    validation: getCIDRValidator(t),
  },
  {
    id: 'secondaryNetworkDisclosure',
    type: 'disclosure',
    title: t('Choose secondary network'),
    collapsedTitle: t('Add secondary network'),
    collapsable: true,
    collapsed: false,
  },
  {
    id: 'secondaryNetworkName',
    name: t('Secondary network'),
    disclosure: 'secondaryNetworkDisclosure',
    type: 'combobox',
    creatable: false,
    active: '',
    available: [],
    placeholder: t('Select a secondary network'),
    fetchAvailable: loadNetworkAttachments(t),
    reverse: reverseSecondaryNetworkName,
    validation: {
      required: false,
      contextTester: (active, controlData, _templateObjectMap, i18n) => {
        if (!active) {
          return undefined
        }
        const control = getControlByID(controlData, 'secondaryNetworkName')
        const selected = resolvedNetworkName(active, controlData)
        if (!control?.available?.includes(selected)) {
          if (control?.unsupportedNetworks?.includes(selected)) {
            return i18n('Secondary networks must use a bridge or localnet. Other network types are not supported.')
          }
          return i18n('Select a secondary network.')
        }
        if (!networkNamespaceAllowed(selected, controlData)) {
          return i18n(NETWORK_NAMESPACE_MESSAGE)
        }
        return undefined
      },
    },
  },
  {
    id: 'removeSecondaryNetwork',
    type: 'link',
    name: t('Remove secondary network'),
    variant: 'danger',
    disclosure: 'secondaryNetworkDisclosure',
    hidden: (_control, controlData) => !getControlByID(controlData, 'secondaryNetworkName')?.active,
    onSelect: (_control, controlData) => {
      const secondary = getControlByID(controlData, 'secondaryNetworkName')
      if (!secondary) {
        return
      }
      secondary.active = ''
      secondary.exception = null
    },
  },
  {
    id: 'review',
    type: 'review',
    title: t('Review and create'),
    description: t('Review the cluster settings and required infrastructure resources before creating the cluster.'),
    comment: t('Installation typically takes 30–40 minutes.'),
    commentVariant: 'info',
    reviewLayout: 'standalone',
    validateRequiredFields: true,
    header: (cd, i18n) => <StandaloneResourceSummary controlData={cd} t={i18n} />,
  },
]

/**
 * CAPOA + CAPK standalone (full-stack) OpenShift on OpenShift Virtualization.
 * Pod networking is the default. Bridge mode selects an existing NAD and
 * collects API and Ingress VIPs plus a machine CIDR. OVN MTU and Geneve port
 * apply only to pod networking. Load balancer integration, persistent storage,
 * and an optional secondary network apply to both modes.
 *
 * Help stays as field tooltip popovers. Step guidance is plain text under the
 * wizard title. Deferred vs prototype: install monitor, day-2 scale.
 */
export const getControlDataKubeVirtStandalone = (
  t,
  handleModalToggle,
  warning,
  localCluster,
  includeKlusterletAddonConfig = true,
  mustJoinClusterSet = false
) => {
  const vmSizeControl = createVmSizeControl(t)
  const storageClassControl = createStorageClassControl(t)
  const controlData = []
  controlData.push(
    ...getClusterDetailsControls(t, handleModalToggle, localCluster, includeKlusterletAddonConfig, mustJoinClusterSet)
  )
  controlData.push(...getWorkerGroupsStepControls(t, vmSizeControl, storageClassControl, controlData))
  controlData.push(...getNetworkingAndReviewControls(t))

  // Wire live controlData into summary custom controls (array is mutated in place by TemplateEditor).
  const sizeSummaryControl = getControlByID(controlData, 'controlPlaneSizeSummary')
  if (sizeSummaryControl) {
    sizeSummaryControl.component = <ControlPlaneSizeSummaryView controlData={controlData} t={t} />
  }

  // Worker group size summary uses groupControlData assigned by TemplateEditor after init.
  const workerGroups = getControlByID(controlData, 'workerGroups')
  const workerSizeSummary = workerGroups?.controlData?.find(({ id }) => id === 'workerGroupSizeSummary')
  if (workerSizeSummary) {
    workerSizeSummary.component = <WorkerGroupSizeSummaryView t={t} />
  }

  // Final create passes the initialized controls. The factory array is cloned
  // before use, so this function must not read that captured array.
  const pullSecretControl = getControlByID(controlData, 'pullSecret')
  if (pullSecretControl) {
    pullSecretControl.validation = function (exceptions, liveControlData) {
      const error = pullSecretError(this, t, liveControlData)
      if (!error) {
        delete this.exception
        return
      }
      this.exception = error
      exceptions.push({
        text: error,
        type: 'error',
        controlId: this.controlId,
        ref: this.ref,
      })
    }
  }

  if (warning) {
    appendWarning(warning, controlData)
  }
  syncSnoBridgeAvailability(controlData, SNO_BRIDGE_SUPPORTED, t)
  return controlData
}

export default getControlDataKubeVirtStandalone
