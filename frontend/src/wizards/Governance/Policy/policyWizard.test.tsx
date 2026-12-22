/* Copyright Contributors to the Open Cluster Management project */
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  mockClusterSet,
  mockClusterSetBinding,
  mockManagedClusters,
  mockPlacements,
  mockPolicy,
} from '../../../routes/Governance/governance.sharedMocks'

import { IResource } from '@patternfly-labs/react-form-wizard'
import { ReactNode } from 'react'
import { BrowserRouter as Router } from 'react-router'
import { StateProvider } from '~/lib/state-provider'
import { waitForText, typeElement, clickElement } from '~/lib/test-util'
import { Policy } from '../../../resources'
import { WizardSyncEditor } from '../../../routes/Governance/policies/CreatePolicy'
import { isExistingTemplateName, PolicyWizard } from './PolicyWizard'
import { nockIgnorePlacementDebug } from '~/lib/nock-util'

describe('ExistingTemplateName', () => {
  test('should return false for non-existing name', () => {
    const result = isExistingTemplateName('test-template', mockPolicy)
    expect(result).toBe(false)
  })

  test('should return true for existing name', () => {
    const result = isExistingTemplateName('policy-set-with-1-placement-policy-1', mockPolicy)
    expect(result).toBe(true)
  })
})

function TestPolicyWizard(props?: { yamlEditor?: () => ReactNode; resources?: IResource[] }) {
  return (
    <StateProvider>
      <Router>
        <PolicyWizard
          title="Testing the policy wizard"
          namespaces={['argo-server-1']}
          policies={[mockPolicy as IResource]}
          placements={[mockPlacements as IResource]}
          clusters={mockManagedClusters}
          clusterSets={[mockClusterSet]}
          clusterSetBindings={[mockClusterSetBinding]}
          resources={props?.resources}
          onSubmit={() => new Promise(() => {})}
          onCancel={() => {}}
          yamlEditor={props?.yamlEditor}
        />
      </Router>
    </StateProvider>
  )
}

function TestPolicyWizardGK() {
  const mockPolicyGK = JSON.parse(JSON.stringify(mockPolicy[0])) as Policy
  mockPolicyGK.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: 'templates.gatekeeper.sh/v1beta1',
        kind: 'ConstraintTemplate',
        metadata: { name: 'policy-set-with-1-placement-policy-1' },
        spec: {},
      },
    },
    {
      objectDefinition: {
        apiVersion: 'constraints.gatekeeper.sh/v1beta1',
        kind: 'K8sRequiredLabels',
        metadata: { name: 'policy-set-with-1-placement-policy-2' },
        spec: {},
      },
    },
  ]

  return (
    <StateProvider>
      <Router>
        <PolicyWizard
          title="Testing the policy wizard"
          namespaces={['argo-server-1']}
          policies={[mockPolicyGK as IResource]}
          placements={[mockPlacements as IResource]}
          clusters={mockManagedClusters}
          clusterSets={[mockClusterSet]}
          clusterSetBindings={[mockClusterSetBinding]}
          onSubmit={() => new Promise(() => {})}
          onCancel={() => {}}
          resources={[mockPolicyGK as IResource]}
        />
      </Router>
    </StateProvider>
  )
}

function TestPolicyWizardOperatorPolicy() {
  const mockPolicyOperatorPlc = JSON.parse(JSON.stringify(mockPolicy[0])) as Policy
  mockPolicyOperatorPlc.spec['policy-templates'] = [
    {
      objectDefinition: {
        apiVersion: 'policy.open-cluster-management.io/v1beta1',
        kind: 'OperatorPolicy',
        metadata: { name: 'policy-set-with-1-placement-policy-1' },
        spec: {},
      },
    },
  ]

  return (
    <StateProvider>
      <Router>
        <PolicyWizard
          title="Testing the policy wizard"
          namespaces={['argo-server-1']}
          policies={[mockPolicyOperatorPlc as IResource]}
          placements={[mockPlacements as IResource]}
          clusters={mockManagedClusters}
          clusterSets={[mockClusterSet]}
          clusterSetBindings={[mockClusterSetBinding]}
          onSubmit={() => new Promise(() => {})}
          onCancel={() => {}}
          resources={[mockPolicyOperatorPlc as IResource]}
          yamlEditor={() => <WizardSyncEditor />}
        />
      </Router>
    </StateProvider>
  )
}

describe('Policy wizard', () => {
  test('namespace match expressions provide and restore a value input', async () => {
    const { container } = render(<TestPolicyWizard />)

    await clickElement(screen.getByRole('button', { name: 'Policy templates' }))
    await clickElement(screen.getAllByRole('button', { name: 'Add policy template' })[0])
    await clickElement(screen.getByText('Pod must exist'))
    await clickElement(screen.getByText('Add expression'))

    const valuesInput = () => container.querySelector('[id$="values-form-group"] input') as HTMLInputElement | null
    await waitFor(() => expect(valuesInput()).toBeInTheDocument())

    const labelInput = screen.getByRole('textbox', { name: 'Label' })
    await typeElement(labelInput, 'environment')
    await clickElement(screen.getByRole('button', { name: 'Next' }))
    await waitFor(() => expect(screen.getByText('This is a required field.')).toBeInTheDocument())

    await typeElement(valuesInput()!, 'production')
    await typeElement(labelInput, '-updated')
    expect(valuesInput()).toHaveValue('production')

    await clickElement(screen.getByRole('button', { name: 'equals any of' }))
    await clickElement(screen.getByRole('option', { name: 'exists' }))
    expect(valuesInput()).toBeNull()

    await typeElement(labelInput, '-while-existing')
    await clickElement(screen.getByRole('button', { name: 'exists' }))
    await clickElement(screen.getByRole('option', { name: 'does not equal any of' }))
    await waitFor(() => expect(valuesInput()).toBeInTheDocument())
    expect(valuesInput()).toHaveValue('')

    await typeElement(valuesInput()!, 'production')
    await clickElement(screen.getByRole('button', { name: 'does not equal any of' }))
    await clickElement(screen.getByRole('option', { name: 'equals any of' }))
    expect(valuesInput()).toHaveValue('production')
  })

  test('editing a value operator key initializes a missing values row', async () => {
    const policy = JSON.parse(JSON.stringify(mockPolicy[0])) as Policy
    policy.spec = {
      ...policy.spec,
      'policy-templates': [
        {
          objectDefinition: {
            apiVersion: 'policy.open-cluster-management.io/v1',
            kind: 'ConfigurationPolicy',
            metadata: { name: 'policy-with-empty-expression' },
            spec: {
              namespaceSelector: {
                matchExpressions: [{ key: '', operator: 'In', values: [] }],
              },
            },
          },
        },
      ],
    }

    const { container } = render(<TestPolicyWizard resources={[policy as IResource]} />)
    await clickElement(screen.getByRole('button', { name: 'Policy templates' }))

    const valuesInput = () => container.querySelector('[id$="values-form-group"] input') as HTMLInputElement | null
    expect(valuesInput()).toBeNull()
    await typeElement(screen.getByRole('textbox', { name: 'Label' }), 'environment')
    await waitFor(() => expect(valuesInput()).toBeInTheDocument())
    expect(valuesInput()).toHaveValue('')
  })

  test('can show correct cluster sets dropdown', async () => {
    nockIgnorePlacementDebug()
    const { container } = render(<TestPolicyWizard />)

    const nameTextbox = screen.getByRole('textbox', { name: /name/i })
    await typeElement(nameTextbox, 'test-policy')
    await clickElement(screen.getByPlaceholderText(/select namespace/i))
    await clickElement(screen.getByRole('option', { name: /argo-server-1/i }))

    await clickElement(screen.getByRole('button', { name: /placement/i }))
    await clickElement(screen.getByRole('button', { name: /new placement/i }))
    await waitFor(() => screen.getByPlaceholderText(/select the cluster sets/i))
    const placementName = container.querySelector('#name-form-group #name')?.getAttribute('value')
    expect(placementName).toEqual('test-policy-placement')

    await clickElement(screen.getByPlaceholderText(/select the cluster sets/i))
    expect(screen.getByRole('button', { name: /Add cluster set/i })).not.toBeNull()

    expect(screen.getByRole('option', { name: /cluster-set-01/i })).not.toBeNull()

    await clickElement(screen.getAllByRole('button', { name: /action/i })[0])
    await clickElement(screen.getByPlaceholderText(/select the label/i))
    await clickElement(screen.getByRole('option', { name: /cloud/i }))
    await clickElement(screen.getByText('equals any of'))
    await clickElement(screen.getByRole('option', { name: /does not equal any of/i }))
    expect(screen.getByPlaceholderText(/select the values/i)).toBeInTheDocument()
  })

  test('can toggle cluster limit checkbox and set number of clusters', async () => {
    nockIgnorePlacementDebug()
    const { container } = render(<TestPolicyWizard />)

    const nameTextbox = screen.getByRole('textbox', { name: /name/i })
    await typeElement(nameTextbox, 'test-policy')
    await clickElement(screen.getByPlaceholderText(/select namespace/i))
    await clickElement(screen.getByRole('option', { name: /argo-server-1/i }))

    await clickElement(screen.getByRole('button', { name: /placement/i }))
    await clickElement(screen.getByRole('button', { name: /new placement/i }))
    await waitFor(() => screen.getByPlaceholderText(/select the cluster sets/i))

    // Find the checkbox for limiting clusters
    const limitCheckbox = screen.getByRole('checkbox', {
      name: /set a limit on the number of clusters selected/i,
    }) as HTMLInputElement

    // Initially, checkbox should be unchecked and number input should not be visible
    expect(limitCheckbox.checked).toBe(false)
    expect(container.querySelector('#spec-numberofclusters')).toBeNull()

    // Click the checkbox to enable cluster limit
    await clickElement(limitCheckbox)

    // After checking, the checkbox should be checked and number input should appear
    let numberInput: HTMLInputElement
    await waitFor(() => {
      expect(limitCheckbox.checked).toBe(true)
      // PatternFly NumberInput has a nested input element
      numberInput = container.querySelector('#spec-numberofclusters input') as HTMLInputElement
      expect(numberInput).not.toBeNull()
      // Default value should be 1
      expect(numberInput?.value).toBe('1')
    })

    // Change the number of clusters
    numberInput = container.querySelector('#spec-numberofclusters input') as HTMLInputElement
    // Use fireEvent to directly change the value (more reliable for PatternFly NumberInput)
    fireEvent.change(numberInput, { target: { value: '5' } })

    await waitFor(() => {
      const updatedInput = container.querySelector('#spec-numberofclusters input') as HTMLInputElement
      expect(updatedInput.value).toBe('5')
    })

    // Uncheck the checkbox to disable cluster limit
    await clickElement(limitCheckbox)

    // After unchecking, the number input should disappear
    await waitFor(() => {
      expect(limitCheckbox.checked).toBe(false)
      expect(container.querySelector('#spec-numberofclusters')).toBeNull()
    })

    // Check again to verify the value persists (or resets to 1 if it was undefined)
    await clickElement(limitCheckbox)
    await waitFor(() => {
      const numberInputAgain = container.querySelector('#spec-numberofclusters input') as HTMLInputElement
      expect(numberInputAgain).not.toBeNull()
      // Should be 1 since we set it to undefined when unchecked
      expect(numberInputAgain?.value).toBe('1')
    })
  })

  test('policy template customization is disabled for Gatekeeper policy', async () => {
    const { container } = render(<TestPolicyWizardGK />)
    await clickElement(screen.getByRole('button', { name: /policy templates/i }))

    await waitForText('Gatekeeper policy templates must be customized using the YAML editor.', true)
    expect(container.querySelector('#objectdefinition-spec-severity-form-group')).toBeNull()
    expect(container.querySelector('#objectdefinition-spec-remediationaction-form-group')).toBeNull()
  })

  test('single namespace mode of OperatorPolicy', async () => {
    const { container } = render(<TestPolicyWizardOperatorPolicy />)
    await clickElement(screen.getByRole('button', { name: /policy templates/i }))

    // Wait for the policy wizard to load.
    await waitForText('An Operator policy creates operators on managed clusters.', true)

    // Verify that the "Installation Namespace" input sets both the subscription namespace and the operator group
    // target namespaces when in single namespace mode.
    const singleNSRadio = container.querySelector('#operator-single-namespace')
    expect(singleNSRadio).toBeTruthy()
    await clickElement(singleNSRadio as Element)

    const nsInput = container.querySelector('#objectdefinition-spec-subscription-namespace')
    await typeElement(nsInput as Element, 'my-namespace')

    // Open the YAML editor.
    const yamlCheckBox = screen.getByRole('switch', { name: /yaml/i }) as HTMLInputElement
    if (!yamlCheckBox.checked) {
      await clickElement(yamlCheckBox)
    }

    const input = screen.getByRole('textbox', {
      name: /monaco/i,
    }) as HTMLTextAreaElement
    await waitFor(() => expect(input).not.toHaveValue(''))

    expect(input).toHaveTextContent('subscription: namespace: my-namespace')
    expect(input).toHaveTextContent('operatorGroup: name: default targetNamespaces: - my-namespace')

    // Setting all namespaces should wipe the operator group
    const allNSRadio = container.querySelector('#operator-all-namespaces')
    expect(allNSRadio).toBeTruthy()
    await clickElement(allNSRadio as Element)

    await waitFor(() => {
      expect(input).toHaveTextContent('subscription: namespace: my-namespace')
      expect(input).not.toHaveTextContent('operatorGroup: name: default targetNamespaces: - my-namespace')
    })
  })

  test('all namespace mode of OperatorPolicy', async () => {
    const { container } = render(<TestPolicyWizardOperatorPolicy />)
    await clickElement(screen.getByRole('button', { name: /policy templates/i }))

    // Wait for the policy wizard to load.
    await waitForText('An Operator policy creates operators on managed clusters.', true)

    const allNSRadio = container.querySelector('#operator-all-namespaces')
    expect(allNSRadio).toBeTruthy()
    await clickElement(allNSRadio as Element)

    const nsInput = container.querySelector('#objectdefinition-spec-subscription-namespace')
    await typeElement(nsInput as Element, 'my-namespace')

    // Open the YAML editor.
    const yamlCheckBox = screen.getByRole('switch', { name: /yaml/i }) as HTMLInputElement
    if (!yamlCheckBox.checked) {
      await clickElement(yamlCheckBox)
    }

    await waitFor(() => {
      const input = screen.getByRole('textbox', {
        name: /monaco/i,
      }) as HTMLTextAreaElement

      expect(input).not.toHaveValue('')
    })

    const input = screen.getByRole('textbox', { name: /monaco/i }) as HTMLTextAreaElement

    expect(input).toHaveTextContent('subscription: namespace: my-namespace')
    expect(input).not.toHaveTextContent('operatorGroup: targetNamespaces: - my-namespace')
  })

  test('default tolerations are set when creating new placement', async () => {
    nockIgnorePlacementDebug()
    render(<TestPolicyWizard yamlEditor={() => <WizardSyncEditor />} />)

    const nameTextbox = screen.getByRole('textbox', { name: /name/i })
    await typeElement(nameTextbox, 'test-policy')
    await clickElement(screen.getByPlaceholderText(/select namespace/i))
    await clickElement(screen.getByRole('option', { name: /argo-server-1/i }))

    await clickElement(screen.getByRole('button', { name: /placement/i }))
    await clickElement(screen.getByRole('button', { name: /new placement/i }))
    await waitFor(() => screen.getByPlaceholderText(/select the cluster sets/i))

    const yamlCheckBox = screen.getByRole('switch', { name: /yaml/i }) as HTMLInputElement
    if (!yamlCheckBox.checked) {
      await clickElement(yamlCheckBox)
    }

    await waitFor(() => {
      const input = screen.getByRole('textbox', { name: /monaco/i }) as HTMLTextAreaElement
      expect(input).not.toHaveValue('')
    })

    const input = screen.getByRole('textbox', { name: /monaco/i }) as HTMLTextAreaElement
    const yamlContent = input.value
    expect(yamlContent).toContain('key: cluster.open-cluster-management.io/unreachable')
    expect(yamlContent).toContain('key: cluster.open-cluster-management.io/unavailable')
    expect(yamlContent).toContain('operator: Exists')
    const tolerationMatches = yamlContent.match(/- key: cluster\.open-cluster-management\.io\//g)
    expect(tolerationMatches).toHaveLength(2)
  })

  test('default tolerations persist after switching to existing and back to new placement', async () => {
    nockIgnorePlacementDebug()
    render(<TestPolicyWizard yamlEditor={() => <WizardSyncEditor />} />)

    const nameTextbox = screen.getByRole('textbox', { name: /name/i })
    await typeElement(nameTextbox, 'test-policy')
    await clickElement(screen.getByPlaceholderText(/select namespace/i))
    await clickElement(screen.getByRole('option', { name: /argo-server-1/i }))

    await clickElement(screen.getByRole('button', { name: /placement/i }))
    await clickElement(screen.getByRole('button', { name: /new placement/i }))
    await waitFor(() => screen.getByPlaceholderText(/select the cluster sets/i))

    await clickElement(screen.getByRole('button', { name: /existing placement/i }))
    await waitFor(() => screen.getByPlaceholderText(/select the placement/i))

    await clickElement(screen.getByRole('button', { name: /new placement/i }))
    await waitFor(() => screen.getByPlaceholderText(/select the cluster sets/i))

    const yamlCheckBox = screen.getByRole('switch', { name: /yaml/i }) as HTMLInputElement
    if (!yamlCheckBox.checked) {
      await clickElement(yamlCheckBox)
    }

    await waitFor(() => {
      const input = screen.getByRole('textbox', { name: /monaco/i }) as HTMLTextAreaElement
      expect(input).not.toHaveValue('')
    })

    const input = screen.getByRole('textbox', { name: /monaco/i }) as HTMLTextAreaElement
    const yamlContent = input.value
    expect(yamlContent).toContain('key: cluster.open-cluster-management.io/unreachable')
    expect(yamlContent).toContain('key: cluster.open-cluster-management.io/unavailable')
    expect(yamlContent).toContain('operator: Exists')
    const tolerationMatches = yamlContent.match(/- key: cluster\.open-cluster-management\.io\//g)
    expect(tolerationMatches).toHaveLength(2)
  })
})
