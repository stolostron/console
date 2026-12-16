/* Copyright Contributors to the Open Cluster Management project */
'use strict'

/**
 * Returns true when a control is considered hidden.
 * Mirrors ControlPanel.isHidden — supports boolean, string 'true', and
 * functional hidden(control, controlData) forms.
 */
export const isControlHidden = (control, controlData) => {
  const { hidden } = control
  return hidden === true || hidden === 'true' || (typeof hidden === 'function' && hidden(control, controlData))
}

/**
 * True when a required, visible control has no usable value.
 * Hidden and disabled controls are never considered missing.
 */
export const isRequiredValueMissing = (control, controlData) => {
  if (!control || isControlHidden(control, controlData) || control.disabled) {
    return false
  }
  const required = control.validation?.required
  if (!required) {
    return false
  }
  const { active, type } = control
  if (type === 'cards') {
    return !active || active.length === 0 || typeof active[0] !== 'string'
  }
  if (type === 'multiselect' || type === 'labels') {
    return !Array.isArray(active) || active.length === 0
  }
  return active === undefined || active === null || active === ''
}

/**
 * True when a visible mustValidate control has not set its own isComplete.
 * Do not infer this from the step title, and do not require control.exception
 * (that flag paints the step danger icon before the user has edited the field).
 */
const isMustValidateIncomplete = (control) => Boolean(control?.mustValidate) && control.isComplete !== true

/**
 * True when this step still has required fields to fill, incomplete mustValidate
 * controls, or validation exceptions.
 */
export const hasIncompleteRequiredControls = (controls = [], controlData = controls) => {
  return controls.some((control) => {
    // Disabled/hidden controls (and their children) must not block wizard navigation.
    if (isControlHidden(control, controlData) || control.disabled) {
      return false
    }
    if (control.type === 'group') {
      const groups = control.active || []
      return groups.some((groupControls) =>
        (groupControls || []).some((groupControl) => {
          if (isControlHidden(groupControl, controlData) || groupControl.disabled) {
            return false
          }
          return (
            isRequiredValueMissing(groupControl, controlData) ||
            !!groupControl.exception ||
            isMustValidateIncomplete(groupControl)
          )
        })
      )
    }
    return isRequiredValueMissing(control, controlData) || !!control.exception || isMustValidateIncomplete(control)
  })
}

/**
 * True when any reviewed control (outside review-type steps) has an exception.
 * Mirrors ControlPanelFinish.hasReviewExceptions including omitFromReview,
 * disabled, group.active[].exception and summary(control,i18n).exception.
 */
export const hasReviewExceptions = (details = [], i18n) => {
  return details.some(({ title, sections = [] }) => {
    if (title?.type === 'review') {
      return false
    }
    return sections.some(({ content = [] }) =>
      content.some((control) => {
        if (control.omitFromReview || control.disabled) {
          return false
        }
        if (control.exception) {
          return true
        }
        if (control.type === 'group') {
          return (control.active || []).some((groupControls) =>
            (groupControls || []).some((groupControl) => {
              if (groupControl.omitFromReview || groupControl.disabled) {
                return false
              }
              if (groupControl.exception) {
                return true
              }
              if (typeof groupControl.summary === 'function') {
                const rows = groupControl.summary(groupControl, i18n) || []
                return rows.some((row) => !!row.exception)
              }
              return false
            })
          )
        }
        if (typeof control.summary === 'function') {
          const rows = control.summary(control, i18n) || []
          return rows.some((row) => !!row.exception)
        }
        return false
      })
    )
  })
}

/** Internal helper: flatten all controls from wizard steps. */
const flattenStepControls = (steps = []) => steps.flatMap(({ controls = [] }) => controls)

/**
 * Highest step index the user may navigate to (inclusive).
 *
 * Default (validateRequiredFields falsy): preserve legacy ControlPanelWizard
 * gating, including `validStepIndex || steps.length + 1`. AI/CIM put
 * mustValidate on step 0 and never set step isComplete true, so index 0 was
 * falsy and those wizards stayed fully unlocked — keep that behavior.
 *
 * Opt-in (validateRequiredFields true): also stop on empty required fields and
 * on mustValidate controls whose own isComplete is not true. Review steps still
 * use the step title's isComplete. Index 0 is a real gate (do not use `||`).
 */
export const getMaxEnabledStepIndex = (steps = [], { validateRequiredFields = false } = {}) => {
  const controlData = flattenStepControls(steps)

  if (!validateRequiredFields) {
    let validStepIndex
    for (let index = 0; index < steps.length; index++) {
      const { title: control = {}, controls = [] } = steps[index]
      const { isComplete, type = 'step' } = control
      if (type === 'step') {
        if (controls.some(({ mustValidate }) => mustValidate && !isComplete)) {
          validStepIndex = index
          break
        }
      } else if (type === 'review' && !isComplete) {
        // Legacy did not break here — later mustValidate steps can still win.
        validStepIndex = index
      }
    }
    return validStepIndex || steps.length + 1
  }

  for (let index = 0; index < steps.length; index++) {
    const { title: control = {}, controls = [] } = steps[index]
    const { isComplete, type = 'step' } = control
    if (type === 'step') {
      const mustValidateIncomplete = controls.some(
        (child) => isMustValidateIncomplete(child) && !isControlHidden(child, controlData) && !child.disabled
      )
      const requiredIncomplete = hasIncompleteRequiredControls(controls, controlData)
      if (mustValidateIncomplete || requiredIncomplete) {
        return index
      }
    } else if (type === 'review' && !isComplete) {
      return index
    }
  }
  return steps.length + 1
}
