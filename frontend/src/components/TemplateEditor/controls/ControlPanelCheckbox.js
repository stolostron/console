/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import React from 'react'
import PropTypes from 'prop-types'
import { Checkbox, Radio, Switch } from '@patternfly/react-core'
import ControlPanelFormGroup from './ControlPanelFormGroup'
import { ControlPanelHelperText } from './ControlPanelHelperText'

class ControlPanelCheckbox extends React.Component {
  static propTypes = {
    control: PropTypes.object,
    controlId: PropTypes.string,
    handleChange: PropTypes.func,
    i18n: PropTypes.func,
  }

  constructor(props) {
    super(props)
    this.state = {}
  }

  setControlRef = (control, ref) => {
    control.ref = ref
  }

  render() {
    const { controlId, control, controlData, handleChange, i18n } = this.props
    const { name, active, type, variant, switchTitle, disabled = false } = control
    const checked = typeof active === 'boolean' ? active : active === 'true'

    const onChange = (_event, nextChecked) => {
      control.active = typeof nextChecked === 'boolean' ? nextChecked : !checked
      handleChange()
    }

    if (variant === 'switch') {
      return (
        <div className="creation-view-controls-switch" ref={this.setControlRef.bind(this, control)}>
          {switchTitle ? (
            <span className="creation-view-controls-switch__title" id={`${controlId}-title`}>
              {switchTitle}
            </span>
          ) : null}
          <Switch
            id={controlId}
            label={name}
            isChecked={checked}
            isDisabled={disabled}
            onChange={onChange}
            data-testid={`checkbox-${controlId}`}
          />
          <ControlPanelHelperText control={control} controlData={controlData} controlId={controlId} i18n={i18n} />
        </div>
      )
    }

    const Input = type === 'radio' ? Radio : Checkbox
    return (
      <React.Fragment>
        <div
          style={{ flexDirection: 'column', alignItems: 'flex-start' }}
          className="creation-view-controls-checkbox"
          ref={this.setControlRef.bind(this, control)}
        >
          <div style={{ display: 'flex', alignItems: 'baseline' }}>
            <Input
              aria-label={name}
              id={controlId}
              isChecked={checked}
              isDisabled={disabled}
              onChange={onChange}
              data-testid={`checkbox-${controlId}`}
            />
            <ControlPanelFormGroup
              i18n={i18n}
              controlId={controlId}
              control={control}
              controlData={controlData}
              omitHelperText={true}
            />
          </div>
          <ControlPanelHelperText control={control} controlData={controlData} controlId={controlId} i18n={i18n} />
        </div>
      </React.Fragment>
    )
  }
}

export default ControlPanelCheckbox
