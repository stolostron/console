/* Copyright Contributors to the Open Cluster Management project */

import { nockDelete, nockGet, nockIgnoreApiPaths } from '../lib/nock-util'
import { waitForNocks } from '../lib/test-util'
import { ManagedClusterViewApiVersion, ManagedClusterViewKind, pollManagedClusterView } from './managedclusterview'

describe('pollManagedClusterView', () => {
  beforeEach(() => {
    nockIgnoreApiPaths()
  })

  it('preserves the generic failed-resource reason for callers to verify through a typed request', async () => {
    const resource = {
      apiVersion: ManagedClusterViewApiVersion,
      kind: ManagedClusterViewKind,
      metadata: { name: 'view', namespace: 'cluster' },
    }
    const message = 'Managed resource read failed'
    const getNock = nockGet(
      resource,
      {
        ...resource,
        status: {
          conditions: [
            {
              type: 'Processing',
              reason: 'GetResourceFailed',
              message,
              status: 'False',
              lastTransitionTime: new Date(),
            },
          ],
        },
      },
      200,
      false
    )
    const deleteNock = nockDelete(resource)

    await expect(pollManagedClusterView('view', 'cluster')).rejects.toMatchObject({
      message,
      reason: 'GetResourceFailed',
    })
    await waitForNocks([getNock, deleteNock])
  })
})
