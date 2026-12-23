/* Copyright Contributors to the Open Cluster Management project */

import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { namespacesState } from '../../atoms'
import {
  nockCreate,
  nockCreateError,
  nockGet,
  nockIgnoreApiPaths,
  nockIgnoreRBAC,
  nockPatch,
} from '../../lib/nock-util'
import {
  clearByTestId,
  clickByPlaceholderText,
  clickByRole,
  clickByTestId,
  clickByText,
  selectByText,
  typeByTestId,
  waitForNock,
  waitForTestId,
  waitForText,
  clickElement,
  typeElement,
  replaceTextAtSelection,
} from '~/lib/test-util'
import { NavigationPath } from '../../NavigationPath'
import { createProviderConnection, mockNamespaces } from '../../test-helpers/createProviderConnection'
import { Provider, AcmToastContext } from '../../ui-components'
import { CreateCredentialsFormPage, ViewEditCredentialsFormPage } from './CredentialsForm'
import { CredentialsType } from './CredentialsType'
import { Route, Routes } from 'react-router'
import { generatePath } from 'react-router'

const mockNavigate = jest.fn()
jest.mock('react-router', () => {
  const originalModule = jest.requireActual('react-router')
  return {
    __esModule: true,
    ...originalModule,
    useNavigate: () => mockNavigate,
  }
})

describe('add credentials page', () => {
  beforeEach(() => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })

  const Component = (props: { credentialsType: CredentialsType }) => {
    return (
      <StateProvider initializeStore={(store) => store.set(namespacesState, mockNamespaces)}>
        <MemoryRouter initialEntries={[`${NavigationPath.addCredentials}?credentialsType=${props.credentialsType}`]}>
          <CreateCredentialsFormPage credentialsType={props.credentialsType} />
        </MemoryRouter>
      </StateProvider>
    )
  }

  it('should create aws (Amazon Web Services) credentials', async () => {
    render(<Component credentialsType={Provider.aws} />)
    const providerConnection = createProviderConnection(
      'aws',
      {
        aws_access_key_id: 'aws_access_key_id',
        aws_secret_access_key: 'aws_secret_access_key',
      },
      true
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    // Confirm input value contains exactly the namespace
    expect(screen.getByPlaceholderText<HTMLInputElement>('Select a namespace for the credential').value).toBe(
      providerConnection.metadata.namespace!
    )

    await typeByTestId('baseDomain', providerConnection.stringData?.baseDomain!)
    await clickByText('Next')

    // AWS credentials
    await typeByTestId('aws_access_key_id', providerConnection.stringData?.aws_access_key_id!)
    await typeByTestId('aws_secret_access_key', providerConnection.stringData?.aws_secret_access_key!)
    await clickByText('Next')

    // skip proxy
    await clickByText('Next')

    // Pull secret and SSH
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-privatekey', providerConnection.stringData?.['ssh-privatekey']!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  // Skipping AWS S3 credentials
  it('should create aws (Amazon Web Services) s3 credentials', async () => {
    render(<Component credentialsType={Provider.awss3} />)
    const providerConnection = createProviderConnection(
      'awss3',
      {
        bucket: 'test-bucket',
        region: 'us-east-1',
        credentials: '[default]\naws_access_key_id=abcd\naws_secret_access_key=efgh',
      },
      false,
      'hypershift-operator-oidc-provider-s3-credentials',
      'local-cluster'
    )

    await waitForTestId('credentialsName')
    await clickByText('Next')

    // bucket
    await typeByTestId('bucketName', providerConnection.stringData?.bucket!)
    await typeByTestId('aws_access_key_id', 'bcd')
    await typeByTestId('aws_secret_access_key', 'fgh')
    await selectByText('Select region', providerConnection.stringData?.region!)

    // open yaml and use yaml to change aws_access_key_id
    await waitFor(() => screen.getByRole('switch', { name: /yaml/i }))
    await clickElement(screen.getByRole('switch', { name: /yaml/i }))
    const input = screen.getByRole('textbox', {
      name: /monaco/i,
    }) as HTMLTextAreaElement
    await waitFor(() => expect(input).not.toHaveValue(''))
    await clickElement(
      screen.getByRole('button', {
        name: /show secrets/i,
      })
    )
    await waitFor(() => expect(input.value).not.toContain('*****'))
    const changeYaml = async (path: string, text: string) => {
      const i = input.value.indexOf(path) + path.length
      input.setSelectionRange(i, i)
      replaceTextAtSelection(input, text)
    }
    await changeYaml('aws_access_key_id=', 'a')
    await changeYaml('aws_secret_access_key=', 'e')
    await waitFor(() => {
      expect(input.value).toContain('aws_access_key_id=abcd')
      expect(input.value).toContain('aws_secret_access_key=efgh')
    })
    await clickElement(screen.getByRole('switch', { name: /yaml/i }))
    await waitFor(() => {
      expect(screen.getByTestId('aws_access_key_id')).toHaveValue('abcd')
      expect(screen.getByTestId('aws_secret_access_key')).toHaveValue('efgh')
    })

    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create azr (Azure) credentials', async () => {
    render(<Component credentialsType={Provider.azure} />)

    const providerConnection = createProviderConnection(
      'azr',
      {
        baseDomainResourceGroupName: 'baseDomainResourceGroupName',
        cloudName: 'AzurePublicCloud',
        'osServicePrincipal.json': JSON.stringify({
          clientId: 'clientId',
          clientSecret: 'clientSecret',
          tenantId: 'tenantId',
          subscriptionId: 'subscriptionId',
        }),
      },
      true
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await typeByTestId('baseDomain', providerConnection.stringData?.baseDomain!)
    await clickByText('Next')

    // AZR credentials
    await typeByTestId('baseDomainResourceGroupName', providerConnection.stringData?.baseDomainResourceGroupName!)
    await typeByTestId('clientId', 'clientId')
    await typeByTestId('clientSecret', 'clientSecret')
    await typeByTestId('tenantId', 'tenantId')
    await typeByTestId('subscriptionId', 'subscriptionId')
    await clickByText('Next')

    // skip proxy
    await clickByText('Next')

    // Pull secret
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-privatekey', providerConnection.stringData?.['ssh-privatekey']!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create gcp (Google Cloud Platform) credentials', async () => {
    render(<Component credentialsType={Provider.gcp} />)

    const providerConnection = createProviderConnection(
      'gcp',
      {
        projectID: 'gcp123',
        'osServiceAccount.json': '{ "json": "key"}',
      },
      true
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await typeByTestId('baseDomain', providerConnection.stringData?.baseDomain!)
    await clickByText('Next')

    // GCP credentials
    await typeByTestId('projectID', providerConnection.stringData?.projectID!)
    await typeByTestId('osServiceAccount.json', providerConnection.stringData?.['osServiceAccount.json']!)
    await clickByText('Next')

    // skip proxy
    await clickByText('Next')

    // Pull secret
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-privatekey', providerConnection.stringData?.['ssh-privatekey']!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create vmw (VMware) credentials', async () => {
    render(<Component credentialsType={Provider.vmware} />)

    const providerConnection = createProviderConnection(
      'vmw',
      {
        vCenter: 'vcenter.example.com',
        username: 'username@domain',
        password: 'password',
        cacertificate: '-----BEGIN CERTIFICATE-----\ncertdata\n-----END CERTIFICATE-----',
        cluster: 'cluster',
        datacenter: 'datacenter',
        defaultDatastore: 'defaultDatastore',
        vsphereDiskType: 'eagerZeroedThick',
        vsphereFolder: '/datacenter/vm/folder',
        vsphereResourcePool: '/datacenter/host/cluster/Resources/resourcePool',
        clusterOSImage: '',
        imageContentSources: '',
        disconnectedAdditionalTrustBundle: '',
      },
      true
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await typeByTestId('baseDomain', providerConnection.stringData?.baseDomain!)
    await clickByText('Next')

    // credentials
    await typeByTestId('vCenter', `ftp://${providerConnection.stringData?.vCenter!}`)
    await typeByTestId('username', providerConnection.stringData?.username!)
    await typeByTestId('password', providerConnection.stringData?.password!)
    await typeByTestId('cacertificate', providerConnection.stringData?.cacertificate!)
    await typeByTestId('cluster', providerConnection.stringData?.cluster!)
    await typeByTestId('datacenter', providerConnection.stringData?.datacenter!)
    await typeByTestId('defaultDatastore', providerConnection.stringData?.defaultDatastore!)
    await clickByPlaceholderText('Select the vSphere disk type')
    await clickByText(providerConnection.stringData?.vsphereDiskType!)
    await clearByTestId('vsphereFolder')
    await typeByTestId('vsphereFolder', providerConnection.stringData?.vsphereFolder!)
    await clearByTestId('vsphereResourcePool')
    await typeByTestId('vsphereResourcePool', providerConnection.stringData?.vsphereResourcePool!)
    await clickByText('Next')

    // Confirm validation messages appear
    await waitForText(
      "The value must be a fully-qualified host name or IP address. Do not include the 'ftp://' URL scheme."
    )

    // Fix vCenter server and continue
    await clearByTestId('vCenter')
    await typeByTestId('vCenter', providerConnection.stringData?.vCenter!)
    await clickByText('Next')

    // skip disconnected
    await clickByText('Next')

    // skip proxy
    await clickByText('Next')

    // Pull secret
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-privatekey', providerConnection.stringData?.['ssh-privatekey']!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create ost (OpenStack) credentials', async () => {
    render(<Component credentialsType={Provider.openstack} />)

    const providerConnection = createProviderConnection(
      'ost',
      {
        'clouds.yaml':
          'clouds:\n  openstack:\n    auth:\n      auth_url: "https://acme.com"\n      username: "fakeuser"\n      password: "fakepwd"\n    cacert: "/etc/openstack-ca/ca.crt"\n',
        cloud: 'openstack',
        clusterOSImage: '',
        imageContentSources: '',
        disconnectedAdditionalTrustBundle: '',
        os_ca_bundle: '-----BEGIN CERTIFICATE-----\ncertdata\n-----END CERTIFICATE-----',
      },
      true
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await typeByTestId('baseDomain', providerConnection.stringData?.baseDomain!)
    await clickByText('Next')

    // ost credentials
    await typeByTestId('cloud', providerConnection.stringData?.cloud!)
    await typeByTestId('clouds.yaml', providerConnection.stringData?.['clouds.yaml']!)
    await typeElement(
      screen.getByRole('textbox', {
        name: /internal ca certificate/i,
      }),
      providerConnection.stringData?.os_ca_bundle!
    )

    await clickByText('Next')

    // skip disconnected
    await clickByText('Next')

    // skip proxy
    await clickByText('Next')

    // Pull secret
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-privatekey', providerConnection.stringData?.['ssh-privatekey']!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create ans (Ansible) credentials', async () => {
    render(<Component credentialsType={Provider.ansible} />)

    const providerConnection = createProviderConnection(
      'ans',
      {
        host: 'https://ansiblehost.com',
        token: 'ansibleToken',
      },
      false
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    // ans credentials
    await typeByTestId('ansibleHost', providerConnection.stringData?.host!)
    await typeByTestId('ansibleToken', providerConnection.stringData?.token!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('navigates to the credentials list after successfully creating credentials', async () => {
    render(<Component credentialsType={Provider.ansible} />)

    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')
    await typeByTestId('ansibleHost', providerConnection.stringData?.host!)
    await typeByTestId('ansibleToken', providerConnection.stringData?.token!)
    await clickByText('Next')

    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(NavigationPath.credentials))
  })

  it('should create rhocm credentials with ocm API Token (default) option', async () => {
    render(<Component credentialsType={Provider.redhatcloud} />)

    const providerConnection = createProviderConnection('rhocm', {
      auth_method: 'offline-token',
      ocmAPIToken: 'ocmAPIToken',
    })

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    // Assert the presence of the title and description text

    const credentialTitle = await screen.findByText('Enter the OpenShift Cluster Manager credentials')
    expect(credentialTitle).toBeInTheDocument()

    const ocmTokenLink = await screen.findByText('How do I get OpenShift Cluster Manager credentials?')
    expect(ocmTokenLink).toBeInTheDocument()

    // Confirm the default value is "API token"
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Authentication method' }).value).toBe('API token')

    // Open the dropdown
    await clickByRole('combobox', { name: 'Authentication method' })

    // Select the "API Token" option
    await clickByRole('option', { name: 'API token' })

    // rhocm credentials
    await typeByTestId('ocmAPIToken', providerConnection.stringData?.ocmAPIToken!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)

    // Assertions for code coverage
    expect(providerConnection.stringData?.auth_method).toBe('offline-token')
    expect(providerConnection.stringData?.ocmAPIToken).toBe('ocmAPIToken')
  })

  it('should create rhocm credentials with Service Account option', async () => {
    render(<Component credentialsType={Provider.redhatcloud} />)

    const providerConnection = createProviderConnection('rhocm', {
      auth_method: 'service-account',
      client_id: 'serviceAccountClientId',
      client_secret: 'serviceAccountClientSecret',
    })

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    // Assert the presence of the tile and description

    const credentialTitle = await screen.findByText('Enter the OpenShift Cluster Manager credentials')
    expect(credentialTitle).toBeInTheDocument()
    const serviceAccountTokenLink = await screen.findByText('How do I get OpenShift Cluster Manager credentials?')
    expect(serviceAccountTokenLink).toBeInTheDocument()

    // Open the dropdown
    await clickByRole('combobox', { name: 'Authentication method' })

    // Select the "Service Account" option
    await clickByRole('option', { name: 'Service account' })

    // Confirm toggle has updated to say "Service account"
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Authentication method' }).value).toBe(
      'Service account'
    )

    await clickByText('Next')

    // rhocm credentials
    await typeByTestId('client_id', providerConnection.stringData?.client_id!)
    await typeByTestId('client_secret', providerConnection.stringData?.client_secret!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)

    // Assertions for code coverage
    expect(providerConnection.stringData?.auth_method).toBe('service-account')
    expect(providerConnection.stringData?.client_id).toBe('serviceAccountClientId')
    expect(providerConnection.stringData?.client_secret).toBe('serviceAccountClientSecret')
  })

  it('should throw error for requiredValidationMessage', async () => {
    render(<Component credentialsType={Provider.redhatcloud} />)

    await clickByText('Next')
    await waitForText('This is a required field.', true)
  })

  describe('error catching', () => {
    it('should show error toast when createResource fails and not rethrow', async () => {
      const mockAddAlert = jest.fn()
      const toastContext = {
        addAlert: mockAddAlert,
        removeAlert: jest.fn(),
        activeAlerts: [],
        alertInfos: [],
        removeVisibleAlert: jest.fn(),
        clearAlerts: jest.fn(),
      }
      const ComponentWithToast = (props: { credentialsType: CredentialsType }) => (
        <AcmToastContext.Provider value={toastContext as any}>
          <StateProvider initializeStore={(store) => store.set(namespacesState, mockNamespaces)}>
            <MemoryRouter
              initialEntries={[`${NavigationPath.addCredentials}?credentialsType=${props.credentialsType}`]}
            >
              <CreateCredentialsFormPage credentialsType={props.credentialsType} />
            </MemoryRouter>
          </StateProvider>
        </AcmToastContext.Provider>
      )

      const providerConnection = createProviderConnection('ans', {
        host: 'https://ansiblehost.com',
        token: 'ansibleToken',
      })
      nockCreateError(providerConnection, new Error('Create failed'))

      render(<ComponentWithToast credentialsType={Provider.ansible} />)

      await typeByTestId('credentialsName', providerConnection.metadata.name!)
      await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
      await clickByText('Next')
      await typeByTestId('ansibleHost', providerConnection.stringData?.host!)
      await typeByTestId('ansibleToken', providerConnection.stringData?.token!)
      await clickByText('Next')
      await clickByText('Add')

      await waitFor(() => {
        expect(mockAddAlert).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Failed to create Credentials',
            type: 'danger',
            autoClose: true,
          })
        )
      })
      expect(mockAddAlert).toHaveBeenCalledTimes(1)
      const alertCall = mockAddAlert.mock.calls[0][0]
      expect(alertCall.message).toBeDefined()
      expect(String(alertCall.message)).toMatch(/Create failed|Reason|Error/i)
    })

    it('should show error toast when patchResource fails and not rethrow', async () => {
      const mockAddAlert = jest.fn()
      const toastContext = {
        addAlert: mockAddAlert,
        removeAlert: jest.fn(),
        activeAlerts: [],
        alertInfos: [],
        removeVisibleAlert: jest.fn(),
        clearAlerts: jest.fn(),
      }
      const providerConnection = createProviderConnection('ans', {
        host: 'https://ansiblehost.com',
        token: 'ansibleToken',
      })
      const editPath = `/multicloud/credentials/edit/${providerConnection.metadata.namespace}/${providerConnection.metadata.name}`

      nockGet(
        {
          apiVersion: 'v1',
          kind: 'Secret',
          metadata: {
            name: providerConnection.metadata.name,
            namespace: providerConnection.metadata.namespace,
          },
        },
        providerConnection
      )

      // Build the same patch body the form sends so nock matches the PATCH request
      const data: Record<string, string> = {}
      const stringData = providerConnection.stringData ?? {}
      ;(Object.keys(stringData) as (keyof typeof stringData)[]).forEach((key) => {
        const value = stringData[key]
        if (value) {
          data[key as string] = Buffer.from(value, 'ascii').toString('base64')
        }
      })
      const patchBody = [{ op: 'replace' as const, path: '/data', value: data }]
      nockPatch(providerConnection, patchBody, undefined, 500)

      const ComponentWithToast = () => (
        <AcmToastContext.Provider value={toastContext as any}>
          <StateProvider initializeStore={(store) => store.set(namespacesState, mockNamespaces)}>
            <MemoryRouter initialEntries={[editPath]}>
              <Routes>
                <Route path={NavigationPath.editCredentials} element={<ViewEditCredentialsFormPage />} />
              </Routes>
            </MemoryRouter>
          </StateProvider>
        </AcmToastContext.Provider>
      )

      render(<ComponentWithToast />)
      await waitForText('Basic information')
      await clickByText('Save')

      await waitFor(() => {
        expect(mockAddAlert).toHaveBeenCalledWith(
          expect.objectContaining({
            title: 'Failed to update Credentials',
            type: 'danger',
            autoClose: true,
          })
        )
      })
      expect(mockAddAlert).toHaveBeenCalledTimes(1)
      const alertCall = mockAddAlert.mock.calls[0][0]
      expect(alertCall.message).toBeDefined()
      expect(String(alertCall.message)).toMatch(/Reason|Error|Conflict|500|Forbidden/i)
    })
  })

  it('should create kubevirt (Red Hat Virtualization) credentials without external infra', async () => {
    render(<Component credentialsType={Provider.kubevirt} />)
    const providerConnection = createProviderConnection('kubevirt', {
      pullSecret: '{"pull":"secret"}\n',
      'ssh-publickey': 'ssh-rsa AAAAB1 fakeemail@redhat.com\n',
    })

    // Render the form and fill in the fields
    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    // (no external infra)
    await clickByText('Next')

    // Fill in the pull secret and SSH public key
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create kubevirt credentials with a kubeconfig and no external infrastructure', async () => {
    render(<Component credentialsType={Provider.kubevirt} />)
    const mockKubeconfig = `
clusters:
- name: 'mock-cluster'
  cluster:
    server: 'https://mock-server:6443'
    certificate-authority-data: 'LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCg=='
contexts:
- name: 'mock-context'
  context:
    cluster: 'mock-cluster'
    user: 'mock-user'
    namespace: 'mock-namespace'
users:
- name: 'mock-user'
  user:
    client-certificate-data: 'LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCg=='
    client-key-data: 'LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVktLS0tLQo='
current-context: 'mock-context'
`
    const providerConnection = createProviderConnection('kubevirt', {
      pullSecret: '{"pull":"secret"}\n',
      'ssh-publickey': 'ssh-rsa AAAAB1 fakeemail@redhat.com\n',
      kubeconfig: mockKubeconfig,
    })

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    await typeByTestId('kubeconfig', providerConnection.stringData?.kubeconfig ?? '')
    await clickByText('Next')

    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })

  it('should create kubevirt (Red Hat Virtualization) credentials with external infra', async () => {
    render(<Component credentialsType={Provider.kubevirt} />)

    // mock data below for kubevirt (Red Hat Virtualization) credentials with external infrastructure
    const mockKubeconfig = `
clusters:
- name: 'mock-cluster'
  cluster:
    server: 'https://mock-server:6443'
    certificate-authority-data: 'LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCg=='
contexts:
- name: 'mock-context'
  context:
    cluster: 'mock-cluster'
    user: 'mock-user'
    namespace: 'mock-namespace'
users:
- name: 'mock-user'
  user:
    client-certificate-data: 'LS0tLS1CRUdJTiBDRVJUSUZJQ0FURS0tLS0tCg=='
    client-key-data: 'LS0tLS1CRUdJTiBSU0EgUFJJVkFURSBLRVktLS0tLQo='
current-context: 'mock-context'
`
    const providerConnection = createProviderConnection('kubevirt', {
      pullSecret: '{"pull":"secret"}\n',
      'ssh-publickey': 'ssh-rsa AAAAB1 fakeemail@redhat.com\n',
      kubeconfig: mockKubeconfig,
      externalInfraNamespace: 'external-namespace',
    })

    // Render the form and fill in the fields
    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    // Click on the external infrastructure checkbox
    await clickByTestId('isExternalInfra')

    // Fill in Kubeconfig and Namespace
    await typeByTestId('kubeconfig', providerConnection.stringData?.kubeconfig! ?? '')
    await typeByTestId('externalInfraNamespace', providerConnection.stringData?.externalInfraNamespace ?? '')
    await clickByText('Next')

    // Fill in the pull secret and SSH public key
    await typeByTestId('pullSecret', providerConnection.stringData?.pullSecret!)
    await typeByTestId('ssh-publickey', providerConnection.stringData?.['ssh-publickey']!)
    await clickByText('Next')

    // Add Credentials
    const createNock = nockCreate({ ...providerConnection })
    await clickByText('Add')
    await waitForNock(createNock)
  })
})

describe('view and edit credentials page', () => {
  beforeEach(() => {
    nockIgnoreRBAC()
    nockIgnoreApiPaths()
  })

  const renderCredentialPage = (path: string) => {
    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })
    nockGet(
      {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: {
          name: providerConnection.metadata.name,
          namespace: providerConnection.metadata.namespace,
        },
      },
      providerConnection
    )

    render(
      <StateProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={NavigationPath.viewCredentials} element={<ViewEditCredentialsFormPage />} />
            <Route path={NavigationPath.editCredentials} element={<ViewEditCredentialsFormPage />} />
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    return providerConnection
  }

  it('uses a visible Reveal credentials action on the details page', async () => {
    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })
    const viewPath = `/multicloud/credentials/details/${providerConnection.metadata.namespace}/${providerConnection.metadata.name}`
    renderCredentialPage(viewPath)

    await waitForText('Reveal credentials')
    expect(screen.queryByText('ansibleToken')).not.toBeInTheDocument()

    await clickByText('Reveal credentials')

    expect(screen.getByText('Hide credentials')).toBeInTheDocument()
    expect(screen.getByText('ansibleToken')).toBeInTheDocument()
  })

  it('keeps masked values read-only when editing', async () => {
    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })
    const editPath = `/multicloud/credentials/edit/${providerConnection.metadata.namespace}/${providerConnection.metadata.name}`
    renderCredentialPage(editPath)

    await waitForText('Ansible Automation controller host')

    expect(screen.getByTestId('ansibleHost')).toHaveValue('https://ansiblehost.com')
    expect(screen.getByTestId('ansibleToken')).toHaveValue('ansibleToken')
    expect(screen.getByTestId('ansibleToken')).toBeDisabled()
    expect(screen.getByTestId('ansibleHost')).toBeEnabled()
  })

  it('navigates to the credentials list after successfully saving an edited credential', async () => {
    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })
    const editPath = `/multicloud/credentials/edit/${providerConnection.metadata.namespace}/${providerConnection.metadata.name}`

    nockGet(
      {
        apiVersion: 'v1',
        kind: 'Secret',
        metadata: {
          name: providerConnection.metadata.name,
          namespace: providerConnection.metadata.namespace,
        },
      },
      providerConnection
    )

    // Build the same patch body the form sends so nock matches the PATCH request
    const data: Record<string, string> = {}
    const stringData = providerConnection.stringData ?? {}
    ;(Object.keys(stringData) as (keyof typeof stringData)[]).forEach((key) => {
      const value = stringData[key]
      if (value) {
        data[key as string] = Buffer.from(value, 'ascii').toString('base64')
      }
    })
    const patchBody = [{ op: 'replace' as const, path: '/data', value: data }]
    const patchNock = nockPatch(providerConnection, patchBody)

    render(
      <StateProvider>
        <MemoryRouter initialEntries={[editPath]}>
          <Routes>
            <Route path={NavigationPath.editCredentials} element={<ViewEditCredentialsFormPage />} />
          </Routes>
        </MemoryRouter>
      </StateProvider>
    )

    await waitForText('Basic information')
    await clickByText('Save')
    await waitForNock(patchNock)

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(NavigationPath.credentials))
  })

  it('navigates to the edit page when the edit action is used on the details page', async () => {
    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })
    const viewPath = `/multicloud/credentials/details/${providerConnection.metadata.namespace}/${providerConnection.metadata.name}`
    renderCredentialPage(viewPath)

    await clickByText('Edit credential')

    expect(mockNavigate).toHaveBeenCalledWith(
      generatePath(NavigationPath.editCredentials, {
        namespace: providerConnection.metadata.namespace!,
        name: providerConnection.metadata.name!,
      })
    )
  })

  it('masks a secret typed in the create wizard after leaving and re-entering the step', async () => {
    const providerConnection = createProviderConnection('ans', {
      host: 'https://ansiblehost.com',
      token: 'ansibleToken',
    })

    render(
      <StateProvider initializeStore={(store) => store.set(namespacesState, mockNamespaces)}>
        <MemoryRouter initialEntries={[`${NavigationPath.addCredentials}?credentialsType=${Provider.ansible}`]}>
          <CreateCredentialsFormPage credentialsType={Provider.ansible} />
        </MemoryRouter>
      </StateProvider>
    )

    await typeByTestId('credentialsName', providerConnection.metadata.name!)
    await selectByText('Select a namespace for the credential', providerConnection.metadata.namespace!)
    await clickByText('Next')

    await typeByTestId('ansibleHost', 'https://ansiblehost.com')
    await typeByTestId('ansibleToken', 'ansibleToken')
    await clickByText('Next')
    await waitForText('Review your selections')
    await clickByText('Back')

    const token = screen.getByTestId('ansibleToken')
    expect(token).toHaveValue('ansibleToken')
    expect(token).toBeDisabled()

    await clickElement(screen.getByRole('button', { name: 'Reveal credentials' }))
    expect(token).toBeEnabled()
  })
})
