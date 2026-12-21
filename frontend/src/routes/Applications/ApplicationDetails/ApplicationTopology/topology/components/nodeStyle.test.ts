/* Copyright Contributors to the Open Cluster Management project */
import { AppSetModelType } from '~/resources'

jest.mock('@patternfly/react-topology', () => ({
  NodeStatus: {
    success: 'success',
    danger: 'danger',
    warning: 'warning',
    default: 'default',
  },
}))

jest.mock('./nodeStatusIcons.css', () => ({}))

import * as nodeStyleAPI from './nodeStyle'

describe('nodeStyle tests', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  test('git node label joins path and chart from spec.resources', () => {
    const result = nodeStyleAPI.getNodeStyle(
      {
        uid: 'u',
        name: 'repo',
        namespace: 'ns',
        type: 'git',
        specs: {
          resources: [{ path: 'apps/foo' }, { chart: 'mychart' }],
        },
      },
      undefined
    )
    expect(result.label).toBe('apps/foo, mychart')
  })

  test('git node label is Repo when resources missing or empty', () => {
    expect(
      nodeStyleAPI.getNodeStyle({ uid: 'u', name: 'repo', namespace: 'ns', type: 'git', specs: {} }, undefined).label
    ).toBe('Repo')
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'repo', namespace: 'ns', type: 'git', specs: { resources: [] } },
        undefined
      ).label
    ).toBe('Repo')
  })

  test('git node uses path when no chart property (argo git default)', () => {
    const result = nodeStyleAPI.getNodeStyle(
      {
        uid: 'u',
        name: 'repo',
        namespace: 'ns',
        type: 'git',
        specs: {
          resources: [{ path: 'manifests' }],
        },
      },
      undefined
    )
    expect(result.label).toBe('manifests')
  })

  test('git node truncates long Go template path at 20 characters', () => {
    const result = nodeStyleAPI.getNodeStyle(
      {
        uid: 'u',
        name: 'repo',
        namespace: 'ns',
        type: 'git',
        specs: {
          resources: [{ path: '{{.path.basename}}/deploy' }],
        },
      },
      undefined
    )
    expect(result.label).toBe('{{.path.basename}}/d…')
    expect(result.label).toHaveLength(21)
  })

  test('git node does not truncate label at exactly 20 characters', () => {
    const result = nodeStyleAPI.getNodeStyle(
      {
        uid: 'u',
        name: 'repo',
        namespace: 'ns',
        type: 'git',
        specs: {
          resources: [{ path: '12345678901234567890' }],
        },
      },
      undefined
    )
    expect(result.label).toBe('12345678901234567890')
  })

  test('git node truncates joined multi-resource label over 20 characters', () => {
    const result = nodeStyleAPI.getNodeStyle(
      {
        uid: 'u',
        name: 'repo',
        namespace: 'ns',
        type: 'git',
        specs: {
          resources: [{ path: 'apps/frontend' }, { path: 'apps/backend' }],
        },
      },
      undefined
    )
    expect(result.label).toBe('apps/frontend, apps/…')
  })

  test('chart node uses same label rules as git', () => {
    const result = nodeStyleAPI.getNodeStyle(
      {
        uid: 'u',
        name: 'repo',
        namespace: 'ns',
        type: 'chart',
        specs: {
          resources: [{ chart: 'redis' }],
        },
      },
      undefined
    )
    expect(result.label).toBe('redis')
  })

  test('cluster label uses single cluster name or Multiple Clusters', () => {
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'c', namespace: '', type: 'cluster', specs: { clustersNames: ['only'] } },
        undefined
      ).label
    ).toBe('only')
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'c', namespace: '', type: 'cluster', specs: { clustersNames: ['a', 'b'] } },
        undefined
      ).label
    ).toBe('Multiple Clusters')
  })

  test('application and applicationset labels', () => {
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'app', namespace: 'ns', type: 'application', specs: { applicationName: 'hello' } },
        undefined
      ).label
    ).toBe('hello')
    expect(
      nodeStyleAPI.getNodeStyle({ uid: 'u', name: 'app', namespace: 'ns', type: 'application', specs: {} }, undefined)
        .label
    ).toBe('Application')
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'as', namespace: 'ns', type: 'applicationset', specs: { raw: { isChild: true } } },
        undefined
      ).label
    ).toBe('Application Set')
    expect(
      nodeStyleAPI.getNodeStyle(
        {
          uid: 'u',
          name: 'as',
          namespace: 'ns',
          type: 'applicationset',
          specs: { appSetModelType: AppSetModelType.manifestPullModel },
        },
        undefined
      ).label
    ).toBe('Manifest Pull Application Set')
    expect(
      nodeStyleAPI.getNodeStyle(
        {
          uid: 'u',
          name: 'as',
          namespace: 'ns',
          type: 'applicationset',
          specs: { appSetModelType: AppSetModelType.manifestPushModel },
        },
        undefined
      ).label
    ).toBe('Manifest Push Application Set')
  })

  test('placementDecision and default type labels', () => {
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'pd', namespace: 'ns', type: 'placementDecision', specs: {} },
        undefined
      ).label
    ).toBe('Placement Decision')
    expect(
      nodeStyleAPI.getNodeStyle({ uid: 'u', name: 'a', namespace: 'ns', type: 'argocd', specs: {} }, undefined).label
    ).toBe('Argo CD')
    expect(
      nodeStyleAPI.getNodeStyle(
        { uid: 'u', name: 'a', namespace: 'ns', type: undefined as unknown as string, specs: {} },
        undefined
      ).label
    ).toBe('')
  })

  test('cluster status icons from clusterStatus', () => {
    expect(
      nodeStyleAPI.getNodeStyle(
        {
          uid: 'u',
          name: 'c',
          namespace: '',
          type: 'cluster',
          specs: {
            clusterStatus: {
              hasWarning: false,
              hasFailure: true,
              isDisabled: false,
              hasViolations: false,
              isOffline: false,
            },
          },
        },
        undefined
      ).status
    ).toBe('danger')
    expect(
      nodeStyleAPI.getNodeStyle(
        {
          uid: 'u',
          name: 'c',
          namespace: '',
          type: 'cluster',
          specs: {
            clusterStatus: {
              hasWarning: true,
              hasFailure: false,
              isDisabled: true,
              hasViolations: false,
              isOffline: false,
            },
          },
        },
        undefined
      )
    ).toEqual(
      expect.objectContaining({
        status: 'warning',
        isDisabled: true,
      })
    )
  })

  test.each([
    ['none', 'default', undefined],
    ['red', 'danger', 'failure'],
    ['yellow', 'warning', 'warning'],
    ['orange', 'default', 'pending'],
    ['green', 'success', 'success'],
    ['spinner', 'default', 'spinner'],
    ['sync', 'default', 'sync'],
  ] as const)('pulse %s maps to status %s', (pulse, status, expectedIcon) => {
    const result = nodeStyleAPI.getNodeStyle(
      { uid: 'u', name: 'n', namespace: 'ns', type: 'deployment', specs: { pulse } },
      undefined
    )
    expect(result.status).toBe(status)
    expect(result.statusIcon?.icon).toBe(expectedIcon)
  })

  test('defaults offset when undefined', () => {
    const result = nodeStyleAPI.getNodeStyle(
      { uid: 'u', name: 'n', namespace: 'ns', type: 'service', specs: {} },
      undefined
    )
    expect(result.dx).toBe(0)
    expect(result.dy).toBe(0)
  })
})
