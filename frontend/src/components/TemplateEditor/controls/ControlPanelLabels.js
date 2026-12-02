/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import ControlPanelLabelsKeyValue from './ControlPanelLabelsKeyValue'
import ControlPanelLabelsLegacy from './ControlPanelLabelsLegacy'
import { controlPanelLabelsPropTypes } from './controlPanelLabelsShared'

export {
  DNS_LABEL,
  PREFIX,
  NAME_OR_VALUE,
  regex,
  KEY_REGEX,
  VALUE_REGEX,
  KEY_CAPTURE_GROUP_INDEX,
  VALUE_CAPTURE_GROUP_INDEX,
} from './controlPanelLabelsShared'

/** Routes to legacy key=value or opt-in key/value UI (control.variant === 'keyValue'). */
function ControlPanelLabels(props) {
  if (props.control?.variant === 'keyValue') {
    return <ControlPanelLabelsKeyValue {...props} />
  }
  return <ControlPanelLabelsLegacy {...props} />
}

ControlPanelLabels.propTypes = controlPanelLabelsPropTypes

export default ControlPanelLabels
