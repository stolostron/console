/* Copyright Contributors to the Open Cluster Management project */
import { render, screen, waitFor, within } from '@testing-library/react'
import { generatePath, MemoryRouter, Route, Routes } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { v4 as uuidv4 } from 'uuid'
import { managedClusterAddonsState } from '../../../../../atoms'
import { nockCreate, nockIgnoreApiPaths, nockIgnoreRBAC, nockManagedClusterView } from '../../../../../lib/nock-util'
import { waitForNocks, waitForNotText, waitForText } from '../../../../../lib/test-util'
import { NavigationPath } from '../../../../../NavigationPath'
import { ManagedClusterAddOn } from '../../../../../resources'
import {
  useSearchResultItemsLazyQuery,
  useSearchResultRelatedItemsLazyQuery,
} from '../../../../Search/search-sdk/search-sdk'
import PolicyTemplateYaml from '../PolicyTemplateYaml'
import { PolicyTemplateDetails } from './PolicyTemplateDetails'
import { PolicyTemplateDetailsPage } from './PolicyTemplateDetailsPage'

// Mock UUID v4 to return predictable values during testing
jest.mock('uuid', () => ({
  v4: jest.fn(),
}))

const mockUuidV4 = jest.mocked(uuidv4 as () => string)
const MOCKED_UUID_1 = 'MOCKED_UUID_1'
const MOCKED_UUID_2 = 'MOCKED_UUID_2'
const MOCKED_UUID_3 = 'MOCKED_UUID_3'

jest.mock('../../../../../components/YamlEditor', () => {
  return function YamlEditor() {
    return <div>Yaml Editor Open</div>
  }
})
jest.mock('../../../../Search/search-sdk/search-sdk')

const getCanUserCreateMCVReq = {
  apiVersion: 'authorization.k8s.io/v1',
  kind: 'SelfSubjectAccessReview',
  metadata: {},
  spec: {
    resourceAttributes: {
      resource: 'managedclusterviews',
      verb: 'create',
      group: 'view.open-cluster-management.io',
    },
  },
}

const getCanUserCreateMCVRes = {
  kind: 'SelfSubjectAccessReview',
  apiVersion: 'authorization.k8s.io/v1',
  spec: {
    resourceAttributes: {
      verb: 'create',
      group: 'view.open-cluster-management.io',
      resource: 'managedclusterviews',
    },
  },
  status: {
    allowed: true,
    reason:
      'RBAC: allowed by ClusterRoleBinding "cluster-admins" of ClusterRole "cluster-admin" to Group "system:cluster-admins"',
  },
}

const configPolicyScope = {
  name: 'config-policy',
  resource: 'configurationpolicy.v1.policy.open-cluster-management.io',
  namespace: 'test-cluster',
}

const configPolicyStatus = {
  conditions: [
    {
      message: 'Watching resources successfully',
      reason: 'GetResourceProcessing',
      status: 'True',
      type: 'Processing',
    },
  ],
  result: {
    apiVersion: 'policy.open-cluster-management.io/v1',
    kind: 'ConfigurationPolicy',
    metadata: {
      labels: {
        'cluster-name': 'test-cluster',
        'cluster-namespace': 'test-cluster',
        'policy.open-cluster-management.io/cluster-name': 'test-cluster',
        'policy.open-cluster-management.io/cluster-namespace': 'test-cluster',
      },
      name: 'config-policy',
      namespace: 'test-cluster',
      uid: '36c5e139-0982-428f-9248-7da6fc3d97e2',
    },
    spec: {
      namespaceSelector: { exclude: ['kube-*'], include: ['default'] },
      'object-templates': [
        {
          complianceType: 'musthave',
          objectDefinition: { apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'test' } },
        },
      ],
      remediationAction: 'inform',
      severity: 'low',
    },
    status: {
      compliancyDetails: [
        {
          Compliant: 'Compliant',
          Validity: {},
          conditions: [
            {
              lastTransitionTime: '2022-02-22T13:32:41Z',
              message: 'namespaces [test] found as specified, therefore this Object template is compliant',
              reason: 'K8s `must have` object already exists',
              status: 'True',
              type: 'notification',
            },
          ],
        },
      ],
      compliant: 'Compliant',
      relatedObjects: [
        {
          compliant: 'Compliant',
          object: { apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'test' } },
          reason: 'Resource found as expected',
          cluster: 'test-cluster',
        },
      ],
    },
  },
}

const oppolScope = {
  name: 'oppol-no-group',
  namespace: 'local-cluster',
  resource: 'operatorpolicy.v1beta1.policy.open-cluster-management.io',
}

const oppolStatus: Record<string, unknown> = {
  conditions: [
    {
      message: 'Watching resources successfully',
      reason: 'GetResourceProcessing',
      status: 'True',
      type: 'Processing',
    },
  ],
  result: {
    apiVersion: 'policy.open-cluster-management.io/v1beta1',
    kind: 'OperatorPolicy',
    metadata: {
      labels: {
        'cluster-name': 'local-cluster',
        'cluster-namespace': 'local-cluster',
        'policy.open-cluster-management.io/cluster-name': 'local-cluster',
        'policy.open-cluster-management.io/cluster-namespace': 'local-cluster',
        'policy.open-cluster-management.io/policy': 'open-cluster-management-global-set.jk-quay-test',
      },
      name: 'oppol-no-group',
      namespace: 'local-cluster',
    },
    spec: {
      complianceType: 'musthave',
      remediationAction: 'enforce',
      severity: 'medium',
      subscription: {
        channel: 'stable-3.8',
        name: 'quay-operator',
        namespace: 'operator-policy-testns',
        source: 'redhat-operators',
        sourceNamespace: 'openshift-marketplace',
        startingCSV: 'quay-operator.v3.8.1',
      },
    },
    status: {
      compliant: 'Compliant',
      conditions: [
        {
          message: 'CatalogSource was found',
          reason: 'CatalogSourcesFound',
          status: 'False',
          type: 'CatalogSourcesUnhealthy',
        },
        {
          message: 'ClusterServiceVersion - install strategy completed with no errors',
          reason: 'InstallSucceeded',
          status: 'True',
          type: 'ClusterServiceVersionCompliant',
        },
        {
          message:
            'Compliant; the OperatorGroup matches what is required by the policy, the Subscription matches what is required by the policy, no InstallPlans requiring approval were found, ClusterServiceVersion - install strategy completed with no errors, all operator Deployments have their minimum availability, CatalogSource was found',
          reason: 'Compliant',
          status: 'True',
          type: 'Compliant',
        },
        {
          message: 'all operator Deployments have their minimum availability',
          reason: 'DeploymentsAvailable',
          status: 'True',
          type: 'DeploymentCompliant',
        },
        {
          message: 'no InstallPlans requiring approval were found',
          reason: 'NoInstallPlansRequiringApproval',
          status: 'True',
          type: 'InstallPlanCompliant',
        },
        {
          message: 'the OperatorGroup matches what is required by the policy',
          reason: 'OperatorGroupMatches',
          status: 'True',
          type: 'OperatorGroupCompliant',
        },
        {
          message: 'the Subscription matches what is required by the policy',
          reason: 'SubscriptionMatches',
          status: 'True',
          type: 'SubscriptionCompliant',
        },
        {
          message: 'message: no CRDs were found for the operator',
          reason: 'RelevantCRDNotFound',
          status: 'True',
          type: 'CustomResourceDefinitionCompliant',
        },
      ],
      relatedObjects: [
        {
          compliant: 'Compliant',
          object: {
            apiVersion: 'operators.coreos.com/v1alpha1',
            kind: 'CatalogSource',
            metadata: {
              name: 'redhat-operators',
              namespace: 'openshift-marketplace',
            },
          },
          reason: 'Resource found as expected',
        },
        {
          compliant: 'Compliant',
          object: {
            apiVersion: 'operators.coreos.com/v1alpha1',
            kind: 'ClusterServiceVersion',
            metadata: {
              name: 'quay-operator.v3.8.15',
              namespace: 'operator-policy-testns',
            },
          },
          reason: 'InstallSucceeded',
        },
        {
          compliant: 'UnknownCompliancy',
          object: {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: {
              name: 'quay-operator.v3.8.15',
              namespace: 'operator-policy-testns',
            },
          },
          reason: 'Deployment Available',
        },
        {
          object: {
            apiVersion: 'operators.coreos.com/v1alpha1',
            kind: 'InstallPlan',
            metadata: {
              name: 'install-4ftch',
              namespace: 'operator-policy-testns',
            },
          },
          reason: 'The InstallPlan is Complete',
        },
        {
          object: {
            apiVersion: 'operators.coreos.com/v1alpha1',
            kind: 'InstallPlan',
            metadata: {
              name: 'install-w7zpm',
              namespace: 'operator-policy-testns',
            },
          },
          reason: 'The InstallPlan is Complete',
        },
        {
          compliant: 'Compliant',
          object: {
            apiVersion: 'operators.coreos.com/v1',
            kind: 'OperatorGroup',
            metadata: {
              name: 'operator-policy-testns-k5pvq',
              namespace: 'operator-policy-testns',
            },
          },
          reason: 'Resource found as expected',
        },
        {
          compliant: 'Compliant',
          object: {
            apiVersion: 'operators.coreos.com/v1alpha1',
            kind: 'Subscription',
            metadata: {
              name: 'quay-operator',
              namespace: 'operator-policy-testns',
            },
          },
          reason: 'Resource found as expected',
        },
      ],
    },
  },
}

const vapbScope = {
  name: 'gatekeeper-k8srequiredlabels-ns-must-have-gk',
  resource: 'validatingadmissionpolicybinding.v1.admissionregistration.k8s.io',
}

const vapbStatus = {
  conditions: [
    {
      message: 'Watching resources successfully',
      reason: 'GetResourceProcessing',
      status: 'True',
      type: 'Processing',
    },
  ],
  result: {
    apiVersion: 'admissionregistration.k8s.io/v1',
    kind: 'ValidatingAdmissionPolicyBinding',
    metadata: {
      labels: {
        'cluster-name': 'local-cluster',
        'cluster-namespace': 'local-cluster',
        'policy.open-cluster-management.io/cluster-name': 'local-cluster',
        'policy.open-cluster-management.io/cluster-namespace': 'local-cluster',
      },
      name: 'gatekeeper-k8srequiredlabels-ns-must-have-gk',
    },
    spec: {
      policyName: 'gatekeeper-k8srequiredlabels',
      validationActions: ['Deny'],
      paramRef: { name: 'pod-1', namespace: 'test1' },
    },
  },
}

describe('Policy Template Details Page', () => {
  beforeEach(() => {
    // Reset the mock before each test
    mockUuidV4.mockReset()

    nockIgnoreApiPaths()
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [
                {
                  _hubClusterResource: 'true',
                  _ownedByGatekeeper: 'true',
                  _uid: 'local-cluster/acc7a127-8af9-4f66-ae6a-2bdbfe022e1a',
                  apigroup: 'admissionregistration.k8s.io',
                  apiversion: 'v1',
                  cluster: 'local-cluster',
                  created: '2024-10-28T15:15:59Z',
                  kind: 'ValidatingAdmissionPolicyBinding',
                  kind_plural: 'validatingadmissionpolicybindings',
                  name: 'gatekeeper-k8srequiredlabels-ns-must-have-gk',
                  policyName: 'gatekeeper-k8srequiredlabels',
                  validationActions: 'deny',
                },
              ],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              related: [
                {
                  kind: 'Namespace',
                  items: [
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/a9c329fb-db5b-4514-8688-01862b16d22f'],
                      _uid: 'local-cluster/6cdec79f-980f-4947-95ab-3ce9789b270f',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      created: '2024-10-31T11:10:45Z',
                      kind: 'Namespace',
                      kind_plural: 'namespaces',
                      label:
                        'kubernetes.io/metadata.name=openshift-etcd-operator; olm.operatorgroup.uid/4a2d0c68-f76d-4078-8ed6-26f586a3cc75=; openshift.io/cluster-monitoring=true; openshift.io/run-level=0; pod-security.kubernetes.io/audit=restricted; pod-security.kubernetes.io/enforce=restricted; pod-security.kubernetes.io/warn=restricted',
                      name: 'openshift-etcd-operator',
                      status: 'Active',
                    },
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/97c60893-ea66-47ac-8e2f-0c191246ad32'],
                      _uid: 'local-cluster/b56b0432-75f8-4440-ac53-86a993c3c2f6',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      created: '2024-10-31T11:10:45Z',
                      kind: 'Namespace',
                      kind_plural: 'namespaces',
                      name: 'my-app',
                      status: 'Active',
                    },
                  ],
                },
                {
                  kind: 'ClusterPolicyReport',
                  items: [
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['test-cluster/6cdec79f-980f-4947-95ab-3ce9789b270f'],
                      _uid: 'test-cluster/436cd10e-a08b-4afd-a42e-e2d608eb7dca',
                      apigroup: 'wgpolicyk8s.io',
                      apiversion: 'v1alpha2',
                      category: '',
                      cluster: 'local-cluster',
                      created: '2024-10-31T16:23:15Z',
                      critical: '0',
                      important: '0',
                      kind: 'ClusterPolicyReport',
                      kind_plural: 'clusterpolicyreports',
                      label: 'app.kubernetes.io/managed-by=kyverno',
                      low: '0',
                      moderate: '0',
                      name: '6cdec79f-980f-4947-95ab-3ce9789b270f',
                      numRuleViolations: '1',
                      _policyViolationCounts: 'require-owner-labels=1',
                      policy: 'require-owner-labels',
                      rules: 'k-kafka-address; require-labels',
                      scope: 'e2e-rbac-test-1',
                    },
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['test-cluster/b56b0432-75f8-4440-ac53-86a993c3c2f6'],
                      _uid: 'test-cluster/97c60893-ea66-47ac-8e2f-0c191246ad32',
                      apigroup: 'wgpolicyk8s.io',
                      apiversion: 'v1alpha2',
                      category: '',
                      cluster: 'local-cluster',
                      created: '2024-10-31T16:23:15Z',
                      critical: '0',
                      important: '0',
                      kind: 'ClusterPolicyReport',
                      kind_plural: 'clusterpolicyreports',
                      label: 'app.kubernetes.io/managed-by=kyverno',
                      low: '0',
                      moderate: '0',
                      name: 'b56b0432-75f8-4440-ac53-86a993c3c2f6',
                      numRuleViolations: '1',
                      _policyViolationCounts: 'require-owner-labels=1',
                      rules: 'rule-kafka-address; require-labels',
                      scope: 'e2e-rbac-test-1',
                    },
                  ],
                },
                {
                  kind: 'ConfigMap',
                  items: [
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/8fc338fa-0591-44da-8a06-98ea7d74a7f7'],
                      _uid: 'local-cluster/21a57360-61f4-440b-8fbc-b6df5fed554b',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      created: '2024-12-05T20:11:54Z',
                      kind: 'ConfigMap',
                      kind_plural: 'configmaps',
                      label:
                        'app.kubernetes.io/managed-by=kyverno; generate.kyverno.io/policy-name=zk-kafka-address; generate.kyverno.io/policy-namespace=; generate.kyverno.io/rule-name=rule-kafka-address; generate.kyverno.io/trigger-group=; generate.kyverno.io/trigger-kind=Namespace; generate.kyverno.io/trigger-namespace=; generate.kyverno.io/trigger-uid=119a8c80-3630-48ff-8e70-371670479d52; generate.kyverno.io/trigger-version=v1; somekey=somevalue',
                      name: 'zk-kafka-address',
                      namespace: 'test2',
                    },
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/8fc338fa-0591-44da-8a06-98ea7d74a7f7'],
                      _uid: 'local-cluster/04eb82db-c4a9-40ea-9c5e-c507c27638aa',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      created: '2024-12-05T20:11:58Z',
                      kind: 'ConfigMap',
                      kind_plural: 'configmaps',
                      label:
                        'app.kubernetes.io/managed-by=kyverno; generate.kyverno.io/policy-name=zk-kafka-address; generate.kyverno.io/policy-namespace=; generate.kyverno.io/rule-name=rule-kafka-address; generate.kyverno.io/trigger-group=; generate.kyverno.io/trigger-kind=Namespace; generate.kyverno.io/trigger-namespace=; generate.kyverno.io/trigger-uid=3ee7223d-20f2-4700-aadc-acd3c741e587; generate.kyverno.io/trigger-version=v1; somekey=somevalue',
                      name: 'zk-kafka-address',
                      namespace: 'test3',
                    },
                  ],
                  __typename: 'SearchRelatedResult',
                },
              ],
            },
          ],
          loading: false,
          error: undefined,
        },
      },
    ])()
  })
  test('Should render Policy Template Details Page', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/test-cluster/' +
      'policy.open-cluster-management.io/v1/ConfigurationPolicy/config-policy'
    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', configPolicyScope, configPolicyStatus)
    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )
    // Wait for delete resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    // wait for page load - looking for breadcrumb items
    await waitForText('Policies')
    await waitForText('parent-policy')
    await waitForText('config-policy', true) // config-policy is in breadcrumb and also the page header - so set multipleAllowed prop to true

    await waitForText('ConfigurationPolicy details')

    await waitForText('test-cluster')
    await waitForText('ConfigurationPolicy')

    // wait for related resources table to load correctly
    await waitForText('Related resources')
    await waitForText('test')
    expect(screen.getByRole('link', { name: 'test' })).toBeInTheDocument()
    await waitForText('v1')
    await waitForText('No violations', true)
    await waitForText('Resource found as expected')

    // wait for template yaml to load correctly
    await waitForText('YAML')
    const yamlButton = container.querySelectorAll('.pf-c-nav__link')
    expect(yamlButton).not.toBeNull()

    screen
      .getByRole('tab', {
        name: /yaml/i,
      })
      .click()

    await waitForText('Yaml Editor Open')

    // Check violation badge
    const heading = screen.getByRole('heading', {
      name: 'CP config-policy No violations',
    })
    within(heading).getByText('No violations')
  })

  test('Should render Policy Template Details Page content correctly in hosted mode', async () => {
    const clusterName = 'customer-cluster'
    const hostingClusterName = 'hosting-cluster'
    const installNamespace = `${clusterName}-hosted`
    const path =
      `/multicloud/governance/policies/details/test/parent-policy/template/${clusterName}/` +
      'policy.open-cluster-management.io/v1/ConfigurationPolicy/config-policy'

    // Add one irrelevant addon not in hosted mode to ensure it gets ignored.
    const mockManagedClusterAddOnWork: ManagedClusterAddOn = {
      apiVersion: 'addon.open-cluster-management.io/v1alpha1',
      kind: 'ManagedClusterAddOn',
      metadata: {
        name: 'work-manager',
        namespace: clusterName,
      },
      spec: {},
    }
    const mockManagedClusterAddOnPolicy: ManagedClusterAddOn = {
      apiVersion: 'addon.open-cluster-management.io/v1alpha1',
      kind: 'ManagedClusterAddOn',
      metadata: {
        name: 'governance-policy-framework',
        namespace: clusterName,
        annotations: {
          'addon.open-cluster-management.io/hosting-cluster-name': hostingClusterName,
        },
      },
      spec: {
        installNamespace: installNamespace,
      },
    }

    const mockManagedClusterAddOn: Record<string, ManagedClusterAddOn[]> = {}
    mockManagedClusterAddOn[clusterName] = [mockManagedClusterAddOnWork, mockManagedClusterAddOnPolicy]

    const hostedScope = { ...configPolicyScope, namespace: installNamespace }
    const hostedStatus = JSON.parse(JSON.stringify(configPolicyStatus))
    hostedStatus.result.metadata.namespace = installNamespace
    hostedStatus.result.metadata.labels = {
      'cluster-name': clusterName,
      'cluster-namespace': installNamespace,
      'policy.open-cluster-management.io/cluster-name': clusterName,
      'policy.open-cluster-management.io/cluster-namespace': installNamespace,
    }

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, hostingClusterName, hostedScope, hostedStatus)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, mockManagedClusterAddOn)
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for the get resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    await waitForText('ConfigurationPolicy details')

    // Verify the template description section
    // Ensure the hosting cluster name isn't shown as the cluster name
    await waitForText(clusterName)
    await waitForText('ConfigurationPolicy')
    await waitForText('test')

    const name = screen.getByRole('link', { name: 'test' })
    expect(name.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=${clusterName}&kind=Namespace&apiversion=v1&name=test`
    )

    // Check violation badge
    const heading = screen.getByRole('heading', {
      name: 'CP config-policy No violations',
    })
    within(heading).getByText('No violations')
  })

  test('Should render Policy Template Details Page content correctly with Gatekeeper content', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/test-cluster/' +
      'constraints.gatekeeper.sh/v1beta1/K8sRequiredLabels/ns-must-have-gk'

    const gkScope = {
      name: 'ns-must-have-gk',
      resource: 'k8srequiredlabels.v1beta1.constraints.gatekeeper.sh',
    }

    const gkStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'constraints.gatekeeper.sh/v1beta1',
        kind: 'K8sRequiredLabels',
        metadata: {
          labels: {
            'cluster-name': 'test-cluster',
            'cluster-namespace': 'test-cluster',
            'policy.open-cluster-management.io/cluster-name': 'test-cluster',
            'policy.open-cluster-management.io/cluster-namespace': 'test-cluster',
            'policy.open-cluster-management.io/policy': 'open-cluster-management-global-set.gk-policy',
          },
          name: 'ns-must-have-gk',
        },
        spec: {
          enforcementAction: 'warn',
          match: {
            kinds: [{ apiGroups: ['networking.k8s.io', 'my-system.sh'], kinds: ['app'] }, { kinds: ['Pod'] }],
          },
          parameters: { labels: ['gatekeeper'] },
        },
        status: {
          auditTimestamp: '2023-04-19T14:36:50Z',
          byPod: [
            {
              constraintUID: '920387b5-5976-48d5-a51b-4a74db008dfa',
              enforced: true,
              id: 'gatekeeper-audit-7457d48b6c-rtjtf',
              observedGeneration: 1,
              operations: ['audit', 'status'],
            },
            {
              constraintUID: '920387b5-5976-48d5-a51b-4a74db008dfa',
              enforced: true,
              id: 'gatekeeper-controller-manager-758949dcb9-2vrrg',
              observedGeneration: 1,
              operations: ['webhook'],
            },
            {
              constraintUID: '920387b5-5976-48d5-a51b-4a74db008dfa',
              enforced: true,
              id: 'gatekeeper-controller-manager-758949dcb9-pxwll',
              observedGeneration: 1,
              operations: ['webhook'],
            },
          ],
          totalViolations: 2,
          violations: [
            {
              enforcementAction: 'warn',
              group: '',
              kind: 'Namespace',
              message: 'you must provide labels: {"gatekeeper"}',
              name: 'default',
              version: 'v1',
            },
            {
              enforcementAction: 'warn',
              group: '',
              kind: 'Namespace',
              message: 'you must provide labels: {"gatekeeper"}',
              name: 'default-broker',
              version: 'v1',
            },
          ],
        },
      },
    }

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', gkScope, gkStatus)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for the get resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    await waitForText('K8sRequiredLabels details')

    // Verify the template description section
    await waitForText('ns-must-have-gk', true)
    await waitForText('K8sRequiredLabels')

    await waitForText('Audit violations')

    expect(within(screen.getByText('Audit violations')).getByText('2')).toBeInTheDocument()

    await waitForText('Audit violations')

    expect(within(screen.getByText('Audit violations')).getByText('2')).toBeInTheDocument()

    const firstRowName = screen.getByRole('link', { name: 'default' })
    expect(firstRowName.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=test-cluster&kind=Namespace&apiversion=v1&name=default`
    )

    const SecondRowName = screen.getByRole('link', {
      name: 'default-broker',
    })
    expect(SecondRowName.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=test-cluster&kind=Namespace&apiversion=v1&name=default-broker`
    )

    await waitForText('Constraint Template')
    const constraintTempalteLink = screen.getByRole('link', {
      name: 'k8srequiredlabels',
    })
    expect(constraintTempalteLink.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=test-cluster&kind=ConstraintTemplate&apiversion=templates.gatekeeper.sh%2Fv1&name=k8srequiredlabels`
    )

    // Verify the generated ValidatingAdmissionPolicyBinding
    await waitForText('gatekeeper-k8srequiredlabels-ns-must-have-gk')
    await waitForText('Validating Admission Policy Binding')
    expect(screen.getByRole('link', { name: 'gatekeeper-k8srequiredlabels-ns-must-have-gk' })).toHaveAttribute(
      'href',
      generatePath(NavigationPath.discoveredPolicyDetails, {
        clusterName: 'test-cluster',
        apiVersion: 'v1',
        apiGroup: 'admissionregistration.k8s.io',
        kind: 'ValidatingAdmissionPolicyBinding',
        templateName: `gatekeeper-k8srequiredlabels-ns-must-have-gk`,
        templateNamespace: null,
      })
    )

    // Check violation badge
    const view = screen.getByText('Audit violations')
    within(view).getByText('2')
  })

  test('Should render Policy Template Details Page content correctly with OperatorPolicy content', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/local-cluster/' +
      'policy.open-cluster-management.io/v1beta1/OperatorPolicy/oppol-no-group'

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'local-cluster', oppolScope, oppolStatus)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for the get resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    await waitForText('OperatorPolicy details')

    // Verify the template description section
    await waitForText('oppol-no-group', true)
    await waitForText('OperatorPolicy')

    await waitForText('Message')
    await waitForText(
      'Compliant; the OperatorGroup matches what is required by the policy, the Subscription matches what is ' +
        'required by the policy, no InstallPlans requiring approval were found, ClusterServiceVersion - install ' +
        'strategy completed with no errors, all operator Deployments have their minimum availability, CatalogSource ' +
        'was found'
    )

    const row = screen.getByRole('row', {
      name: /Deployment Available/i,
    })

    const firstRowName = within(row).getByRole('link', { name: 'quay-operator.v3.8.15' })
    expect(firstRowName.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=local-cluster&kind=Deployment&apiversion=apps/v1&name=quay-operator.v3.8.15&namespace=operator-policy-testns`
    )
  })

  test('Should render OperatorPolicy content correctly with UnknownCompliance', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/local-cluster/' +
      'policy.open-cluster-management.io/v1beta1/OperatorPolicy/oppol-no-group'

    const replaceRelatedObj = [
      {
        compliant: 'Compliant',
        object: {
          apiVersion: 'operators.coreos.com/v1alpha1',
          kind: 'CatalogSource',
          metadata: {
            name: 'redhat-operators',
            namespace: 'openshift-marketplace',
          },
        },
        reason: 'Resource found as expected',
      },
      {
        compliant: 'Compliant',
        object: {
          apiVersion: 'operators.coreos.com/v1alpha1',
          kind: 'ClusterServiceVersion',
          metadata: {
            name: 'quay-operator.v3.8.15',
            namespace: 'operator-policy-testns',
          },
        },
        reason: 'InstallSucceeded',
      },
      {
        compliant: 'Compliant',
        object: {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: {
            name: '-',
            namespace: '-',
          },
        },
        reason: 'No relevant deployments found',
      },
      {
        object: {
          apiVersion: 'operators.coreos.com/v1alpha1',
          kind: 'InstallPlan',
          metadata: {
            name: 'install-4ftch',
            namespace: 'operator-policy-testns',
          },
        },
        reason: 'The InstallPlan is Complete',
      },
      {
        object: {
          apiVersion: 'operators.coreos.com/v1alpha1',
          kind: 'InstallPlan',
          metadata: {
            name: 'install-w7zpm',
            namespace: 'operator-policy-testns',
          },
        },
        reason: 'The InstallPlan is Complete',
      },
      {
        compliant: 'Compliant',
        object: {
          apiVersion: 'operators.coreos.com/v1',
          kind: 'OperatorGroup',
          metadata: {
            name: 'operator-policy-testns-k5pvq',
            namespace: 'operator-policy-testns',
          },
        },
        reason: 'Resource found as expected',
      },
      {
        compliant: 'Compliant',
        object: {
          apiVersion: 'operators.coreos.com/v1alpha1',
          kind: 'Subscription',
          metadata: {
            name: 'quay-operator',
            namespace: 'operator-policy-testns',
          },
        },
        reason: 'Resource found as expected',
      },
      {
        compliant: 'UnknownCompliancy',
        object: {
          apiVersion: 'apiextensions.k8s.io/v1',
          kind: 'CustomResourceDefinition',
          metadata: {
            name: '-',
            namespace: '-',
          },
        },
        reason: 'No relevant CustomResourceDefinitions found',
      },
      {
        compliant: 'UnknownCompliancy',
        object: {
          apiVersion: 'v1',
          kind: 'Namespace',
          metadata: {
            name: '-',
          },
        },
        reason: 'Test UnknownCompliancy for No status case',
      },
    ]

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    const modifiedOppolStatus = JSON.parse(JSON.stringify(oppolStatus))
    modifiedOppolStatus.result.status.relatedObjects = replaceRelatedObj
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'local-cluster', oppolScope, modifiedOppolStatus)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for the get resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    await waitForText('OperatorPolicy details')

    // Verify the template description section
    await waitForText('oppol-no-group', true)
    await waitForText('OperatorPolicy')

    // Verify that 'Inapplicable' is displayed for certain relatedObjects
    await waitForText('Inapplicable', true)

    // Verify that 'No Status' is displayed for certain relatedObjects
    await waitForText('No status', true)

    // Check violation badge
    const heading = screen.getByRole('heading', {
      name: 'OP oppol-no-group No violations',
    })

    within(heading).getByText('No violations')
  })

  test('Should render correctly with relatedObject name is - when it is cluster scope', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/test-cluster/' +
      'policy.open-cluster-management.io/v1/ConfigurationPolicy/config-policy'

    const replaceRelatedObj = [
      {
        compliant: 'NonCompliant',
        object: { apiVersion: 'v1', kind: 'Namespace', metadata: { name: '-' } },
        reason: 'Resource found as expected',
        cluster: 'test-cluster',
      },
    ]
    const modifiedStatus1 = JSON.parse(JSON.stringify(configPolicyStatus))
    modifiedStatus1.result.status.relatedObjects = replaceRelatedObj
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', configPolicyScope, modifiedStatus1)
    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for the get resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    await waitForText('ConfigurationPolicy details')

    // wait for related resources table to load correctly
    await waitForText('Related resources')
    // Both namespace and name
    await waitForText('-', true)
    await waitForText('v1')

    // Check violation badge
    waitForText('No violations')
  })

  test('Should render correctly with relatedObject name is - when it is namespace scope', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/test-cluster/' +
      'policy.open-cluster-management.io/v1/ConfigurationPolicy/config-policy'

    const replaceRelatedObj = [
      {
        compliant: 'NonCompliant',
        object: { apiVersion: 'networking.k8s.io/v1', kind: 'Ingress', metadata: { namespace: 'ohmyns', name: '-' } },
        reason: 'Resource found as expected',
        cluster: 'test-cluster',
      },
    ]
    const modifiedStatus2 = JSON.parse(JSON.stringify(configPolicyStatus))
    modifiedStatus2.result.status.relatedObjects = replaceRelatedObj
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', configPolicyScope, modifiedStatus2)
    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for the get resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    // wait for template yaml to load correctly
    await waitForText('ConfigurationPolicy details')

    // wait for related resources table to load correctly
    await waitForText('Related resources')
    await waitForText('-', true)
    await waitForText('networking.k8s.io/v1')

    // Check violation badge
    waitForText('No violations')
  })

  test('Should show an error when displaying unsupported IamPolicy', async () => {
    const path =
      '/multicloud/governance/policies/details/test/parent-policy/template/test-cluster/' +
      'policy.open-cluster-management.io/v1/IamPolicy/limit-cluster-admins'

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.policyTemplateYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('IamPolicy is no longer supported')
  })

  test('Should render discovered policy detail page successfully', async () => {
    const discoveredScope = { ...configPolicyScope, namespace: 'open-cluster-management-policies' }

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', discoveredScope, configPolicyStatus)

    const { container } = render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'policy.open-cluster-management.io',
              apiVersion: 'v1',
              kind: 'ConfigurationPolicy',
              templateName: 'config-policy',
              templateNamespace: 'open-cluster-management-policies',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for delete resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    // wait for page load - looking for breadcrumb items
    await waitForText('Discovered policies')

    expect(screen.getByRole('link', { name: 'config-policy' })).toBeInTheDocument()

    await waitForText('ConfigurationPolicy details')

    // wait for related resources table to load correctly
    await waitForText('Related resources')
    await waitForText('Resource found as expected')

    waitForText('No violations', true)

    // config-policy is in breadcrumb and also the page header - so set multipleAllowed prop to true
    await waitForText('test-cluster', true)

    await waitForText('open-cluster-management-policies')
    await waitForText('config-policy', true)
    await waitForText('ConfigurationPolicy', true)

    // wait for template yaml to load correctly
    await waitForText('YAML')
    const yamlButton = container.querySelectorAll('.pf-c-nav__link')
    expect(yamlButton).not.toBeNull()
    screen
      .getByRole('tab', {
        name: /yaml/i,
      })
      .click()

    await waitForText('Yaml Editor Open')

    // Check violation badge
    await waitForText('No violations')
  })

  test('Should render ValidatingAdmissionPolicyBinding page successfully without parameter references', async () => {
    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', vapbScope, vapbStatus)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'admissionregistration.k8s.io',
              apiVersion: 'v1',
              kind: 'ValidatingAdmissionPolicyBinding',
              templateName: 'gatekeeper-k8srequiredlabels-ns-must-have-gk',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for delete resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    // wait for page load - looking for breadcrumb items
    await waitForText('Discovered policies')

    expect(screen.getByRole('link', { name: 'gatekeeper-k8srequiredlabels-ns-must-have-gk' })).toBeInTheDocument()

    await waitForText('ValidatingAdmissionPolicyBinding details')

    // Find ValidatingAdmissionPolicy name
    await waitForText('gatekeeper-k8srequiredlabels', true)
    expect(screen.getByRole('link', { name: 'gatekeeper-k8srequiredlabels' })).toBeInTheDocument()

    await waitForText('Parameter resources')
  })

  test('Should render Kyverno policy page successfully', async () => {
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [
                {
                  _hubClusterResource: 'true',
                  _ownedByGatekeeper: 'true',
                  _uid: 'local-cluster/acc7a127-8af9-4f66-ae6a-2bdbfe022e1a',
                  apigroup: 'admissionregistration.k8s.io',
                  apiversion: 'v1',
                  cluster: 'local-cluster',
                  created: '2024-10-28T15:15:59Z',
                  kind: 'ValidatingAdmissionPolicyBinding',
                  kind_plural: 'validatingadmissionpolicybindings',
                  name: 'require-owner-labels-binding',
                  policyName: 'require-owner-labels',
                  validationActions: 'audit',
                },
              ],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()

    const kyvernoScope = {
      name: 'require-owner-labels',
      resource: 'clusterpolicy.v1.kyverno.io',
    }
    const kyvernoStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'kyverno.io/v1',
        kind: 'ClusterPolicy',
        metadata: {
          name: 'require-owner-labels',
          annotations: {
            'policies.kyverno.io/title': 'Require Owner Labels',
            'policies.kyverno.io/severity': 'medium',
          },
        },
        spec: {
          validationFailureAction: 'Audit',
          background: true,
          rules: [
            {
              name: 'require-labels',
              match: {
                any: [
                  {
                    resources: {
                      kinds: ['Namespace'],
                    },
                  },
                ],
              },
              validate: {
                message: 'The label `owner` is required',
                pattern: {
                  metadata: {
                    labels: {
                      owner: '?*',
                    },
                  },
                },
              },
            },
            {
              name: 'rule-kafka-address',
              match: {
                any: [
                  {
                    resources: {
                      kinds: ['Namespace'],
                      names: ['test2', 'test3'],
                    },
                  },
                ],
              },
              generate: {
                synchronize: true,
                apiVersion: 'v1',
                kind: 'ConfigMap',
                name: 'config-created',
                namespace: '{{request.object.metadata.name}}',
                data: {
                  kind: 'ConfigMap',
                  metadata: {
                    labels: {
                      somekey: 'somevalue',
                    },
                  },
                  data: {
                    ZK_ADDRESS: '192.168.10.10:2181,192.168.10.11:2181,192.168.10.12:2181',
                    KAFKA_ADDRESS: '192.168.10.13:9092,192.168.10.14:9092,192.168.10.15:9092',
                  },
                },
              },
            },
          ],
        },
      },
    }
    mockUuidV4.mockReturnValueOnce(MOCKED_UUID_1).mockReturnValueOnce(MOCKED_UUID_2).mockReturnValueOnce(MOCKED_UUID_3)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', kyvernoScope, kyvernoStatus)

    const report1Scope = {
      name: '6cdec79f-980f-4947-95ab-3ce9789b270f',
      resource: 'clusterpolicyreport.v1alpha2.wgpolicyk8s.io',
    }
    const report1Status = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'wgpolicyk8s.io/v1alpha2',
        kind: 'ClusterPolicyReport',
        metadata: {
          name: '6cdec79f-980f-4947-95ab-3ce9789b270f',
        },
        results: [
          {
            message:
              'validation error: The label `owner` is required. rule require-labels failed at path /metadata/labels/owner/',
            policy: 'require-owner-labels',
            result: 'fail',
            rule: 'require-labels',
            scored: true,
            severity: 'medium',
            source: 'kyverno',
            timestamp: {
              nanos: 0,
              seconds: 1731688479,
            },
          },
        ],
      },
    }

    const mcvReportNocks1 = nockManagedClusterView(MOCKED_UUID_3, 'local-cluster', report1Scope, report1Status)

    const report2Scope = {
      name: 'b56b0432-75f8-4440-ac53-86a993c3c2f6',
      resource: 'clusterpolicyreport.v1alpha2.wgpolicyk8s.io',
    }
    const report2Status = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'wgpolicyk8s.io/v1alpha2',
        kind: 'ClusterPolicyReport',
        metadata: {
          name: 'b56b0432-75f8-4440-ac53-86a993c3c2f6',
        },
        results: [
          {
            message:
              'validation error: The label `owner` is required. rule require-labels failed at path /metadata/labels',
            policy: 'require-owner-labels',
            result: 'fail',
            rule: 'require-labels',
            scored: true,
            severity: 'medium',
            source: 'kyverno',
            timestamp: {
              nanos: 0,
              seconds: 1731688479,
            },
          },
          {
            policy: 'require-owner-labels',
            result: 'fail',
            rule: 'rule-kafka-address',
            scored: 'true',
            source: 'kyverno',
          },
        ],
      },
    }

    const mcvReportNocks2 = nockManagedClusterView(MOCKED_UUID_2, 'local-cluster', report2Scope, report2Status)

    nockIgnoreRBAC()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'kyverno.io',
              apiVersion: 'v1',
              kind: 'ClusterPolicy',
              templateName: 'require-owner-labels',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for resource requests to finish
    await waitForNocks([...mcvNocks, ...mcvReportNocks1, ...mcvReportNocks2])

    // wait for page load - looking for breadcrumb items
    await waitForText('Discovered policies')

    expect(screen.getByRole('link', { name: 'require-owner-labels' })).toBeInTheDocument()

    await waitForText('Audit violations')

    expect(within(screen.getByText('Audit violations')).getByText('2')).toBeInTheDocument()

    await waitForText('ClusterPolicy details')

    // ClusterPolicyReport and PolicyReport should be filtered
    await waitForNotText('ClusterPolicyReport')

    // Related table also has this
    waitForText('API version', true)
    waitForText('kyverno.io/v1')
    // VAPB link
    expect(screen.getByRole('link', { name: 'require-owner-labels-binding' })).toBeInTheDocument()

    // Verify the "Related resources" table rows
    await waitFor(
      () => {
        // Wait until policyReport messages are up
        const myappRow = screen.queryByRole('row', {
          name: /my-app - namespace v1 violations view report require-labels: validation error: the label `owner` is required\. rule require-labels failed at path \/metadata\/labels/i,
        })
        expect(myappRow).toBeInTheDocument()

        const openshiftRow = screen.queryByRole('row', {
          name: /validation error: the label `owner` is required\. rule require-labels failed at path \/metadata\/labels\/owner\//i,
        })
        expect(openshiftRow).toBeInTheDocument()
      },
      { timeout: 10000, interval: 1000 }
    )

    screen.getByText('Validate')
    screen.getByText('Generate')
    screen.getByText('Generate match resources')

    // Verify openshift-etcd-operator row
    const openshiftRow = screen.getByRole('row', {
      name: /openshift-etcd-operator - namespace v1 violations view report require-labels: validation error: the label `owner` is required. rule require-labels failed at path \/metadata\/labels\/owner\//i,
    })
    const violationPolicyReportLink = within(openshiftRow).getByRole('link', { name: 'View report' })
    expect(violationPolicyReportLink.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=local-cluster&kind=ClusterPolicyReport&apiversion=wgpolicyk8s.io%2Fv1alpha2&name=6cdec79f-980f-4947-95ab-3ce9789b270f&_hubClusterResource=true`
    )
    screen.getByRole('link', {
      name: /openshift-etcd-operator/i,
    })

    const passingRow = screen.getByRole('row', {
      name: /my-app - namespace v1 violations view report require-labels: validation error: the label `owner` is required\. rule require-labels failed at path \/metadata\/labels/i,
    })
    const passingPolicyReportLink = within(passingRow).getByRole('link', { name: 'View report' })
    expect(passingPolicyReportLink.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=local-cluster&kind=ClusterPolicyReport&apiversion=wgpolicyk8s.io%2Fv1alpha2&name=b56b0432-75f8-4440-ac53-86a993c3c2f6&_hubClusterResource=true`
    )

    // Check violation badge next to title
    waitForText('Audit violations')
    const view = screen.getByText('Audit violations')
    within(view).getByText('2')
  })

  test('Should render Kyverno policy page with new cpol- VAPB naming convention', async () => {
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [
                {
                  _hubClusterResource: 'true',
                  _uid: 'local-cluster/new-vapb-uid',
                  apigroup: 'admissionregistration.k8s.io',
                  apiversion: 'v1',
                  cluster: 'local-cluster',
                  created: '2024-10-28T15:15:59Z',
                  kind: 'ValidatingAdmissionPolicyBinding',
                  kind_plural: 'validatingadmissionpolicybindings',
                  name: 'cpol-require-owner-labels-binding',
                  policyName: 'cpol-require-owner-labels-binding',
                  validationActions: 'audit',
                },
              ],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()

    const kyvernoScope = {
      name: 'require-owner-labels',
      resource: 'clusterpolicy.v1.kyverno.io',
    }
    const kyvernoStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'kyverno.io/v1',
        kind: 'ClusterPolicy',
        metadata: {
          name: 'require-owner-labels',
        },
        spec: {
          validationFailureAction: 'Audit',
          background: true,
          rules: [
            {
              name: 'require-labels',
              match: {
                any: [{ resources: { kinds: ['Namespace'] } }],
              },
              validate: {
                message: 'The label `owner` is required',
                pattern: { metadata: { labels: { owner: '?*' } } },
              },
            },
          ],
        },
      },
    }
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', kyvernoScope, kyvernoStatus)

    nockIgnoreRBAC()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'kyverno.io',
              apiVersion: 'v1',
              kind: 'ClusterPolicy',
              templateName: 'require-owner-labels',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('Discovered policies')
    await waitForText('ClusterPolicy details')

    // VAPB link should use the new cpol- naming convention from search results
    expect(screen.getByRole('link', { name: 'cpol-require-owner-labels-binding' })).toBeInTheDocument()
  })

  test('Should render Kyverno ClusterPolicy page with dash when no VAPB exists', async () => {
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()

    const kyvernoScope = {
      name: 'no-vapb-policy',
      resource: 'clusterpolicy.v1.kyverno.io',
    }
    const kyvernoStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'kyverno.io/v1',
        kind: 'ClusterPolicy',
        metadata: {
          name: 'no-vapb-policy',
        },
        spec: {
          validationFailureAction: 'Audit',
          background: true,
          rules: [
            {
              name: 'require-labels',
              match: {
                any: [{ resources: { kinds: ['Namespace'] } }],
              },
              validate: {
                message: 'The label `owner` is required',
                pattern: { metadata: { labels: { owner: '?*' } } },
              },
            },
          ],
        },
      },
    }
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', kyvernoScope, kyvernoStatus)

    nockIgnoreRBAC()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'kyverno.io',
              apiVersion: 'v1',
              kind: 'ClusterPolicy',
              templateName: 'no-vapb-policy',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('Discovered policies')
    await waitForText('ClusterPolicy details')

    // VAPB row should show dash when no VAPB exists
    await waitForText('Validating Admission Policy Binding')
    const vapbRow = screen.getByText('Validating Admission Policy Binding').closest('div')
    expect(vapbRow?.parentElement).toHaveTextContent('-')
    // No VAPB link should exist
    expect(screen.queryByRole('link', { name: /binding/i })).not.toBeInTheDocument()
  })

  test('Should render Kyverno namespace-scoped Policy page with pol- VAPB naming convention', async () => {
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [
                {
                  _hubClusterResource: 'true',
                  _uid: 'local-cluster/pol-vapb-uid',
                  apigroup: 'admissionregistration.k8s.io',
                  apiversion: 'v1',
                  cluster: 'local-cluster',
                  created: '2024-10-28T15:15:59Z',
                  kind: 'ValidatingAdmissionPolicyBinding',
                  kind_plural: 'validatingadmissionpolicybindings',
                  name: 'pol-require-team-label-binding',
                  policyName: 'pol-require-team-label-binding',
                  validationActions: 'audit',
                },
              ],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()

    const kyvernoScope = {
      name: 'require-team-label',
      namespace: 'kyverno-test',
      resource: 'policy.v1.kyverno.io',
    }
    const kyvernoStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'kyverno.io/v1',
        kind: 'Policy',
        metadata: {
          name: 'require-team-label',
          namespace: 'kyverno-test',
        },
        spec: {
          validationFailureAction: 'Audit',
          background: true,
          rules: [
            {
              name: 'check-team-label',
              match: {
                any: [{ resources: { kinds: ['Pod'] } }],
              },
              validate: {
                message: 'The label `team` is required',
                pattern: { metadata: { labels: { team: '?*' } } },
              },
            },
          ],
        },
      },
    }
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', kyvernoScope, kyvernoStatus)

    nockIgnoreRBAC()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'kyverno.io',
              apiVersion: 'v1',
              kind: 'Policy',
              templateName: 'require-team-label',
              templateNamespace: 'kyverno-test',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('Discovered policies')
    await waitForText('Policy details')

    // VAPB link should use the pol- naming convention for namespace-scoped Policy
    expect(screen.getByRole('link', { name: 'pol-require-team-label-binding' })).toBeInTheDocument()
  })

  test('Should render Gatekeeper Constraint with legacy VAPB naming (gatekeeper-<name>)', async () => {
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [
                {
                  _hubClusterResource: 'true',
                  _uid: 'local-cluster/gk-vapb-uid',
                  apigroup: 'admissionregistration.k8s.io',
                  apiversion: 'v1',
                  cluster: 'local-cluster',
                  created: '2026-09-28T23:00:00Z',
                  kind: 'ValidatingAdmissionPolicyBinding',
                  kind_plural: 'validatingadmissionpolicybindings',
                  name: 'gatekeeper-require-labels',
                  policyName: 'gatekeeper-require-labels',
                  validationActions: 'audit',
                },
              ],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()

    const gkScope = {
      name: 'require-labels',
      resource: 'k8srequiredlabels.v1beta1.constraints.gatekeeper.sh',
    }
    const gkStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'constraints.gatekeeper.sh/v1beta1',
        kind: 'K8sRequiredLabels',
        metadata: {
          name: 'require-labels',
        },
        spec: {
          match: {
            kinds: [{ apiGroups: [''], kinds: ['Pod'] }],
          },
        },
      },
    }
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', gkScope, gkStatus)

    nockIgnoreRBAC()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'constraints.gatekeeper.sh',
              apiVersion: 'v1beta1',
              kind: 'K8sRequiredLabels',
              templateName: 'require-labels',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('Discovered policies')
    await waitForText('K8sRequiredLabels details')

    // VAPB link should be found using legacy gatekeeper-<name> naming convention (Gatekeeper < 3.23.0)
    expect(screen.getByRole('link', { name: 'gatekeeper-require-labels' })).toBeInTheDocument()
  })

  test('Should render Gatekeeper Constraint with current VAPB naming (gatekeeper-<kind>-<name>)', async () => {
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              items: [
                {
                  _hubClusterResource: 'true',
                  _uid: 'local-cluster/gk-current-vapb-uid',
                  apigroup: 'admissionregistration.k8s.io',
                  apiversion: 'v1',
                  cluster: 'local-cluster',
                  created: '2026-09-28T23:00:00Z',
                  kind: 'ValidatingAdmissionPolicyBinding',
                  kind_plural: 'validatingadmissionpolicybindings',
                  name: 'gatekeeper-k8srequiredlabels-require-labels',
                  policyName: 'gatekeeper-k8srequiredlabels',
                  validationActions: 'audit',
                },
              ],
              __typename: 'SearchResult',
            },
          ],
        },
        loading: false,
        error: undefined,
      },
    ])()

    const gkScope = {
      name: 'require-labels',
      resource: 'k8srequiredlabels.v1beta1.constraints.gatekeeper.sh',
    }
    const gkStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'constraints.gatekeeper.sh/v1beta1',
        kind: 'K8sRequiredLabels',
        metadata: { name: 'require-labels' },
        spec: { match: { kinds: [{ apiGroups: [''], kinds: ['Pod'] }] } },
      },
    }
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', gkScope, gkStatus)

    nockIgnoreRBAC()
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'constraints.gatekeeper.sh',
              apiVersion: 'v1beta1',
              kind: 'K8sRequiredLabels',
              templateName: 'require-labels',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('Discovered policies')
    await waitForText('K8sRequiredLabels details')

    // VAPB link should be found using the current Gatekeeper 3.23.0+ naming convention
    expect(screen.getByRole('link', { name: 'gatekeeper-k8srequiredlabels-require-labels' })).toBeInTheDocument()
  })

  test('Should render ValidatingAdmissionPolicyBinding with paramRefs successfully', async () => {
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      {
        data: {
          searchResult: [
            {
              related: [
                {
                  kind: 'Cluster',
                  items: [
                    {
                      HubAcceptedManagedCluster: 'True',
                      ManagedClusterConditionAvailable: 'True',
                      ManagedClusterConditionClockSynced: 'True',
                      ManagedClusterImportSucceeded: 'True',
                      ManagedClusterJoined: 'True',
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/0d76dcdd-c5d6-4b61-a85c-34079188b16c'],
                      _uid: 'cluster__local-cluster',
                      addon:
                        'application-manager=true; cert-policy-controller=true; cluster-proxy=true; config-policy-controller=true; governance-policy-framework=true; iam-policy-controller=false; observability-controller=false; search-collector=false; work-manager=true',
                      apigroup: 'internal.open-cluster-management.io',
                      created: '2024-11-18T18:45:44Z',
                      cluster: 'local-cluster',
                      kind: 'Cluster',
                      kind_plural: 'managedclusterinfos',
                      name: 'local-cluster',
                    },
                  ],
                },
                {
                  kind: 'ValidatingAdmissionPolicy',
                  items: [
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/0d76dcdd-c5d6-4b61-a85c-34079188b16c'],
                      _uid: 'local-cluster/368581e0-c545-4db3-a391-453ec407b7dc',
                      apigroup: 'admissionregistration.k8s.io',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      created: '2024-11-18T19:04:01Z',
                      kind: 'ValidatingAdmissionPolicy',
                      kind_plural: 'validatingadmissionpolicies',
                      name: 'demo-policy.example.com',
                    },
                  ],
                },
                {
                  kind: 'Pod',
                  items: [
                    {
                      _hubClusterResource: 'true',
                      _relatedUids: ['local-cluster/0d76dcdd-c5d6-4b61-a85c-34079188b16c'],
                      _uid: 'local-cluster/87d5f570-f7ef-406d-bda5-51102a4cef95',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      container: 'nginx',
                      created: '2024-11-18T19:05:47Z',
                      hostIP: '10.0.60.97',
                      image: 'nginx:1.7.9',
                      kind: 'Pod',
                      kind_plural: 'pods',
                      label: 'test=cat',
                      name: 'nginx-pod-a',
                      namespace: 'default',
                      podIP: '',
                      restarts: '0',
                      startedAt: '2024-11-18T19:05:47Z',
                      status: 'ContainerCreating',
                    },
                  ],
                },
                {
                  kind: 'ConfigurationPolicy',
                  items: [
                    {
                      _hubClusterResource: 'true',
                      _isExternal: 'false',
                      _relatedUids: ['local-cluster/0d76dcdd-c5d6-4b61-a85c-34079188b16c'],
                      _uid: 'local-cluster/e277dd21-02d9-43cd-9506-d10c759acc49',
                      apigroup: 'policy.open-cluster-management.io',
                      apiversion: 'v1',
                      cluster: 'local-cluster',
                      compliant: 'Compliant',
                      created: '2025-06-10T18:55:46Z',
                      disabled: 'false',
                      kind: 'ConfigurationPolicy',
                      kind_plural: 'configurationpolicies',
                      name: 'jkuli-vapb-check',
                      namespace: 'local-cluster',
                      remediationAction: 'inform',
                      severity: 'low',
                    },
                  ],
                },
              ],
            },
          ],
          loading: false,
          error: undefined,
        },
      },
    ])()

    const vapbParamScope = {
      name: 'demo-binding-test.example.com',
      resource: 'validatingadmissionpolicybinding.v1.admissionregistration.k8s.io',
    }
    const vapbParamStatus = {
      conditions: [
        {
          message: 'Watching resources successfully',
          reason: 'GetResourceProcessing',
          status: 'True',
          type: 'Processing',
        },
      ],
      result: {
        apiVersion: 'admissionregistration.k8s.io/v1',
        kind: 'ValidatingAdmissionPolicyBinding',
        metadata: {
          name: 'demo-binding-test.example.com',
        },
        spec: {
          matchResources: {
            matchPolicy: 'Equivalent',
            namespaceSelector: {
              matchLabels: {
                environment: 'dd',
              },
            },
            objectSelector: {},
          },
          paramRef: {
            parameterNotFoundAction: 'Deny',
            selector: {
              matchLabels: {
                test: 'cat',
              },
            },
          },
          policyName: 'demo-policy.example.com',
          validationActions: ['Deny', 'Audit'],
        },
      },
    }

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', vapbParamScope, vapbParamStatus)

    // load the page:
    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'admissionregistration.k8s.io',
              apiVersion: 'v1',
              kind: 'ValidatingAdmissionPolicyBinding',
              templateName: 'demo-binding-test.example.com',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
              <Route path={NavigationPath.discoveredPolicyYaml} element={<PolicyTemplateYaml />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    // Wait for delete resource requests to finish
    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])

    // wait for page load - looking for breadcrumb items
    await waitForText('Discovered policies')

    expect(screen.getByRole('link', { name: 'demo-binding-test.example.com' })).toBeInTheDocument()

    await waitForText('ValidatingAdmissionPolicyBinding details')

    // Find ValidatingAdmissionPolicy name
    await waitForText('demo-policy.example.com', true)
    expect(screen.getByRole('link', { name: 'demo-policy.example.com' })).toBeInTheDocument()

    await waitForText('Parameter resources')

    // Check for some text from the parameter ref pod
    await waitForText('nginx-pod-a')

    const name = screen.getByRole('link', { name: 'nginx-pod-a' })
    expect(name.getAttribute('href')).toEqual(
      `/multicloud/search/resources/yaml?cluster=local-cluster&kind=Pod&apiversion=v1&name=nginx-pod-a&namespace=default&_hubClusterResource=true`
    )

    const parameterTable = screen.getByRole('grid')
    expect(within(parameterTable).queryByText('ValidatingAdmissionPolicy')).not.toBeInTheDocument()
    expect(within(parameterTable).queryByText('Cluster')).not.toBeInTheDocument()
    expect(within(parameterTable).queryByText('ConfigurationPolicy')).not.toBeInTheDocument()
  })
})

describe('useFetchVapb hook coverage', () => {
  beforeEach(() => {
    mockUuidV4.mockReset()
    nockIgnoreApiPaths()
  })

  test('Should compute cpol- VAPB names for Kyverno ClusterPolicy', async () => {
    const mockGetVapb = jest.fn()
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      mockGetVapb,
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])

    const kyvernoScope = {
      name: 'require-owner-labels',
      resource: 'clusterpolicy.v1.kyverno.io',
    }
    const kyvernoStatus = {
      conditions: [{ message: 'OK', reason: 'GetResourceProcessing', status: 'True', type: 'Processing' }],
      result: {
        apiVersion: 'kyverno.io/v1',
        kind: 'ClusterPolicy',
        metadata: { name: 'require-owner-labels' },
        spec: { rules: [] },
      },
    }

    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', kyvernoScope, kyvernoStatus)
    nockIgnoreRBAC()

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'kyverno.io',
              apiVersion: 'v1',
              kind: 'ClusterPolicy',
              templateName: 'require-owner-labels',
              templateNamespace: '',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('ClusterPolicy details')

    await waitFor(() => {
      expect(mockGetVapb).toHaveBeenCalled()
    })

    const callArgs = mockGetVapb.mock.calls[0][0]
    const nameFilter = callArgs.variables.input[0].filters.find((f: any) => f.property === 'name')
    expect(nameFilter.values).toEqual(['cpol-require-owner-labels-binding', 'require-owner-labels-binding'])
  })

  test('Should compute pol- VAPB names for Kyverno namespace-scoped Policy', async () => {
    const mockGetVapb = jest.fn()
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      mockGetVapb,
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])

    const kyvernoScope = {
      name: 'require-team-label',
      namespace: 'kyverno-test',
      resource: 'policy.v1.kyverno.io',
    }
    const kyvernoStatus = {
      conditions: [{ message: 'OK', reason: 'GetResourceProcessing', status: 'True', type: 'Processing' }],
      result: {
        apiVersion: 'kyverno.io/v1',
        kind: 'Policy',
        metadata: { name: 'require-team-label', namespace: 'kyverno-test' },
        spec: { rules: [] },
      },
    }

    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', kyvernoScope, kyvernoStatus)
    nockIgnoreRBAC()

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            generatePath(NavigationPath.discoveredPolicyDetails, {
              clusterName: 'test-cluster',
              apiGroup: 'kyverno.io',
              apiVersion: 'v1',
              kind: 'Policy',
              templateName: 'require-team-label',
              templateNamespace: 'kyverno-test',
            }),
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.discoveredPolicyDetails} element={<PolicyTemplateDetails />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks(mcvNocks)
    await waitForText('Policy details')

    await waitFor(() => {
      expect(mockGetVapb).toHaveBeenCalled()
    })

    const callArgs = mockGetVapb.mock.calls[0][0]
    const nameFilter = callArgs.variables.input[0].filters.find((f: any) => f.property === 'name')
    expect(nameFilter.values).toEqual(['pol-require-team-label-binding', 'require-team-label-binding'])
  })

  test('Should compute gatekeeper- VAPB names for Gatekeeper constraint', async () => {
    const mockGetVapb = jest.fn()
    ;(useSearchResultItemsLazyQuery as jest.Mock).mockReturnValue([
      mockGetVapb,
      { data: undefined, loading: false, error: undefined },
    ])
    ;(useSearchResultRelatedItemsLazyQuery as jest.Mock).mockReturnValue([
      jest.fn(),
      { data: undefined, loading: false, error: undefined },
    ])

    const gkScope = {
      name: 'ns-must-have-gk',
      resource: 'k8srequiredlabels.v1beta1.constraints.gatekeeper.sh',
    }
    const gkStatus = {
      conditions: [{ message: 'OK', reason: 'GetResourceProcessing', status: 'True', type: 'Processing' }],
      result: {
        apiVersion: 'constraints.gatekeeper.sh/v1beta1',
        kind: 'K8sRequiredLabels',
        metadata: { name: 'ns-must-have-gk' },
        spec: { enforcementAction: 'warn' },
        status: { totalViolations: 0 },
      },
    }

    const canUserCreateMCVNock = nockCreate(getCanUserCreateMCVReq, getCanUserCreateMCVRes)
    mockUuidV4.mockReturnValue(MOCKED_UUID_1)
    const mcvNocks = nockManagedClusterView(MOCKED_UUID_1, 'test-cluster', gkScope, gkStatus)

    render(
      <StateProvider
        initializeStore={(store) => {
          store.set(managedClusterAddonsState, {})
        }}
      >
        <MemoryRouter
          initialEntries={[
            '/multicloud/governance/policies/details/test/parent-policy/template/test-cluster/' +
              'constraints.gatekeeper.sh/v1beta1/K8sRequiredLabels/ns-must-have-gk',
          ]}
        >
          <Routes>
            <Route element={<PolicyTemplateDetailsPage />}>
              <Route path={NavigationPath.policyTemplateDetails} element={<PolicyTemplateDetails />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForNocks([canUserCreateMCVNock, ...mcvNocks])
    await waitForText('K8sRequiredLabels details')

    await waitFor(() => {
      expect(mockGetVapb).toHaveBeenCalled()
    })

    const callArgs = mockGetVapb.mock.calls[0][0]
    const nameFilter = callArgs.variables.input[0].filters.find((f: any) => f.property === 'name')
    expect(nameFilter.values).toEqual(['gatekeeper-k8srequiredlabels-ns-must-have-gk', 'gatekeeper-ns-must-have-gk'])
  })
})
