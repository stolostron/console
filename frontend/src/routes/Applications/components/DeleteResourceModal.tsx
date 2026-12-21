/* Copyright Contributors to the Open Cluster Management project */

import { Button, Checkbox, Stack, StackItem } from '@patternfly/react-core'
import { ModalVariant } from '@patternfly/react-core/deprecated'
import { ExclamationTriangleIcon } from '@patternfly/react-icons'
import { AcmAlert, AcmModal } from '../../../ui-components'
import type { TFunction } from 'i18next'
import { Fragment, ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'
import { Trans } from '../../../lib/acm-i18next'
import { deleteApplication } from '../../../lib/delete-application'
import { ApplicationSetKind, IResource, PlacementApiVersion } from '../../../resources'
import '../css/DeleteResourceModal.css'

export interface IDeleteResourceModalProps {
  open: boolean
  canRemove: boolean
  resource: IResource
  warnings?: ReactNode
  loading: boolean
  appSetPlacement?: string
  appSetsSharingPlacement?: string[]
  appKind: string
  appSetApps?: string[]
  deleted?: (resource: IResource) => void
  close: () => void
  t: TFunction
  redirect?: string
}

export function DeleteResourceModal(props: IDeleteResourceModalProps | { open: false }) {
  const [removeAppSetResource, setRemoveAppSetResource] = useState<boolean>(false)
  const [deleteResourceError, setDeleteResourceError] = useState<string | undefined>(undefined)
  const [isDeleting, setIsDeleting] = useState<boolean>(false)
  const navigate = useNavigate()

  if (props.open === false) {
    return <></>
  }

  const toggleRemoveAppSetResources = () => {
    setRemoveAppSetResource(!removeAppSetResource)
  }

  const handleSubmit = () => {
    setDeleteResourceError(undefined)
    setIsDeleting(true)

    let childResources: any[] = []
    if (props.resource.kind === ApplicationSetKind && removeAppSetResource && !props.appSetsSharingPlacement?.length) {
      childResources = [
        {
          apiVersion: PlacementApiVersion,
          kind: 'Placement',
          name: props.appSetPlacement,
          namespace: props.resource.metadata?.namespace,
        },
      ]
    }

    deleteApplication(props.resource, childResources, props.deleted)
      .promise.then(() => {
        setIsDeleting(false)
        setRemoveAppSetResource(false)
        props.close()
        if (props.redirect) {
          void navigate(props.redirect)
        }
      })
      .catch((err: unknown) => {
        setIsDeleting(false)
        let message: string
        if (err instanceof Error) {
          message = err.message
        } else if (typeof err === 'string') {
          message = err
        } else {
          message = props.t('An unknown error occurred.')
        }
        setDeleteResourceError(message)
      })
  }

  const renderConfirmCheckbox = () => {
    const appTypeMsg = props.t('Remove ApplicationSet related resources')

    return (
      <Fragment>
        <div className="remove-app-modal-content-text">
          <p>
            <Trans
              i18nKey="Select <italic>{{appType}}</italic> to delete {{name}} and all related resources."
              values={{ appType: appTypeMsg, name: props.resource.metadata?.name! }}
              components={{ italic: <span className="italic-font" /> }}
            />
          </p>
        </div>
        <div className="remove-app-modal-content-data">
          <Checkbox
            id={'remove-app-resources'}
            isChecked={removeAppSetResource}
            onChange={toggleRemoveAppSetResources}
            label={appTypeMsg}
          />
        </div>
      </Fragment>
    )
  }

  const renderAppSetSharedResources = () => {
    return props.appSetsSharingPlacement && props.appSetPlacement && props.appSetsSharingPlacement.length > 0 ? (
      <div className="shared-resource-content">
        <div>
          <ExclamationTriangleIcon />
        </div>
        <div>
          <p>
            {props.t(
              'This application set uses placement "{{placement}}", which is not removable. This placement is shared by the following application set:',
              { placement: props.appSetPlacement, count: props.appSetsSharingPlacement.length }
            )}
          </p>
          <div>
            <ul>
              {props.appSetsSharingPlacement.map((appSet) => {
                return (
                  <div className="sibling-resource-content" key={appSet}>
                    <li>{appSet}</li>
                  </div>
                )
              })}
            </ul>
          </div>
        </div>
      </div>
    ) : (
      props.appSetPlacement && (
        <Fragment>
          {renderConfirmCheckbox()}
          <div className="remove-app-modal-content-data">
            {props.t('{{placement}} [Placement]', { placement: props.appSetPlacement })}
          </div>
        </Fragment>
      )
    )
  }

  const modalBody = () => {
    if (props.appKind === ApplicationSetKind) {
      return (
        props.appSetApps &&
        props.appSetApps.length > 0 && (
          <div className="remove-app-modal-content">
            <div className="remove-app-modal-content-text">
              <p>
                {props.t('The following Argo application(s) deployed by the application set will also be deleted:')}
              </p>
            </div>
            <div>
              <ul>
                {props.appSetApps.map((app) => {
                  return (
                    <div className="remove-app-modal-content-data" key={app}>
                      <li>{app}</li>
                    </div>
                  )
                })}
              </ul>
            </div>
            <br />
            {renderAppSetSharedResources()}
          </div>
        )
      )
    } else {
      return props.t('Are you sure that you want to continue?')
    }
  }
  const modalTitle = props.t('Permanently delete {{type}} {{name}}?', {
    name: props.resource.metadata?.name!,
    type: props.appKind,
  })
  return (
    <AcmModal
      id="remove-resource-modal"
      isOpen={props.open}
      title={modalTitle}
      aria-label={modalTitle}
      showClose={true}
      onClose={() => {
        setRemoveAppSetResource(false)
        setDeleteResourceError(undefined)
        props.close()
      }}
      variant={ModalVariant.medium}
      titleIconVariant="warning"
      position="top"
      actions={[
        <Button
          key="confirm"
          variant="danger"
          isDisabled={!props.canRemove || isDeleting}
          isLoading={isDeleting}
          onClick={() => handleSubmit()}
        >
          {props.t('Delete')}
        </Button>,
        <Button
          key="cancel"
          variant="link"
          isDisabled={isDeleting}
          onClick={() => {
            setRemoveAppSetResource(false)
            setDeleteResourceError(undefined)
            props.close()
          }}
        >
          {props.t('Cancel')}
        </Button>,
      ]}
    >
      <Stack hasGutter>
        {props.warnings && (
          <StackItem>
            <AcmAlert variant="warning" title={props.warnings} isInline />
          </StackItem>
        )}
        {deleteResourceError && (
          <StackItem>
            <AcmAlert
              data-testid={'delete-resource-error'}
              variant="danger"
              title={deleteResourceError}
              isInline
              noClose
            />
          </StackItem>
        )}
        <StackItem>{modalBody()}</StackItem>
      </Stack>
    </AcmModal>
  )
}
