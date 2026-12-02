/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import PropTypes from 'prop-types'

export const DNS_LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?'
export const PREFIX = `${DNS_LABEL}(?:\\.${DNS_LABEL})*/`
export const NAME_OR_VALUE = '[a-z0-9A-Z](?:[a-z0-9A-Z_.-]{0,61}[a-z0-9A-Z])?'
export const regex = new RegExp(`^((?:${PREFIX})?${NAME_OR_VALUE})=(${NAME_OR_VALUE})?$`)
export const KEY_REGEX = new RegExp(`^(?:${PREFIX})?${NAME_OR_VALUE}$`)
export const VALUE_REGEX = new RegExp(`^${NAME_OR_VALUE}$`)
export const KEY_CAPTURE_GROUP_INDEX = 1
export const VALUE_CAPTURE_GROUP_INDEX = 2

export const controlPanelLabelsPropTypes = {
  control: PropTypes.object,
  controlData: PropTypes.array,
  controlId: PropTypes.string,
  handleChange: PropTypes.func,
  i18n: PropTypes.func,
}

export function deleteActiveLabel(control, handleChange, index) {
  const { active = [] } = control
  active.splice(index, 1)
  handleChange(control)
}
