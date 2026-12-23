/* Copyright Contributors to the Open Cluster Management project */
'use strict'

import i18n from 'i18next'
import { getIPValidator } from '../utils/validation-types'
import { validateControls, validateMultiTextControl } from './validate-controls'
const t = i18n.t.bind(i18n)

export const returnControl = (activeValue) => ({
  tooltip: 'Add the ingress to be created',
  id: 'ingressVIP',
  type: 'multitext',
  name: 'IngressVIPs',
  placeholder: 'Enter ingressVIP',
  addButtonText: 'Add additional ingressVIP',
  active: {
    multitextEntries: [''],
  },
  controlData: [
    {
      id: 'ingressVIP',
      type: 'multitextMember',
      active: activeValue,
      validation: getIPValidator({ subnet: { groupID: 'settings', controlID: 'cidr' }, optional: false }),
    },
  ],
  exception: '',
  validation: getIPValidator({ subnet: { groupID: 'settings', controlID: 'cidr' }, optional: false }),
})

const cidrValidationMessage = 'Value must be valid IPv4 or IPv6 format.'

describe('validate-control helper validateMultiTextControl', () => {
  it('adds exception for faulty input', () => {
    const control = returnControl('faulty input')
    validateMultiTextControl(control, [control], {}, {}, false, t)
    expect(control.exception).toEqual(cidrValidationMessage)
  })
  it('makes exception undefined for valid input', () => {
    const control = returnControl('10.0.0.1')
    validateMultiTextControl(control, [control], {}, {}, false, t)
    expect(control.exception).toEqual(undefined)
  })
})

describe('validateSingleSelectControl', () => {
  const yaml = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: demo\n'

  it('uses the required message when the active value is not an option', () => {
    const control = {
      id: 'connection',
      type: 'singleselect',
      active: 'infra-cluster-credentials',
      available: ['gal-pull', 'pull-secret-hcp'],
      validation: {
        required: true,
        notification: 'Select a connection',
      },
    }

    validateControls([], yaml, [], undefined, undefined, [control], true, t)

    expect(control.exception).toBe('Select a connection')
  })

  it('keeps the generic message when a singleselect has no required notification', () => {
    const control = {
      id: 'connection',
      type: 'singleselect',
      active: 'infra-cluster-credentials',
      available: ['gal-pull'],
      validation: { required: false },
    }

    validateControls([], yaml, [], undefined, undefined, [control], false, t)

    expect(control.exception).toBe("The 'infra-cluster-credentials' key must point to one of these values: gal-pull")
  })
})

describe('validateCardsControl contextTester', () => {
  it('sets an exception when the cards contextTester fails', () => {
    const control = {
      id: 'networkingMode',
      type: 'cards',
      active: 'pod',
      validation: {
        required: true,
        contextTester: () => 'This credential needs a kubeconfig',
      },
    }

    validateControls(
      [],
      'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: demo\n',
      [],
      undefined,
      undefined,
      [control],
      false,
      t
    )

    expect(control.exception).toBe('This credential needs a kubeconfig')
  })

  it('leaves cards clear when the contextTester returns nothing', () => {
    const control = {
      id: 'networkingMode',
      type: 'cards',
      active: 'pod',
      validation: {
        required: true,
        contextTester: () => undefined,
      },
    }

    validateControls(
      [],
      'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: demo\n',
      [],
      undefined,
      undefined,
      [control],
      false,
      t
    )

    expect(control.exception).toBeUndefined()
  })
})
