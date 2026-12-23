/* Copyright Contributors to the Open Cluster Management project */
import Handlebars from 'handlebars'
import jsyaml from 'js-yaml'
import { generateSourceFromTemplate } from '../../../../../../components/TemplateEditor/utils/refresh-source-from-templates'
import { toK8sDnsLabel, yamlDoubleQuoted } from '../controlData/ControlDataHelpers'
import kubevirtStandaloneTemplate from './kubevirt-standalone-template.hbs'

// Mirror CreateCluster.tsx helpers used by this template (`and` / `or` / `toK8sDnsLabel` /
// `yamlDoubleQuoted`). Namespace fallback is inlined in the template (no custom
// infraNamespace helper). SSH keys use double-quoted JSON scalars so newlines stay
// escaped on one line (js-yaml dump folds >80-char keys into mis-indented blocks).
// The standalone template is still unwired in CreateCluster; exercise the same
// generateSourceFromTemplate path the TemplateEditor will use when it is wired.
Handlebars.registerHelper('and', function (a, b) {
  return a && b
})
Handlebars.registerHelper('or', (...args: unknown[]) => {
  const values = args.slice(0, -1)
  return values.some(Boolean)
})
Handlebars.registerHelper('toK8sDnsLabel', toK8sDnsLabel)
Handlebars.registerHelper('yamlDoubleQuoted', yamlDoubleQuoted)

describe('kubevirt-standalone-template', () => {
  const template = Handlebars.compile(kubevirtStandaloneTemplate)

  const baseContext = {
    namespace: 'demo-sno',
    clusterName: 'demo-sno',
    pullSecret: '{"auths":{}}',
    pullSecretName: 'pull-secret',
    'ssh-publickey': 'ssh-rsa AAAAB3 demo',
    showSecrets: true,
    distributionVersion: '4.19.0',
    ocpMajorMinor: '4.19',
    goldenImagePvc: 'rhcos-golden-4.19',
    baseDomain: 'apps.example.com',
    controlPlaneReplicas: '1',
    cpCores: '4',
    cpMemory: '16',
    cpDiskSize: '100',
    cpStorageClass: 'ocs-storagecluster-ceph-rbd',
    mastersSchedulable: true,
    clusterNetworkCidr: '10.132.0.0/14',
    serviceNetworkCidr: '172.31.0.0/16',
    enableCCM: false,
    enableCSI: false,
    workerGroups: [],
    includeKlusterletAddonConfig: false,
  }

  it('renders CAPOA pod-networking resources with CCM disabled', () => {
    const yaml = template(baseContext)
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]

    const kinds = docs.map((d) => d.kind)
    expect(kinds).toEqual(
      expect.arrayContaining([
        'Namespace',
        'Secret',
        'Cluster',
        'KubevirtCluster',
        'KubevirtMachineTemplate',
        'OpenshiftAssistedControlPlane',
        'ManagedCluster',
      ])
    )
    expect(kinds).not.toContain('MachineDeployment')

    const oacp = docs.find((d) => d.kind === 'OpenshiftAssistedControlPlane')
    expect(oacp?.spec?.upgradePolicy).toBe('Unrestricted')
    expect(oacp?.spec?.config?.cloudControllerManager?.enabled).toBe(false)
    expect(oacp?.spec?.config?.csiDriver?.enabled).toBe(false)
    expect(oacp?.spec?.replicas).toBe(1)

    const cluster = docs.find((d) => d.kind === 'Cluster')
    expect(cluster?.metadata?.labels?.['cluster.x-k8s.io/watch-filter']).toBe('multicluster-engine')

    const kvCluster = docs.find((d) => d.kind === 'KubevirtCluster')
    expect(kvCluster?.spec?.infraClusterSecretRef).toBeUndefined()
    expect(kvCluster?.spec?.sshKeys).toEqual({ configRef: { name: 'demo-sno-ssh-keys' } })
    expect(docs.some((d) => d.kind === 'Secret' && d.metadata?.name === 'infra-cluster-credentials')).toBe(false)
    const sshSecret = docs.find((d) => d.kind === 'Secret' && d.type === 'cluster.x-k8s.io/secret')
    expect(sshSecret?.metadata?.name).toBe('demo-sno-ssh-keys')
    expect(sshSecret?.stringData?.pub).toBe('ssh-rsa AAAAB3 demo')

    const machine = docs.find((d) => d.kind === 'KubevirtMachineTemplate')
    const vm = machine?.spec?.template?.spec?.virtualMachineTemplate?.spec?.template
    expect(vm?.metadata?.annotations).toEqual({
      'kubevirt.io/allow-pod-bridge-network-live-migration': '',
    })
    expect(vm?.spec?.evictionStrategy).toBe('LiveMigrateIfPossible')
    expect(vm?.spec?.networks?.[0]).toEqual({
      name: 'default',
      pod: {},
    })
    expect(oacp?.spec?.config?.apiVIPs).toBeUndefined()
    expect(oacp?.spec?.config?.machineNetwork).toBeUndefined()
  })

  it('renders Multus and VIP fields for bridge networking', () => {
    const yaml = template({
      ...baseContext,
      isBridgeNetworking: true,
      apiVIP: '192.168.10.10',
      ingressVIP: '192.168.10.11',
      machineNetworkCidr: '192.168.10.0/24',
      bridgeNetworkName: 'tenant/vlan',
      enableCCM: true,
      ovnMtu: '1300',
      genevePort: '9880',
      workerGroups: [
        {
          workerGroupName: 'workers',
          workerReplicas: '1',
          workerCores: '4',
          workerMemory: '8',
          workerDiskSize: '100',
          workerStorageClass: 'ocs-storagecluster-ceph-rbd',
        },
      ],
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const oacp = docs.find((d) => d.kind === 'OpenshiftAssistedControlPlane')
    expect(oacp?.spec?.config?.apiVIPs).toEqual(['192.168.10.10'])
    expect(oacp?.spec?.config?.ingressVIPs).toEqual(['192.168.10.11'])
    expect(oacp?.spec?.config?.machineNetwork).toEqual([{ cidr: '192.168.10.0/24' }])
    expect(oacp?.spec?.config?.network?.ovnKubernetes).toBeUndefined()
    expect(oacp?.spec?.config?.cloudControllerManager?.enabled).toBe(false)

    const machines = docs.filter((d) => d.kind === 'KubevirtMachineTemplate')
    expect(machines).toHaveLength(2)
    for (const machine of machines) {
      const vm = machine.spec?.template?.spec?.virtualMachineTemplate?.spec?.template
      expect(vm?.metadata?.annotations).toBeUndefined()
      expect(vm?.spec?.evictionStrategy).toBeUndefined()
      expect(vm?.spec?.networks?.[0]).toEqual({
        name: 'default',
        multus: { networkName: 'tenant/vlan' },
      })
    }
  })

  it('omits the CAPK SSH secret when no public key is set', () => {
    const yaml = template({
      ...baseContext,
      'ssh-publickey': '',
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    expect(docs.some((d) => d.kind === 'Secret' && d.type === 'cluster.x-k8s.io/secret')).toBe(false)
    const kvCluster = docs.find((d) => d.kind === 'KubevirtCluster')
    expect(kvCluster?.spec?.sshKeys).toBeUndefined()
  })

  it('emits OVN, load balancer, CSI, and an optional secondary NIC for pod networking', () => {
    const yaml = template({
      ...baseContext,
      ovnMtu: '1300',
      genevePort: '9880',
      enableCCM: true,
      enableCSI: true,
      csiStorageClass: 'ocs-storagecluster-ceph-rbd',
      secondaryNetworkName: 'storage-network',
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const oacp = docs.find((d) => d.kind === 'OpenshiftAssistedControlPlane')
    expect(oacp?.spec?.config?.apiVIPs).toBeUndefined()
    expect(oacp?.spec?.config?.network?.ovnKubernetes).toEqual({ mtu: 1300, genevePort: 9880 })
    expect(oacp?.spec?.config?.cloudControllerManager?.enabled).toBe(true)
    expect(oacp?.spec?.config?.csiDriver).toEqual({
      enabled: true,
      infraStorageClass: 'ocs-storagecluster-ceph-rbd',
    })
    const machine = docs.find((d) => d.kind === 'KubevirtMachineTemplate')
    const spec = machine?.spec?.template?.spec?.virtualMachineTemplate?.spec?.template?.spec
    expect(spec?.networks).toEqual([
      { name: 'default', pod: {} },
      { name: 'secondary', multus: { networkName: 'storage-network' } },
    ])
    expect(spec?.domain?.devices?.interfaces).toEqual([
      { bridge: {}, name: 'default' },
      { bridge: {}, name: 'secondary' },
    ])
  })

  it('includes infra credentials and worker MachineDeployments when provided', () => {
    const yaml = template({
      ...baseContext,
      kubeconfig: 'dummy-kubeconfig-contents',
      externalInfraNamespace: 'kubevirt-vms',
      enableCSI: true,
      csiStorageClass: 'ocs-storagecluster-ceph-rbd',
      workerGroups: [
        {
          workerGroupName: 'workers',
          workerReplicas: '2',
          workerCores: '4',
          workerMemory: '8',
          workerDiskSize: '100',
          workerStorageClass: 'ocs-storagecluster-ceph-rbd',
        },
      ],
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const infraSecret = docs.find((d) => d.kind === 'Secret' && d.metadata?.name === 'infra-cluster-credentials')
    expect(infraSecret?.stringData?.namespace).toBe('kubevirt-vms')
    const kvCluster = docs.find((d) => d.kind === 'KubevirtCluster')
    expect(kvCluster?.spec?.infraClusterSecretRef).toEqual({
      name: 'infra-cluster-credentials',
      namespace: 'demo-sno',
    })
    expect(docs.some((d) => d.kind === 'MachineDeployment')).toBe(true)
    expect(docs.some((d) => d.kind === 'OpenshiftAssistedConfigTemplate')).toBe(true)

    const oacp = docs.find((d) => d.kind === 'OpenshiftAssistedControlPlane')
    expect(oacp?.spec?.config?.csiDriver).toEqual({
      enabled: true,
      infraStorageClass: 'ocs-storagecluster-ceph-rbd',
    })

    const workerOact = docs.find((d) => d.kind === 'OpenshiftAssistedConfigTemplate')
    expect(workerOact?.spec?.template?.spec?.sshAuthorizedKey).toBe('ssh-rsa AAAAB3 demo')

    const machines = docs.filter((d) => d.kind === 'KubevirtMachineTemplate')
    for (const machine of machines) {
      expect(machine.spec?.template?.spec?.virtualMachineTemplate?.metadata?.namespace).toBe('kubevirt-vms')
      expect(
        machine.spec?.template?.spec?.virtualMachineTemplate?.spec?.dataVolumeTemplates?.[0]?.spec?.source?.pvc
      ).toEqual({
        name: 'rhcos-golden-4.19',
        namespace: 'kubevirt-vms',
      })
    }
  })

  it('emits infra credentials and infraClusterSecretRef without an external namespace', () => {
    const yaml = template({
      ...baseContext,
      kubeconfig: 'dummy-kubeconfig-contents',
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const secret = docs.find((d) => d.kind === 'Secret' && d.metadata?.name === 'infra-cluster-credentials')
    expect(secret?.stringData?.kubeconfig).toContain('dummy-kubeconfig-contents')
    expect(secret?.stringData?.namespace).toBe('demo-sno')
    const kvCluster = docs.find((d) => d.kind === 'KubevirtCluster')
    expect(kvCluster?.spec?.infraClusterSecretRef).toEqual({
      name: 'infra-cluster-credentials',
      namespace: 'demo-sno',
    })
  })

  it('quotes storage class names that YAML would otherwise coerce', () => {
    const yaml = template({
      ...baseContext,
      cpStorageClass: 'true',
      enableCSI: true,
      csiStorageClass: 'on',
      workerGroups: [
        {
          workerGroupName: 'workers',
          workerReplicas: '1',
          workerCores: '4',
          workerMemory: '8',
          workerDiskSize: '100',
          workerStorageClass: '123',
        },
      ],
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const machines = docs.filter((d) => d.kind === 'KubevirtMachineTemplate')
    const storageNames = machines.map(
      (machine) =>
        machine.spec?.template?.spec?.virtualMachineTemplate?.spec?.dataVolumeTemplates?.[0]?.spec?.storage
          ?.storageClassName
    )
    expect(storageNames).toEqual(['true', '123'])
    expect(typeof storageNames[0]).toBe('string')
    expect(typeof storageNames[1]).toBe('string')
    const oacp = docs.find((d) => d.kind === 'OpenshiftAssistedControlPlane')
    expect(oacp?.spec?.config?.csiDriver?.infraStorageClass).toBe('on')
    expect(typeof oacp?.spec?.config?.csiDriver?.infraStorageClass).toBe('string')
  })

  it('serializes multi-line SSH through generateSourceFromTemplate without deferred snippets', () => {
    // Realistic RSA public key length (~380+); js-yaml dump would fold past lineWidth 80.
    const longKey = 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABgQC7' + 'x'.repeat(340) + ' user@host # "quoted comment"'
    expect(longKey.length).toBeGreaterThan(380)
    const multiLineKey = `${longKey}\nssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOtherKey user2@host\n`
    const expectedMultiLine = multiLineKey.replace(/\s+$/u, '')

    // Connection replacements normally defer multiline values as snippet keys; literalTemplateValue
    // keeps ssh-publickey as a raw string so yamlDoubleQuoted can serialize after escapeYAML.
    const controlData = [
      {
        id: 'connection',
        type: 'singleselect',
        active: 'cred-1',
        hasReplacements: true,
        availableMap: {
          'cred-1': {
            replacements: {
              'ssh-publickey': multiLineKey,
            },
          },
        },
      },
      {
        id: 'ssh-publickey',
        type: 'textarea',
        active: multiLineKey,
        literalTemplateValue: true,
      },
      { id: 'namespace', type: 'text', active: 'demo-sno' },
      { id: 'clusterName', type: 'text', active: 'demo-sno' },
      { id: 'pullSecret', type: 'textarea', active: '{"auths":{}}' },
      { id: 'pullSecretName', type: 'hidden', active: 'pull-secret' },
      { id: 'showSecrets', type: 'hidden', active: true },
      { id: 'distributionVersion', type: 'hidden', active: '4.19.0' },
      { id: 'goldenImagePvc', type: 'text', active: 'rhcos-golden-4.19' },
      { id: 'baseDomain', type: 'text', active: 'apps.example.com' },
      { id: 'controlPlaneReplicas', type: 'hidden', active: '1' },
      { id: 'cpCores', type: 'number', active: '4' },
      { id: 'cpMemory', type: 'number', active: '16' },
      { id: 'cpDiskSize', type: 'number', active: '100' },
      { id: 'cpStorageClass', type: 'combobox', active: 'true' },
      { id: 'mastersSchedulable', type: 'hidden', active: true },
      { id: 'clusterNetworkCidr', type: 'text', active: '10.132.0.0/14' },
      { id: 'serviceNetworkCidr', type: 'text', active: '172.31.0.0/16' },
      { id: 'enableCCM', type: 'hidden', active: false },
      { id: 'enableCSI', type: 'hidden', active: false },
      { id: 'includeKlusterletAddonConfig', type: 'hidden', active: false },
      {
        id: 'workerGroups',
        type: 'group',
        active: [
          [
            { id: 'workerGroupName', type: 'text', active: 'workers' },
            { id: 'workerReplicas', type: 'number', active: '1' },
            { id: 'workerCores', type: 'number', active: '4' },
            { id: 'workerMemory', type: 'number', active: '8' },
            { id: 'workerDiskSize', type: 'number', active: '100' },
            { id: 'workerStorageClass', type: 'combobox', active: '123' },
          ],
        ],
      },
    ]

    const { templateYAML, templateObject } = generateSourceFromTemplate(template, controlData, [])
    expect(templateYAML).not.toMatch(/____ssh-publickey/)
    expect(templateYAML).toMatch(/sshAuthorizedKey:\s+"/)
    expect(templateYAML).not.toMatch(/sshAuthorizedKey:\s+"[^"]*\n/)

    type TemplateResource = { $raw?: Record<string, any> }
    const parsed = templateObject as Record<string, TemplateResource[] | undefined>
    const oacp = parsed.OpenshiftAssistedControlPlane?.[0]?.$raw
    expect(oacp?.spec?.config?.sshAuthorizedKey).toBe(expectedMultiLine)
    expect(oacp?.spec?.openshiftAssistedConfigSpec?.sshAuthorizedKey).toBe(expectedMultiLine)
    const sshSecret = parsed.Secret?.find((item) => item.$raw?.type === 'cluster.x-k8s.io/secret')?.$raw
    expect(sshSecret?.metadata?.name).toBe('demo-sno-ssh-keys')
    expect(sshSecret?.stringData?.pub).toBe(expectedMultiLine)
    expect(parsed.KubevirtCluster?.[0]?.$raw?.spec?.sshKeys).toEqual({
      configRef: { name: 'demo-sno-ssh-keys' },
    })

    const workerOact = parsed.OpenshiftAssistedConfigTemplate?.[0]?.$raw
    expect(workerOact?.spec?.template?.spec?.sshAuthorizedKey).toBe(expectedMultiLine)

    const machines = (parsed.KubevirtMachineTemplate || []).map((item) => item.$raw)
    const storageNames = machines.map(
      (machine) =>
        machine?.spec?.template?.spec?.virtualMachineTemplate?.spec?.dataVolumeTemplates?.[0]?.spec?.storage
          ?.storageClassName
    )
    expect(storageNames).toEqual(['true', '123'])
  })

  it('bounds worker deployment names to the 63-character Kubernetes label limit', () => {
    const clusterName = 'a'.repeat(40)
    const workerGroupName = 'b'.repeat(40)
    const expected = toK8sDnsLabel(clusterName, workerGroupName)
    expect(expected.length).toBeLessThanOrEqual(63)

    const yaml = template({
      ...baseContext,
      clusterName,
      workerGroups: [
        {
          workerGroupName,
          workerReplicas: '1',
          workerCores: '4',
          workerMemory: '8',
          workerDiskSize: '100',
          workerStorageClass: 'ocs-storagecluster-ceph-rbd',
        },
      ],
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const md = docs.find((d) => d.kind === 'MachineDeployment')
    expect(md?.metadata?.name).toBe(expected)
    expect(md?.spec?.selector?.matchLabels?.['cluster.x-k8s.io/deployment-name']).toBe(expected)
    expect(md?.spec?.template?.metadata?.labels?.['cluster.x-k8s.io/deployment-name']).toBe(expected)
    expect(md?.spec?.template?.spec?.bootstrap?.configRef?.name).toBe(expected)
    expect(md?.spec?.template?.spec?.infrastructureRef?.name).toBe(expected)
  })

  it('uses the chosen pull secret name on the Secret and every pullSecretRef', () => {
    const yaml = template({
      ...baseContext,
      pullSecretName: 'cluster-pull',
      workerGroups: [
        {
          workerGroupName: 'workers',
          workerReplicas: '1',
          workerCores: '4',
          workerMemory: '8',
          workerDiskSize: '100',
          workerStorageClass: 'ocs-storagecluster-ceph-rbd',
        },
      ],
    })
    const docs = jsyaml.loadAll(yaml).filter(Boolean) as Record<string, any>[]
    const pullSecret = docs.find((d) => d.kind === 'Secret' && d.type === 'kubernetes.io/dockerconfigjson')
    expect(pullSecret?.metadata?.name).toBe('cluster-pull')

    const oacp = docs.find((d) => d.kind === 'OpenshiftAssistedControlPlane')
    expect(oacp?.spec?.config?.pullSecretRef?.name).toBe('cluster-pull')
    expect(oacp?.spec?.openshiftAssistedConfigSpec?.pullSecretRef?.name).toBe('cluster-pull')

    const workerConfig = docs.find((d) => d.kind === 'OpenshiftAssistedConfigTemplate')
    expect(workerConfig?.spec?.template?.spec?.pullSecretRef?.name).toBe('cluster-pull')
  })

  const pullSecretSourceControls = (pullSecret: Record<string, unknown>, replacements: Record<string, string>) => [
    {
      id: 'connection',
      type: 'singleselect',
      active: 'cred-1',
      hasReplacements: true,
      availableMap: { 'cred-1': { replacements } },
    },
    { id: 'ssh-publickey', type: 'textarea', active: 'ssh-rsa AAAAB3 demo', literalTemplateValue: true },
    { id: 'namespace', type: 'text', active: 'demo-sno' },
    { id: 'clusterName', type: 'text', active: 'demo-sno' },
    pullSecret,
    { id: 'pullSecretName', type: 'hidden', active: 'pull-secret' },
    { id: 'pullSecretIsNew', type: 'hidden', active: pullSecret.pullSecretSource === 'new' },
    { id: 'showSecrets', type: 'hidden', active: true },
    { id: 'distributionVersion', type: 'hidden', active: '4.19.0' },
    { id: 'goldenImagePvc', type: 'text', active: 'rhcos-golden-4.19' },
    { id: 'baseDomain', type: 'text', active: 'apps.example.com' },
    { id: 'controlPlaneReplicas', type: 'hidden', active: '1' },
    { id: 'cpCores', type: 'number', active: '4' },
    { id: 'cpMemory', type: 'number', active: '16' },
    { id: 'cpDiskSize', type: 'number', active: '100' },
    { id: 'cpStorageClass', type: 'combobox', active: 'true' },
    { id: 'mastersSchedulable', type: 'hidden', active: true },
    { id: 'clusterNetworkCidr', type: 'text', active: '10.132.0.0/14' },
    { id: 'serviceNetworkCidr', type: 'text', active: '172.31.0.0/16' },
    { id: 'enableCCM', type: 'hidden', active: false },
    { id: 'enableCSI', type: 'hidden', active: false },
    { id: 'includeKlusterletAddonConfig', type: 'hidden', active: false },
    {
      id: 'workerGroups',
      type: 'group',
      active: [
        [
          { id: 'workerGroupName', type: 'text', active: 'workers' },
          { id: 'workerReplicas', type: 'number', active: '1' },
          { id: 'workerCores', type: 'number', active: '4' },
          { id: 'workerMemory', type: 'number', active: '8' },
          { id: 'workerDiskSize', type: 'number', active: '100' },
          { id: 'workerStorageClass', type: 'combobox', active: '123' },
        ],
      ],
    },
  ]

  it('renders compact pull-secret JSON when the credential has no pull secret replacement', () => {
    const pretty = `{
  "auths": {
    "registry.example.com": {
      "email": "o'brien@example.com"
    }
  }
}`
    const compact = JSON.stringify(JSON.parse(pretty))
    const pullSecret = {
      id: 'pullSecret',
      type: 'custom',
      active: compact,
      pullSecretSource: 'existing',
      literalTemplateValue: true,
      skipYAMLEscape: true,
    }
    const { templateYAML } = generateSourceFromTemplate(
      template,
      pullSecretSourceControls(pullSecret, { kubeconfig: 'apiVersion: v1' }),
      []
    )
    const docs = jsyaml.loadAll(templateYAML).filter(Boolean) as Record<string, any>[]
    const secret = docs.find((doc) => doc.kind === 'Secret' && doc.type === 'kubernetes.io/dockerconfigjson')
    expect(secret?.stringData?.['.dockerconfigjson']).toBe(compact)
    expect(secret?.stringData?.['.dockerconfigjson']).toContain("o'brien")
    expect(pullSecret.active).toBe(compact)
    expect(Array.isArray(pullSecret.active)).toBe(false)
  })

  it('does not substitute the credential pull secret when the user adds a new secret', () => {
    const credentialSecret = '{"auths":{"registry.example.com":{"auth":"CREDENTIAL_PULL_SECRET_MARKER"}}}'
    const pullSecret = {
      id: 'pullSecret',
      type: 'custom',
      active: '',
      pullSecretSource: 'new',
      literalTemplateValue: true,
      skipYAMLEscape: true,
    }
    const { templateYAML } = generateSourceFromTemplate(
      template,
      pullSecretSourceControls(pullSecret, { pullSecret: credentialSecret }),
      []
    )
    expect(templateYAML).not.toContain('CREDENTIAL_PULL_SECRET_MARKER')
    expect(pullSecret.active).toBe('')
    expect(Array.isArray(pullSecret.active)).toBe(false)
  })

  it('annotates a user-entered pull secret and leaves a credential pull secret unmarked', () => {
    const marked = jsyaml.loadAll(template({ ...baseContext, pullSecretIsNew: true })).filter(Boolean) as Record<
      string,
      any
    >[]
    const markedSecret = marked.find((doc) => doc.kind === 'Secret' && doc.type === 'kubernetes.io/dockerconfigjson')
    expect(markedSecret?.metadata?.annotations?.['cluster.open-cluster-management.io/user-defined-pull-secret']).toBe(
      'true'
    )

    const unmarked = jsyaml.loadAll(template(baseContext)).filter(Boolean) as Record<string, any>[]
    const plainSecret = unmarked.find((doc) => doc.kind === 'Secret' && doc.type === 'kubernetes.io/dockerconfigjson')
    expect(
      plainSecret?.metadata?.annotations?.['cluster.open-cluster-management.io/user-defined-pull-secret']
    ).toBeUndefined()
  })

  it('marks ManagedCluster with a provisioner annotation import-controller will not rewrite', () => {
    const docs = jsyaml.loadAll(template(baseContext)).filter(Boolean) as Record<string, any>[]
    const managedCluster = docs.find((d) => d.kind === 'ManagedCluster')
    expect(managedCluster?.metadata?.annotations?.['cluster.open-cluster-management.io/provisioner']).toBe(
      'capoa-kubevirt'
    )
    expect(managedCluster?.metadata?.annotations?.['import.open-cluster-management.io/capoa-cluster-deployment']).toBe(
      'demo-sno/demo-sno'
    )
    expect(managedCluster?.metadata?.annotations?.['open-cluster-management/created-via']).toBeUndefined()

    const separateNamespace = jsyaml
      .loadAll(template({ ...baseContext, namespace: 'capi-ns', clusterName: 'demo' }))
      .filter(Boolean) as Record<string, any>[]
    const separateCluster = separateNamespace.find((doc) => doc.kind === 'ManagedCluster')
    expect(separateCluster?.metadata?.annotations?.['import.open-cluster-management.io/capoa-cluster-deployment']).toBe(
      'capi-ns/demo'
    )
  })
})
