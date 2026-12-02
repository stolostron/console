/* Copyright Contributors to the Open Cluster Management project */

import { AcmHelperText } from '~/ui-components/AcmHelperText/AcmHelperText'
import { useDynamicPropertyValues } from '../helpers/dynamicProperties'
import type { TFunction } from 'i18next'

export const ControlPanelHelperText = (props: {
  control: any
  controlData: any
  controlId: string
  i18n: TFunction
}) => {
  const { controlId, control, controlData, i18n } = props
  const { exception, tip } = control
  const { info } = useDynamicPropertyValues(control, controlData, i18n, ['info'])

  if (exception) {
    return <AcmHelperText controlId={controlId} helperText={undefined} validated="error" error={exception} />
  }

  // Prefer info over tip; both use PatternFly FormHelperText via AcmHelperText (theme-safe).
  return <AcmHelperText controlId={controlId} helperText={info || tip} validated={undefined} error={undefined} />
}
