/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import React from 'react'
import classNames from 'classnames'
import PropTypes from 'prop-types'
import { ExpandableSectionToggle } from '@patternfly/react-core'

class ControlPanelDisclosure extends React.Component {
  static propTypes = {
    children: PropTypes.node,
    control: PropTypes.object,
    controlId: PropTypes.string,
    i18n: PropTypes.func,
  }

  constructor(props) {
    super(props)
    const { collapsed = false } = props.control || {}
    this.state = { isExpanded: !collapsed }
  }

  handleToggle = (isExpanded) => {
    const { control } = this.props
    if (control) {
      control.collapsed = !isExpanded
    }
    this.setState({ isExpanded })
  }

  render() {
    const { children, control, controlId } = this.props
    const { title, collapsedTitle } = control || {}
    const { isExpanded } = this.state
    const label = isExpanded ? title : collapsedTitle || title
    const contentId = `${controlId}-content`
    const toggleId = `${controlId}-toggle`
    return (
      <div className="creation-view-disclosure">
        <ExpandableSectionToggle
          isExpanded={isExpanded}
          onToggle={this.handleToggle}
          toggleId={toggleId}
          contentId={contentId}
        >
          <span className="creation-view-disclosure__title">{label}</span>
        </ExpandableSectionToggle>
        <div
          id={contentId}
          className={classNames('creation-view-disclosure__body', { collapsed: !isExpanded })}
          hidden={!isExpanded}
        >
          {children}
        </div>
      </div>
    )
  }
}

export default ControlPanelDisclosure
