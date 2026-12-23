/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import React from 'react'
import { Button, Popover } from '@patternfly/react-core'
import HelpIcon from '@patternfly/react-icons/dist/js/icons/help-icon'
import PropTypes from 'prop-types'

class Tooltip extends React.PureComponent {
  static propTypes = {
    className: PropTypes.string,
    control: PropTypes.object.isRequired,
    i18n: PropTypes.func,
  }

  render() {
    const { control, className } = this.props
    const { controlId, tooltip } = control
    return tooltip ? (
      <Popover id={`${controlId}-label-help-popover`} bodyContent={tooltip}>
        <Button
          id={`${controlId}-label-help-button`}
          variant="plain"
          aria-label="More info"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          icon={<HelpIcon noVerticalAlign />}
          className={`pf-v6-c-form__group-label-help ${className || ''}`}
        />
      </Popover>
    ) : null
  }
}

export default Tooltip
