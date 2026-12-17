/* Copyright Contributors to the Open Cluster Management project */

import type { IResource, IUIData, OCPAppResource } from '../../../resources'
import { ApplicationStatus } from './application-status'

export type IApplicationResource = (IResource<ApplicationStatus> | OCPAppResource<ApplicationStatus>) & {
  id: string
  uidata?: Pick<IUIData, 'appSetModelType'>
}
