/* Copyright Contributors to the Open Cluster Management project */
import { useState } from 'react'
import {
  Card,
  CardBody,
  Content,
  Divider,
  Flex,
  FlexItem,
  FormGroup,
  HelperText,
  HelperTextItem,
  MenuToggle,
  Radio,
  Select,
  SelectList,
  SelectOption,
  Stack,
  StackItem,
  TextArea,
  TextInput,
} from '@patternfly/react-core'
import { AcmButton } from '~/ui-components'
import { getControlByID } from '~/lib/temptifly-utils'

const PULL_SECRET_DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** Secret name written for the infrastructure credential's pull secret. */
export const CREDENTIAL_PULL_SECRET_NAME = 'pull-secret'

const PULL_SECRET_LABEL = 'Pull secret'
const PULL_SECRET_NOT_SELECTED = 'Not selected'
const PULL_SECRET_FROM_CREDENTIAL = 'From {{name}}'
const PULL_SECRET_MISSING = 'This credential has no pull secret.'

/** Secret name the standalone template writes when the credential includes a kubeconfig. */
const INFRA_CREDENTIAL_SECRET_NAME = 'infra-cluster-credentials'

/** True when the template writes infra-cluster-credentials in the cluster namespace. */
const emitsInfraCredentialSecret = (controlData = []) => {
  const connection = getControlByID(controlData, 'connection')
  const replacements = connection?.availableMap?.[connection.active]?.replacements
  return Boolean(replacements?.kubeconfig)
}

/** CAPK SSH secret name written when the credential includes a public key. */
const sshKeySecretName = (controlData = []) => {
  const key = getControlByID(controlData, 'ssh-publickey')?.active
  if (typeof key !== 'string' || !key.trim()) {
    return ''
  }
  const clusterName = String(getControlByID(controlData, 'clusterName')?.active || '').trim()
  return clusterName ? `${clusterName}-ssh-keys` : ''
}

const pullSecretNameIsReserved = (name, controlData = []) => {
  if (emitsInfraCredentialSecret(controlData) && name === INFRA_CREDENTIAL_SECRET_NAME) {
    return true
  }
  const sshName = sshKeySecretName(controlData)
  return Boolean(sshName) && name === sshName
}

const credentialPullSecret = (controlData = []) => {
  const connection = getControlByID(controlData, 'connection')
  const secret = connection?.availableMap?.[connection.active]?.replacements?.pullSecret
  return typeof secret === 'string' ? secret : ''
}

const isPullSecretObject = (json) => {
  try {
    const parsed = JSON.parse(json)
    return Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed)
  } catch {
    return false
  }
}

const CREDENTIAL_ENTRY_KEYS = ['auth', 'username', 'password', 'email']

const isCredentialEntry = (entry) =>
  Boolean(entry) &&
  typeof entry === 'object' &&
  !Array.isArray(entry) &&
  CREDENTIAL_ENTRY_KEYS.some((key) => Object.prototype.hasOwnProperty.call(entry, key))

/** oc reads .dockerconfigjson.auths. A pasted registry map is that object without the wrapper. */
const dockerConfigFromPullSecret = (parsed) => {
  if (parsed.auths && typeof parsed.auths === 'object' && !Array.isArray(parsed.auths)) {
    return parsed
  }
  if ('auths' in parsed) {
    return parsed
  }
  const entries = Object.values(parsed)
  if (entries.length > 0 && entries.every(isCredentialEntry)) {
    return { auths: parsed }
  }
  return parsed
}

/** One-line JSON for the YAML literal. The textarea keeps the text the user pasted. */
const compactPullSecret = (value) => {
  if (typeof value !== 'string' || !isPullSecretObject(value)) {
    return typeof value === 'string' ? value : ''
  }
  return JSON.stringify(dockerConfigFromPullSecret(JSON.parse(value)))
}

export const pullSecretError = (control, t, controlData = []) => {
  if (!control.sourceCredential) {
    return t('Select an infrastructure credential first.')
  }
  if (control.pullSecretSource === 'new') {
    const name = String(control.pullSecretNameDraft || '').trim()
    if (!name) {
      return t('Enter a name for the new pull secret.')
    }
    if (!PULL_SECRET_DNS_LABEL.test(name)) {
      return t('Use lowercase letters, numbers, or hyphens for the secret name.')
    }
    if (pullSecretNameIsReserved(name, controlData)) {
      return t('Secret name "{{name}}" is reserved.', { name })
    }
    const draftJson = String(control.newPullSecretJson ?? '')
    if (!draftJson.trim()) {
      return t('Enter the pull secret JSON.')
    }
    if (!isPullSecretObject(draftJson)) {
      return t('Enter valid pull secret JSON.')
    }
    return undefined
  }
  const storedJson = typeof control.active === 'string' ? control.active : ''
  if (!storedJson) {
    return t(PULL_SECRET_MISSING)
  }
  if (!isPullSecretObject(storedJson)) {
    return t('Enter valid pull secret JSON.')
  }
  return undefined
}

/** Copy the selected credential's pull secret onto the wizard controls before YAML is generated. */
export const syncCredentialPullSecret = (controlData, t) => {
  const pullSecret = getControlByID(controlData, 'pullSecret')
  if (!pullSecret) {
    return
  }
  const nameControl = getControlByID(controlData, 'pullSecretName')
  const connection = getControlByID(controlData, 'connection')
  const credentialName = typeof connection?.active === 'string' ? connection.active : ''
  pullSecret.sourceCredential = credentialName
  pullSecret.pullSecretSource = 'existing'
  pullSecret.pullSecretNameDraft = ''
  pullSecret.newPullSecretJson = ''
  pullSecret.active = compactPullSecret(credentialPullSecret(controlData))
  if (nameControl) {
    nameControl.active = CREDENTIAL_PULL_SECRET_NAME
  }
  const sourceControl = getControlByID(controlData, 'pullSecretIsNew')
  if (sourceControl) {
    sourceControl.active = false
  }
  pullSecret.isComplete = !pullSecretError(pullSecret, t, controlData)
}

const pullSecretCardName = ({ hasCredential, activeSource, activeName, fromCredential, i18n }) => {
  if (!hasCredential) {
    return i18n(PULL_SECRET_NOT_SELECTED)
  }
  if (activeSource === 'new') {
    return activeName.trim() || i18n('New pull secret')
  }
  if (fromCredential) {
    return CREDENTIAL_PULL_SECRET_NAME
  }
  return i18n(PULL_SECRET_NOT_SELECTED)
}

const pullSecretCardSource = ({ hasCredential, activeSource, fromCredential, credentialName, i18n }) => {
  if (!hasCredential) {
    return i18n('Select an infrastructure credential first')
  }
  if (activeSource === 'new') {
    return i18n('New secret')
  }
  if (fromCredential) {
    return i18n(PULL_SECRET_FROM_CREDENTIAL, { name: credentialName })
  }
  return i18n(PULL_SECRET_MISSING)
}

export const pullSecretSummary = (control, i18n) => {
  if (!control.sourceCredential) {
    return [{ term: i18n(PULL_SECRET_LABEL), desc: i18n(PULL_SECRET_NOT_SELECTED) }]
  }
  if (control.pullSecretSource === 'new') {
    const name = String(control.pullSecretNameDraft || '').trim()
    return [{ term: i18n(PULL_SECRET_LABEL), desc: name || i18n('New pull secret') }]
  }
  return [
    {
      term: i18n(PULL_SECRET_LABEL),
      desc: control.active ? CREDENTIAL_PULL_SECRET_NAME : i18n(PULL_SECRET_NOT_SELECTED),
    },
  ]
}

/** Summary plus Change panel: reuse the credential pull secret, or store a new one for this cluster. */
const PullSecretField = ({ control, controlData, handleChange, i18n }) => {
  const connection = getControlByID(controlData, 'connection')
  const credentialName = typeof connection?.active === 'string' ? connection.active : ''
  const fromCredential = credentialPullSecret(controlData)
  const hasCredential = !!credentialName
  const nameControl = getControlByID(controlData, 'pullSecretName')

  const [editing, setEditing] = useState(false)
  const [secretMenuOpen, setSecretMenuOpen] = useState(false)
  const [source, setSource] = useState(control.pullSecretSource === 'new' ? 'new' : 'existing')
  const [secretName, setSecretName] = useState(control.pullSecretNameDraft || '')
  const [secretJson, setSecretJson] = useState(control.newPullSecretJson || '')
  const [trackedCredential, setTrackedCredential] = useState(credentialName)

  const credentialChanged = credentialName !== trackedCredential
  const activeSource = credentialChanged ? 'existing' : source
  const activeName = credentialChanged ? '' : secretName
  const activeJson = credentialChanged ? '' : secretJson
  const panelOpen = hasCredential && !credentialChanged && editing
  if (credentialChanged) {
    setTrackedCredential(credentialName)
    setSource('existing')
    setSecretName('')
    setSecretJson('')
    setEditing(false)
    setSecretMenuOpen(false)
  } else if (!panelOpen && secretMenuOpen) {
    setSecretMenuOpen(false)
  }

  const summaryName = pullSecretCardName({
    hasCredential,
    activeSource,
    activeName,
    fromCredential,
    i18n,
  })
  const summarySource = pullSecretCardSource({
    hasCredential,
    activeSource,
    fromCredential,
    credentialName,
    i18n,
  })
  const error = pullSecretError(control, i18n, controlData)
  const showError = Boolean(error) && (Boolean(control.sourceCredential) || panelOpen)
  const trimmedName = activeName.trim()
  const nameInvalid =
    showError &&
    activeSource === 'new' &&
    (!trimmedName || !PULL_SECRET_DNS_LABEL.test(trimmedName) || pullSecretNameIsReserved(trimmedName, controlData))
  const jsonInvalid = showError && activeSource === 'new' && !nameInvalid

  const commit = (next) => {
    Object.assign(control, next)
    if (typeof control.active === 'string') {
      control.active = compactPullSecret(control.active)
    }
    if (nameControl) {
      nameControl.active =
        control.pullSecretSource === 'new'
          ? String(control.pullSecretNameDraft || '').trim()
          : CREDENTIAL_PULL_SECRET_NAME
    }
    const sourceControl = getControlByID(controlData, 'pullSecretIsNew')
    if (sourceControl) {
      sourceControl.active = control.pullSecretSource === 'new'
    }
    control.isComplete = !pullSecretError(control, i18n, controlData)
    handleChange(control)
  }

  return (
    <FormGroup label={i18n(PULL_SECRET_LABEL)} isRequired>
      <Stack hasGutter>
        <StackItem>
          <Card isCompact>
            <CardBody>
              <Flex
                justifyContent={{ default: 'justifyContentSpaceBetween' }}
                alignItems={{ default: 'alignItemsCenter' }}
                flexWrap={{ default: 'nowrap' }}
                spaceItems={{ default: 'spaceItemsMd' }}
              >
                <FlexItem>
                  <Flex direction={{ default: 'column' }} spaceItems={{ default: 'spaceItemsXs' }}>
                    <FlexItem>
                      <strong>{summaryName}</strong>
                    </FlexItem>
                    <FlexItem>
                      <Content component="small">{summarySource}</Content>
                    </FlexItem>
                  </Flex>
                </FlexItem>
                <FlexItem>
                  <AcmButton
                    variant="link"
                    isInline
                    isDisabled={!hasCredential}
                    aria-expanded={panelOpen}
                    aria-controls={panelOpen ? 'pull-change-panel' : undefined}
                    onClick={() => setEditing((open) => !open)}
                  >
                    {panelOpen ? i18n('Done') : i18n('Change')}
                  </AcmButton>
                </FlexItem>
              </Flex>
            </CardBody>
          </Card>
        </StackItem>
        {panelOpen && (
          <StackItem id="pull-change-panel">
            <Flex
              flexWrap={{ default: 'nowrap' }}
              spaceItems={{ default: 'spaceItemsLg' }}
              alignItems={{ default: 'alignItemsStretch' }}
            >
              <Divider orientation={{ default: 'vertical' }} inset={{ default: 'insetNone' }} />
              <FlexItem flex={{ default: 'flex_1' }}>
                <Stack hasGutter>
                  <Flex
                    role="radiogroup"
                    aria-label={i18n('Pull secret source')}
                    spaceItems={{ default: 'spaceItemsLg' }}
                    flexWrap={{ default: 'wrap' }}
                  >
                    <Radio
                      id="pull-source-existing"
                      name="pull-source"
                      label={i18n('Use existing secret')}
                      isChecked={activeSource === 'existing'}
                      onChange={() => {
                        setSource('existing')
                        commit({
                          pullSecretSource: 'existing',
                          active: fromCredential,
                        })
                      }}
                    />
                    <Radio
                      id="pull-source-new"
                      name="pull-source"
                      label={i18n('Add new secret')}
                      isChecked={activeSource === 'new'}
                      onChange={() => {
                        setSource('new')
                        commit({
                          pullSecretSource: 'new',
                          pullSecretNameDraft: activeName,
                          newPullSecretJson: activeJson,
                          active: activeJson,
                        })
                      }}
                    />
                  </Flex>
                  {activeSource === 'existing' ? (
                    <FormGroup label={i18n('Existing pull secret')} fieldId="standalone-pull-secret-select">
                      <Select
                        isOpen={secretMenuOpen}
                        selected={fromCredential ? CREDENTIAL_PULL_SECRET_NAME : undefined}
                        onSelect={() => {
                          setSecretMenuOpen(false)
                          commit({ pullSecretSource: 'existing', active: fromCredential })
                        }}
                        onOpenChange={(isOpen) => setSecretMenuOpen(isOpen)}
                        toggle={(toggleRef) => (
                          <MenuToggle
                            ref={toggleRef}
                            id="standalone-pull-secret-select"
                            isFullWidth
                            isExpanded={secretMenuOpen}
                            isDisabled={!fromCredential}
                            onClick={() => setSecretMenuOpen((open) => !open)}
                            aria-label={i18n('Existing pull secret')}
                          >
                            {fromCredential ? (
                              <Flex direction={{ default: 'column' }} spaceItems={{ default: 'spaceItemsNone' }}>
                                <FlexItem>{CREDENTIAL_PULL_SECRET_NAME}</FlexItem>
                                <FlexItem>
                                  <Content component="small">
                                    {i18n(PULL_SECRET_FROM_CREDENTIAL, { name: credentialName })}
                                  </Content>
                                </FlexItem>
                              </Flex>
                            ) : (
                              i18n(PULL_SECRET_MISSING)
                            )}
                          </MenuToggle>
                        )}
                      >
                        <SelectList>
                          {fromCredential ? (
                            <SelectOption
                              value={CREDENTIAL_PULL_SECRET_NAME}
                              description={i18n(PULL_SECRET_FROM_CREDENTIAL, { name: credentialName })}
                              isSelected
                            >
                              {CREDENTIAL_PULL_SECRET_NAME}
                            </SelectOption>
                          ) : null}
                        </SelectList>
                      </Select>
                    </FormGroup>
                  ) : (
                    <Stack hasGutter>
                      <FormGroup label={i18n('Secret name')} isRequired fieldId="pull-new-name">
                        <TextInput
                          id="pull-new-name"
                          value={activeName}
                          validated={nameInvalid ? 'error' : 'default'}
                          placeholder={i18n('Enter a secret name')}
                          onChange={(_event, value) => {
                            setSecretName(value)
                            commit({
                              pullSecretSource: 'new',
                              pullSecretNameDraft: value,
                              newPullSecretJson: activeJson,
                              active: activeJson,
                            })
                          }}
                        />
                      </FormGroup>
                      <FormGroup label={i18n('Pull secret JSON')} isRequired fieldId="pull-manual-json">
                        <TextArea
                          id="pull-manual-json"
                          value={activeJson}
                          validated={jsonInvalid ? 'error' : 'default'}
                          placeholder={i18n('Paste pull secret JSON')}
                          onChange={(_event, value) => {
                            setSecretJson(value)
                            commit({
                              pullSecretSource: 'new',
                              pullSecretNameDraft: activeName,
                              newPullSecretJson: value,
                              active: value,
                            })
                          }}
                          resizeOrientation="vertical"
                        />
                        <HelperText>
                          <HelperTextItem>
                            {i18n('The new pull secret is stored securely for this cluster.')}
                          </HelperTextItem>
                        </HelperText>
                      </FormGroup>
                    </Stack>
                  )}
                </Stack>
              </FlexItem>
            </Flex>
          </StackItem>
        )}
        {showError && (
          <StackItem>
            <HelperText>
              <HelperTextItem variant="error">{error}</HelperTextItem>
            </HelperText>
          </StackItem>
        )}
      </Stack>
    </FormGroup>
  )
}

export default PullSecretField
