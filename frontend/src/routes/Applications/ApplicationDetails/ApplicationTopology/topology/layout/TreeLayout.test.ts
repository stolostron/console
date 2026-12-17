/* Copyright Contributors to the Open Cluster Management project */

import { calculateNodeOffsets } from './TreeLayout'

describe('TreeLayout', () => {
  it('lays out an application and its deployed resource', () => {
    const result = calculateNodeOffsets(
      {
        nodes: [
          { id: 'application', name: 'demo', namespace: 'default', type: 'application', specs: {} },
          { id: 'deployment', name: 'web', namespace: 'default', type: 'deployment', specs: {} },
        ],
        links: [{ source: 'application', target: 'deployment' }],
      },
      { xSpacer: 70, ySpacer: 60, nodeWidth: 65, nodeHeight: 65 }
    )

    expect(result.layout).toBe('TreeLayout')
    expect(Object.keys(result.nodeOffsetMap).sort()).toEqual(['application', 'deployment'])
    expect(result.nodeOffsetMap.application.dx).toBe(-32.5)
    expect(result.nodeOffsetMap.deployment.dx).toBe(result.nodeOffsetMap.application.dx)
    expect(result.nodeOffsetMap.application.dy).toBeLessThan(result.nodeOffsetMap.deployment.dy)
  })
})
