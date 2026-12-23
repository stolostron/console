/* Copyright Contributors to the Open Cluster Management project */
import { css } from '@emotion/css'
import { PageSection } from '@patternfly/react-core'
import { Modal, ModalVariant } from '@patternfly/react-core/deprecated'
import Handlebars from 'handlebars'
import { cloneDeep, get, keyBy } from 'lodash'
import 'monaco-editor/esm/vs/basic-languages/yaml/yaml.contribution.js'
import 'monaco-editor/esm/vs/editor/editor.all.js'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  AcmErrorBoundary,
  AcmLoadingPage,
  AcmPage,
  AcmPageContent,
  AcmPageHeader,
  Provider,
} from '../../../../../ui-components'
// include monaco editor
import MonacoEditor from 'react-monaco-editor'
import { generatePath, useNavigate } from 'react-router'
import TemplateEditor from '../../../../../components/TemplateEditor'
import { useTranslation } from '../../../../../lib/acm-i18next'
import { createCluster } from '../../../../../lib/create-cluster'
import { DOC_LINKS } from '../../../../../lib/doc-util'
import { PluginContext } from '../../../../../lib/PluginContext'
import { NavigationPath, UNKNOWN_NAMESPACE, useBackCancelNavigation } from '../../../../../NavigationPath'
import { ClusterCurator, createClusterCurator, IResource, ProviderConnection, Secret } from '../../../../../resources'
import { createResource as createResourceTool } from '../../../../../resources/utils'
import { useCanJoinClusterSets, useMustJoinClusterSet } from '../../ClusterSets/components/useCanJoinClusterSets'
// template/data
import {
  HypershiftAgentContext,
  useHypershiftContextValues,
} from './components/assisted-installer/hypershift/HypershiftAgentContext'
import {
  append,
  arrayItemHasKey,
  differentiateCuratorSecrets,
  getName,
  getNamespace,
  secretName,
  setAvailableConnections,
  toK8sDnsLabel,
  yamlDoubleQuoted,
} from './controlData/ControlDataHelpers'
import { stampClusterSecretLabels } from './stampClusterSecretLabels'
import aiTemplate from './templates/assisted-installer/ai-template.hbs'
import cimTemplate from './templates/assisted-installer/cim-template.hbs'
import hypershiftTemplate from './templates/assisted-installer/hypershift-template.hbs'
import kubevirtTemplate from './templates/kubevirt-template.hbs'
import kubevirtStandaloneTemplate from './templates/kubevirt-standalone-template.hbs'
import nutanixAiTemplate from './templates/assisted-installer/nutanix-ai-template.hbs'
import nutanixCimTemplate from './templates/assisted-installer/nutanix-cim-template.hbs'
import clusterCuratorTemplate from './templates/cluster-curator.hbs'
import endpointTemplate from './templates/endpoints.hbs'
import hiveTemplate from './templates/hive-template.hbs'
import { Warning, WarningContext, WarningContextType } from './Warning'

import jsyaml from 'js-yaml'
import { useProjects } from '../../../../../hooks/useProjects'
import { useSharedValue, useSharedAtoms, useSharedSelectors } from '../../../../../shared-atoms'
import { CredentialsForm } from '../../../../Credentials/CredentialsForm'
import {
  ClusterInfrastructureType,
  getCredentialsTypeForClusterInfrastructureType,
  HostInventoryInfrastructureType,
  KubeVirtInfrastructureType,
} from '../ClusterInfrastructureType'
import { useAllClusters } from '../components/useAllClusters'
import getControlDataAI from './controlData/ControlDataAI'
import getControlDataAWS from './controlData/ControlDataAWS'
import getControlDataAZR from './controlData/ControlDataAZR'
import getControlDataCIM from './controlData/ControlDataCIM'
import getControlDataGCP from './controlData/ControlDataGCP'
import getControlDataHypershift from './controlData/ControlDataHypershift'
import { getControlDataKubeVirt } from './controlData/ControlDataKubeVirt'
import { getControlDataKubeVirtStandalone } from './controlData/ControlDataKubeVirtStandalone'
import getControlDataOST from './controlData/ControlDataOST'
import getControlDataVMW from './controlData/ControlDataVMW'
import { useLocalHubName } from '../../../../../hooks/use-local-hub'
import './style.css'
import { VALID_DNS_LABEL } from '../../../../../components/TemplateEditor/utils/validation-types'
import { getPlatform } from './components/assisted-installer/hypershift/utils'
import { SupportedOperator, useOperatorCheck } from '~/lib/operatorCheck'

// Register the custom 'and' helper
Handlebars.registerHelper('and', function (a, b) {
  return a && b
})
Handlebars.registerHelper('gt', function (value1, value2) {
  return value1 > value2
})
// Filter out empty entries
Handlebars.registerHelper('filter', function (array: any[]) {
  return array.filter((item: string) => item && item.trim() !== '')
})
// Get length of array
Handlebars.registerHelper('length', function (array) {
  return Array.isArray(array) ? array.length : 0
})
Handlebars.registerHelper('or', (...args) => {
  const values = args.slice(0, -1)
  return values.some(Boolean)
})
Handlebars.registerHelper('toK8sDnsLabel', toK8sDnsLabel)
Handlebars.registerHelper('yamlDoubleQuoted', yamlDoubleQuoted)

interface CreationStatus {
  status: string
  messages: any[] | null
}

// where to put Create/Cancel buttons
const Portals = Object.freeze({
  editBtn: 'edit-button-portal-id',
  createBtn: 'create-button-portal-id',
  cancelBtn: 'cancel-button-portal-id',
})

const wizardBody = css({
  '& .pf-v6-c-wizard__outer-wrap .pf-v6-c-wizard__main .pf-v6-c-wizard__main-body': {
    height: '100%',
  },
})

export default function CreateCluster(props: { infrastructureType: ClusterInfrastructureType }) {
  const { infrastructureType } = props
  const navigate = useNavigate()
  const { back, cancel } = useBackCancelNavigation()
  const allClusters = useAllClusters(true)
  const {
    agentClusterInstallsState,
    infraEnvironmentsState,
    managedClustersState,
    namespacesState,
    secretsState,
    settingsState,
  } = useSharedAtoms()
  const {
    ansibleCredentialsValue,
    clusterCuratorSupportedCurationsValue,
    kubevirtOperatorSubscriptionsValue,
    providerConnectionsValue,
    validClusterCuratorTemplatesValue,
  } = useSharedSelectors()
  const secrets = useSharedValue(secretsState)
  const providerConnections = useSharedValue(providerConnectionsValue)
  const ansibleCredentials = useSharedValue(ansibleCredentialsValue)
  const { isACMAvailable } = useContext(PluginContext)
  const templateEditorRef = useRef<null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [newSecret, setNewSecret] = useState<Secret>()
  const localHubName = useLocalHubName()
  const { projects } = useProjects()

  const { configMapsState } = useSharedAtoms()
  const configMaps = useSharedValue(configMapsState)
  const hypershiftSupportedVersions = useMemo(
    () =>
      JSON.parse(
        configMaps.find((cm) => cm.metadata?.name === 'supported-versions' && cm.metadata?.namespace === 'hypershift')
          ?.data?.['supported-versions'] ?? '{}'
      ).versions ?? [],
    [configMaps]
  )

  // setup translation
  const { t } = useTranslation()
  const generateBreadCrumb = (hcType: string, path: any) => {
    return {
      text: t('Control plane type - {{hcType}}', { hcType: hcType }),
      to: path,
    }
  }
  const controlPlaneBreadCrumbKubeVirt = generateBreadCrumb(
    'OpenShift Virtualization',
    NavigationPath.createKubeVirtControlPlane
  )
  const controlPlaneBreadCrumbBM = generateBreadCrumb('Host Inventory', NavigationPath.createBMControlPlane)
  const controlPlaneBreadCrumbNutanix = generateBreadCrumb('Nutanix', NavigationPath.createCluster)
  const controlPlaneBreadCrumbAWS = generateBreadCrumb('AWS', NavigationPath.createAWSControlPlane)

  const hostsBreadCrumb = { text: t('Hosts'), to: NavigationPath.createDiscoverHost }

  const settings = useSharedValue(settingsState)
  const supportedCurations = useSharedValue(clusterCuratorSupportedCurationsValue)
  const managedClusters = useSharedValue(managedClustersState)
  const namespaces = useSharedValue(namespacesState)
  const validCuratorTemplates = useSharedValue(validClusterCuratorTemplatesValue)

  // use common operator check to determine if Openshift Virtualization is installed
  const kubevirtOperator = useOperatorCheck(SupportedOperator.kubevirt, kubevirtOperatorSubscriptionsValue)
  const isKubevirtEnabled = !kubevirtOperator.pending && kubevirtOperator.installed

  const [selectedConnection, setSelectedConnection] = useState<ProviderConnection>()
  const onControlChange = useCallback(
    (control: any) => {
      if (control.id === 'connection') {
        if (newSecret && control.setActive) {
          const secretName = newSecret.metadata.name!
          if (control.available?.includes(secretName)) {
            control.setActive(newSecret.metadata.name)
            setNewSecret(undefined) // override with the new secret once
          }
        }
        setSelectedConnection(providerConnections.find((provider) => control.active === provider.metadata.name))
      } else if (control.id === 'kubevirt-operator-alert') {
        // A kubeconfig can serve load balancer integration and persistent storage while VMs stay on the hub.
        // The operator is required on the hub unless the credential places VMs in an external infrastructure namespace.
        const usesExternalInfrastructure = !!selectedConnection?.stringData?.externalInfraNamespace
        control.hidden = isKubevirtEnabled || usesExternalInfrastructure
      }
    },
    [providerConnections, setSelectedConnection, newSecret, isKubevirtEnabled, selectedConnection]
  )
  const agentClusterInstalls = useSharedValue(agentClusterInstallsState)
  const infraEnvs = useSharedValue(infraEnvironmentsState)
  const [warning, setWarning] = useState<WarningContextType>()
  const hypershiftValues = useHypershiftContextValues()

  // if a connection is added outside of wizard, add it to connection selection
  const [connectionControl, setConnectionControl] = useState()
  useEffect(() => {
    if (connectionControl) {
      setAvailableConnections(connectionControl, secrets)
      onControlChange(connectionControl)
    }
  }, [connectionControl, onControlChange, secrets])

  // Is there a way how to get this without fetching all InfraEnvs?
  const isInfraEnvAvailable = !!infraEnvs?.length

  // create portals for buttons in header
  const switches = (
    <div className="switch-controls">
      <div id={Portals.editBtn} />
    </div>
  )

  const portals = (
    <div className="portal-controls">
      <div id={Portals.cancelBtn} />
      <div id={Portals.createBtn} />
    </div>
  )

  // Toggle the operator Alert when the KubeVirt operator install state changes or the
  // selected credential (and its external infrastructure setting) changes
  const [kubeVirtOperatorControl, setKubeVirtOperatorControl] = useState<any>()
  useEffect(() => {
    if (kubeVirtOperatorControl) {
      onControlChange(kubeVirtOperatorControl)
    }
  }, [isKubevirtEnabled, kubeVirtOperatorControl, onControlChange, selectedConnection])

  const localCluster = useMemo(() => allClusters.find((cls) => cls.name === localHubName), [allClusters, localHubName])

  // create button
  const [creationStatus, setCreationStatus] = useState<CreationStatus>()
  const createResource = async (
    resourceJSON: { createResources: IResource[] },
    noRedirect: boolean,
    inProgressMsg?: string,
    completedMsg?: string
  ) => {
    if (resourceJSON) {
      const { createResources } = resourceJSON
      const map = keyBy(createResources, 'kind')
      const cluster = map?.ClusterDeployment || map?.HostedCluster || map?.Cluster
      const clusterName = cluster?.metadata?.name
      const clusterNamespace = cluster?.metadata?.namespace ?? 'clusters'

      // return error if cluster name is already used
      const matchedManagedCluster = managedClusters.find((mc) => mc.metadata.name === clusterName)
      const matchedAgentClusterInstall = agentClusterInstalls.find((mc) => mc.metadata?.name === clusterName)

      if (matchedManagedCluster || matchedAgentClusterInstall) {
        setCreationStatus({
          status: 'ERROR',
          messages: [{ message: t('The cluster name is already used by another cluster.') }],
        })
        return 'ERROR'
      } else {
        const isClusterCurator = (resource: any) => {
          return resource.kind === 'ClusterCurator'
        }
        const isAutomationCredential = (resource: any) => {
          return resource.kind === 'Secret' && resource.metadata.name.startsWith('toweraccess-')
        }
        const clusterResources = createResources.filter(
          (resource) => !(isClusterCurator(resource) || isAutomationCredential(resource))
        )
        const clusterCurator = createResources.find((resource) => isClusterCurator(resource)) as ClusterCurator
        const automationCredentials = createResources.filter((resource) => isAutomationCredential(resource)) as Secret[]

        createResources.forEach((resource) => {
          stampClusterSecretLabels(resource, selectedConnection)
        })

        const progressMessage = inProgressMsg ? [inProgressMsg] : []
        setCreationStatus({ status: 'IN_PROGRESS', messages: progressMessage })

        // creates managedCluster, deployment, secrets etc...
        const { status, messages } = await createCluster(clusterResources)

        if (status === 'ERROR') {
          setCreationStatus({ status, messages })
        } else if (status !== 'ERROR' && clusterCurator) {
          setCreationStatus({
            status: 'IN_PROGRESS',
            messages: [t('Setting up automation...')],
          })

          createClusterCurator(clusterCurator)
          automationCredentials.forEach((ac) => createResourceTool<Secret>(ac))
        }

        // redirect to created cluster
        if (status === 'DONE') {
          const finishMessage = completedMsg ? [completedMsg] : []
          setCreationStatus({ status, messages: finishMessage })
          const namespace = cluster?.metadata?.namespace ?? UNKNOWN_NAMESPACE
          if (!noRedirect && clusterName && clusterNamespace) {
            setTimeout(() => {
              void navigate(
                generatePath(NavigationPath.clusterDetails, {
                  name: clusterName,
                  namespace: namespace,
                })
              )
            }, 2000)
          }
        }

        return status
      }
    }
  }

  // cancel button
  const cancelCreate = cancel(NavigationPath.clusters)

  //compile templates
  let template = Handlebars.compile(hiveTemplate)
  Handlebars.registerPartial('endpoints', Handlebars.compile(endpointTemplate))
  Handlebars.registerPartial('clusterCurator', Handlebars.compile(clusterCuratorTemplate))
  Handlebars.registerHelper('arrayItemHasKey', arrayItemHasKey)
  Handlebars.registerHelper('append', append)
  Handlebars.registerHelper('getName', getName)
  Handlebars.registerHelper('getNamespace', getNamespace)
  Handlebars.registerHelper('secretName', (curation, options) =>
    secretName(curation, getName(options), getNamespace(options))
  )
  Handlebars.registerHelper('curatorSpec', (spec, options) =>
    differentiateCuratorSecrets(spec, getName(options), getNamespace(options))
  )
  Handlebars.registerHelper('escapeYAML', (value) => jsyaml.dump(Array.isArray(value) ? value[0] : value))

  const { canJoinClusterSets } = useCanJoinClusterSets()
  const mustJoinClusterSet = useMustJoinClusterSet()

  const KubeVirtNamespaceRegExp = new RegExp(VALID_DNS_LABEL)

  function validateKubeVirtNamespace(active: any, _controlData: any, templateObjectMap: any) {
    if (templateObjectMap['<<main>>'].HostedCluster[0]) {
      const { name, namespace } = templateObjectMap['<<main>>'].HostedCluster[0].$raw.metadata
      if (name === namespace) return t('hosted.cluster.namespace.error')
      if (namespace && managedClusters.some((mc: any) => mc?.metadata?.name === namespace)) {
        return t('namespace.exists.error')
      }
      if (!KubeVirtNamespaceRegExp.test(active)) {
        return t('import.form.invalid.dns.label')
      }
    }
    return undefined
  }

  function validateAdditionalNetworks(active: string) {
    const parts = active.split('/')
    if (parts.length !== 2) {
      return t('Value must be in <namespace>/<name> format.')
    }

    const [namespace, name] = parts
    const dnsLabelRegex = new RegExp(VALID_DNS_LABEL)

    if (!dnsLabelRegex.test(namespace) || namespace.length > 63) {
      return t('namespace.invalid.dns.label')
    }

    if (!dnsLabelRegex.test(name) || name.length > 63) {
      return t('name.invalid.dns.label')
    }

    return undefined
  }

  function validateKubeVirtNodePoolName(active: any, _controlData: any, templateObjectMap: any) {
    const totalNodePools = templateObjectMap['<<main>>'].NodePool.length
    const current = templateObjectMap['<<main>>'].NodePool[totalNodePools - 1].$raw.metadata.name
    if (totalNodePools > 1) {
      for (let i = 0; i < totalNodePools - 1; i++) {
        if (current === templateObjectMap['<<main>>'].NodePool[i].$raw.metadata.name)
          return t('nodepoolname.exists.error')
      }
    }
    if (!KubeVirtNamespaceRegExp.test(active)) {
      return t('import.form.invalid.dns.label')
    }
    return undefined
  }

  function onControlInitialize(control: any) {
    switch (control.id) {
      case 'connection':
        setConnectionControl(control)
        break
      case 'namespace':
        if (infrastructureType === Provider.kubevirt) {
          control.validation = {
            contextTester: validateKubeVirtNamespace,
            required: true,
          }
          //  only include namespaces that do not correspond to an existing managed cluster
          const hostedClusterNamespaces = namespaces.filter(
            (ns) => !managedClusters.find((mc) => mc.metadata.name === ns.metadata.name)
          )
          control.active = 'clusters'
          control.available = ['clusters', ...hostedClusterNamespaces.map((hcn) => hcn.metadata.name)]
        }
        break
      case 'nodePoolName':
        if (infrastructureType === Provider.kubevirt) {
          control.validation = {
            contextTester: validateKubeVirtNodePoolName,
            required: true,
          }
        }
        break
      case 'additionalNetworks':
        if (infrastructureType === Provider.kubevirt) {
          control.validation = {
            contextTester: validateAdditionalNetworks,
            required: false,
          }
        }
        break
      case 'clusterSet':
        if (control.available) {
          control.available = canJoinClusterSets?.map((mcs) => mcs.metadata.name) ?? []
          control.validation.required = mustJoinClusterSet ?? false
        }
        break
      case 'templateName': {
        const availableData = validCuratorTemplates
        // TODO: Need to keep namespace information
        control.available = availableData.map((curatorTemplate) => curatorTemplate.metadata.name)
        control.availableData = availableData
        control.availableSecrets = ansibleCredentials
        break
      }
      case 'supportedCurations':
        control.active = cloneDeep(supportedCurations)
        break
      case 'singleNodeFeatureFlag':
        if (settings.singleNodeOpenshift === 'enabled') {
          control.active = true
        }
        break
      case 'kubevirt-operator-alert':
        setKubeVirtOperatorControl(control)
        break
      case 'reviewSave':
        control.mutation = () => {
          return new Promise((resolve) => {
            if (templateEditorRef.current) {
              const resourceJSON = (templateEditorRef.current as any)?.getResourceJSON()
              if (resourceJSON) {
                const { createResources } = resourceJSON
                const map = keyBy(createResources, 'kind')
                const clusterName =
                  get(map, 'ClusterDeployment.metadata.name') ||
                  get(map, 'HostedCluster.metadata.name') ||
                  get(map, 'Cluster.metadata.name')
                const clusterNamespace =
                  get(map, 'ClusterDeployment.metadata.namespace') ||
                  get(map, 'HostedCluster.metadata.name') ||
                  get(map, 'Cluster.metadata.namespace')
                const isAssistedFlow = map.InfraEnv
                void createResource(resourceJSON, true, t('Saving cluster draft...'), t('Cluster draft saved')).then(
                  (status) => {
                    if (status === 'ERROR') {
                      resolve(status)
                    } else {
                      setTimeout(() => {
                        const params = new URLSearchParams({
                          initialStep: isAssistedFlow ? 'hosts-discovery' : 'hosts-selection',
                        })
                        resolve(status)
                        setCreationStatus(undefined)
                        void navigate({
                          pathname: generatePath(NavigationPath.editCluster, {
                            namespace: clusterNamespace!,
                            name: clusterName!,
                          }),
                          search: `?${params.toString()}`,
                        })
                      }, 250)
                    }
                  }
                )
                return
              }
            }
            resolve('ERROR')
          })
        }
        break
    }
  }

  useEffect(() => {
    if (
      (infrastructureType === HostInventoryInfrastructureType.CIM ||
        infrastructureType === HostInventoryInfrastructureType.CIMHypershift ||
        infrastructureType === HostInventoryInfrastructureType.NutanixCIM) &&
      !isInfraEnvAvailable
    ) {
      setWarning({
        title: t('cim.infra.missing.warning.title'),
        text: t('cim.infra.missing.warning.text'),
        linkText: t('cim.infra.manage.link'),
        linkTo: NavigationPath.infraEnvironments,
      })
    } else {
      setWarning(undefined)
    }
  }, [infrastructureType, isInfraEnvAvailable, t])

  let controlData: any[] = []
  let wizardTitle: string | undefined
  const breadcrumbs = [
    { text: t('Clusters'), to: NavigationPath.clusters },
    { text: t('Infrastructure'), to: NavigationPath.createCluster },
  ]

  const backButtonOverride = back(NavigationPath.clusters)

  const handleModalToggle = () => {
    setIsModalOpen(!isModalOpen)
  }

  switch (infrastructureType) {
    case Provider.aws:
      breadcrumbs.push(controlPlaneBreadCrumbAWS)
      controlData = getControlDataAWS(
        t,
        handleModalToggle,
        true,
        settings.awsPrivateWizardStep === 'enabled',
        settings.singleNodeOpenshift === 'enabled',
        isACMAvailable
      )
      break
    case Provider.gcp:
      controlData = getControlDataGCP(
        t,
        handleModalToggle,
        true,
        isACMAvailable,
        settings.singleNodeOpenshift === 'enabled'
      )
      break
    case Provider.azure:
      controlData = getControlDataAZR(
        t,
        handleModalToggle,
        true,
        isACMAvailable,
        settings.singleNodeOpenshift === 'enabled'
      )
      break
    case Provider.vmware:
      controlData = getControlDataVMW(
        t,
        handleModalToggle,
        true,
        isACMAvailable,
        settings.singleNodeOpenshift === 'enabled'
      )
      break
    case Provider.openstack:
      controlData = getControlDataOST(
        t,
        handleModalToggle,
        true,
        isACMAvailable,
        settings.singleNodeOpenshift === 'enabled'
      )
      break
    case HostInventoryInfrastructureType.CIMHypershift:
      template = Handlebars.compile(hypershiftTemplate)
      controlData = getControlDataHypershift(t, handleModalToggle, <Warning />, isACMAvailable)
      breadcrumbs.push(controlPlaneBreadCrumbBM)
      break
    case HostInventoryInfrastructureType.CIM:
      template = Handlebars.compile(cimTemplate)
      Handlebars.registerHelper('convert', getPlatform)

      controlData = getControlDataCIM(t, handleModalToggle, <Warning />, isACMAvailable)
      breadcrumbs.push(controlPlaneBreadCrumbBM)
      break
    case HostInventoryInfrastructureType.NutanixCIM:
      template = Handlebars.compile(nutanixCimTemplate)
      controlData = getControlDataCIM(t, handleModalToggle, <Warning />, isACMAvailable, true)
      breadcrumbs.push(controlPlaneBreadCrumbNutanix)
      break
    case HostInventoryInfrastructureType.NutanixAI:
      template = Handlebars.compile(nutanixAiTemplate)
      controlData = getControlDataAI(t, handleModalToggle, isACMAvailable, true)
      breadcrumbs.push(controlPlaneBreadCrumbNutanix)
      break
    case HostInventoryInfrastructureType.AI:
      template = Handlebars.compile(aiTemplate)
      Handlebars.registerHelper('convert', getPlatform)

      controlData = getControlDataAI(t, handleModalToggle, isACMAvailable)
      breadcrumbs.push(controlPlaneBreadCrumbBM, hostsBreadCrumb)
      break
    case Provider.kubevirt:
      template = Handlebars.compile(kubevirtTemplate)
      controlData = getControlDataKubeVirt(
        t,
        handleModalToggle,
        <Warning />,
        localCluster,
        hypershiftSupportedVersions,
        true,
        isACMAvailable
      )
      breadcrumbs.push(controlPlaneBreadCrumbKubeVirt)
      break
    case KubeVirtInfrastructureType.Standalone:
      template = Handlebars.compile(kubevirtStandaloneTemplate)
      controlData = getControlDataKubeVirtStandalone(
        t,
        handleModalToggle,
        <Warning />,
        localCluster,
        isACMAvailable,
        mustJoinClusterSet
      )
      breadcrumbs.push(controlPlaneBreadCrumbKubeVirt)
      wizardTitle = t('Control plane type - {{hcType}}', {
        hcType: t('OpenShift Virtualization - standalone'),
      })
      break
  }

  breadcrumbs.push({ text: t('page.header.create-cluster'), to: NavigationPath.emptyPath })

  const createClusterHeader = (
    <AcmPageHeader
      title={t('page.header.create-cluster')}
      titleTooltip={
        <>
          {t('page.header.create-cluster.tooltip')}
          <a
            href={DOC_LINKS.CREATE_CLUSTER}
            target="_blank"
            rel="noreferrer"
            style={{ display: 'block', marginTop: '4px' }}
          >
            {t('learn.more')}
          </a>
        </>
      }
      breadcrumb={breadcrumbs}
      switches={switches}
      actions={portals}
    />
  )

  // Wait for cluster-set RBAC before mounting the wizard so Cluster set
  // required/placement is correct on first paint (Standalone moves the field).
  if (canJoinClusterSets === undefined || mustJoinClusterSet === undefined) {
    return (
      <AcmPage header={createClusterHeader}>
        <AcmPageContent id="create-cluster">
          <PageSection hasBodyWrapper={false} isFilled>
            <AcmLoadingPage />
          </PageSection>
        </AcmPageContent>
      </AcmPage>
    )
  }

  return (
    <AcmPage header={createClusterHeader}>
      <AcmErrorBoundary>
        <AcmPageContent id="create-cluster">
          <PageSection hasBodyWrapper={false} isFilled type="wizard">
            <WarningContext.Provider value={warning}>
              <HypershiftAgentContext.Provider value={hypershiftValues}>
                <Modal
                  variant={ModalVariant.large}
                  showClose={false}
                  isOpen={isModalOpen}
                  aria-labelledby="modal-wizard-label"
                  aria-describedby="modal-wizard-description"
                  onClose={handleModalToggle}
                  hasNoBodyWrapper
                >
                  <CredentialsForm
                    namespaces={projects}
                    isEditing={false}
                    isViewing={false}
                    credentialsType={getCredentialsTypeForClusterInfrastructureType(infrastructureType)}
                    handleModalToggle={handleModalToggle}
                    hideYaml={true}
                    newCredentialCallback={setNewSecret}
                  />
                </Modal>
                <TemplateEditor
                  wizardClassName={wizardBody}
                  wizardTitle={wizardTitle}
                  type={'cluster'}
                  title={t('Cluster YAML')}
                  monacoEditor={<MonacoEditor />}
                  controlData={controlData}
                  template={template}
                  portals={Portals}
                  createControl={{
                    createResource: (resourceJSON, noRedirect) => {
                      void createResource(resourceJSON, noRedirect)
                    },
                    cancelCreate,
                    pauseCreate: () => {},
                    creationStatus: creationStatus?.status,
                    creationMsg: creationStatus?.messages,
                    resetStatus: () => {
                      setCreationStatus(undefined)
                    },
                    backButtonOverride,
                  }}
                  localHubName={localHubName}
                  logging={process.env.NODE_ENV !== 'production'}
                  i18n={t}
                  onControlInitialize={onControlInitialize}
                  onControlChange={onControlChange}
                  ref={templateEditorRef}
                  controlProps={selectedConnection}
                />
              </HypershiftAgentContext.Provider>
            </WarningContext.Provider>
          </PageSection>
        </AcmPageContent>
      </AcmErrorBoundary>
    </AcmPage>
  )
}
