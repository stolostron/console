// Copyright (c) 2020 Red Hat, Inc.
// Copyright Contributors to the Open Cluster Management project

import i18n from 'i18next'
import { v4 as uuidv4 } from 'uuid'
import { nockIgnoreApiPaths, nockList, nockOff } from '../../../../../lib/nock-util'
import { waitForNock } from '../../../../../lib/test-util'
import type { DetailItem, DetailsList, NodeLike, ResourceAction, Translator } from '../types'
import {
  addIngressNodeInfo,
  addNodeInfoPerCluster,
  addNodeOCPRouteLocationForCluster,
  addNodeServiceLocation,
  addNodeServiceLocationForCluster,
  addOCPRouteLocation,
  addPropertyToList,
  checkNotOrObjects,
  createEditLink,
  createResourceSearchLink,
  getNodePropery,
  parseApplicationNodeName,
  processResourceActionLink,
} from './diagram-helpers'

// Mock UUID v4 to return predictable values during testing
jest.mock('uuid', () => ({
  v4: jest.fn(),
}))

const mockUuidV4 = jest.mocked(uuidv4 as () => string)
const MOCKED_UUID = 'test-action-uuid-12345'

const t: Translator = i18n.t.bind(i18n)

// Provide an empty implementation for window.open
window.open = jest.fn()

const node: NodeLike = {
  specs: {
    raw: {
      metadata: {
        name: 'nodeName',
        namespace: 'nodeNS',
      },
    },
  },
}

const propPath: string[] = ['specs', 'raw', 'spec', 'clusterSelector', 'matchLabels']
const propPath_found: string[] = ['specs', 'raw', 'metadata', 'namespace']
const key = 'nskey'
const defaultValue = 'test'

describe('getNodePropery', () => {
  const result: DetailItem = { labelValue: 'nskey', value: 'test' }
  it('get property nodes, not found', () => {
    expect(getNodePropery(node, propPath, key, defaultValue)).toEqual(result)
  })
})

describe('getNodePropery', () => {
  it('get property nodes, not found, no default value', () => {
    expect(getNodePropery(node, propPath, key)).toEqual(undefined)
  })
})

describe('getNodePropery', () => {
  const result: DetailItem = { labelValue: 'nskey', value: 'nodeNS' }

  it('get property nodes, found', () => {
    expect(getNodePropery(node, propPath_found, key)).toEqual(result)
  })
})

const list: DetailItem[] = []
describe('addPropertyToList', () => {
  const result: DetailItem[] = [{ labelValue: 'nskey', value: 'nodeNS' }]
  const data: DetailItem = { labelValue: 'nskey', value: 'nodeNS' }
  it('addPropertyToList', () => {
    expect(addPropertyToList(list, data)).toEqual(result)
  })
})

describe('addPropertyToList undefined list', () => {
  const data: DetailItem = { labelValue: 'nskey', value: 'nodeNS' }
  it('addPropertyToList', () => {
    expect(addPropertyToList(undefined, data)).toEqual(undefined)
  })
})

describe('addPropertyToList undefined data', () => {
  it('addPropertyToList', () => {
    expect(addPropertyToList(list, undefined)).toEqual(list)
  })
})

describe('addPropertyToList falsy defined data', () => {
  it('pushes false', () => {
    expect(addPropertyToList<boolean>([], false)).toEqual([false])
  })
})

describe('createResourceSearchLink for undefined details', () => {
  const node: NodeLike = {
    id: 'id',
    specs: {
      row: 20,
      pulse: 'orange',
    },
  }
  const result = { type: 'link', value: null }
  it('createResourceSearchLink for undefined details', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for cluster node no name', () => {
  const node: NodeLike = {
    id: 'id',
    type: 'cluster',
    specs: {
      clusters: [],
    },
  }
  const result = {
    type: 'link',
    value: {
      data: { action: 'show_search', kind: 'cluster', name: 'undefined' },
      id: 'id',
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for cluster node no name', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for cluster node w name', () => {
  const node: NodeLike = {
    id: 'id',
    type: 'cluster',
    name: 'a, b, c',
    specs: {
      clusters: [],
    },
  }
  const result = {
    type: 'link',
    value: {
      data: { action: 'show_search', kind: 'cluster', name: 'a,b,c' },
      id: 'id',
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for cluster node w name', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for cluster', () => {
  const node: NodeLike = {
    type: 'cluster',
    name: 'cls1, cls2, cls3',
    namespace: 'ns',
    specs: {
      clusters: [],
    },
  }
  const result = {
    type: 'link',
    value: {
      data: { action: 'show_search', kind: 'cluster', name: 'cls1,cls2,cls3' },
      id: undefined,
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for cluster', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for PR', () => {
  const node: NodeLike = {
    type: 'placement',
    name: 'rule1',
    namespace: 'ns',
    specs: {
      raw: {
        metadata: {
          namespace: 'ns',
        },
      },
    },
  }
  const result = {
    type: 'link',
    value: {
      data: {
        action: 'show_search',
        kind: 'Placement',
        name: 'rule1',
        namespace: 'ns',
      },
      id: undefined,
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for PR', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for details', () => {
  const node: NodeLike = {
    type: 'deployment',
    name: 'name',
    namespace: 'ns',
    specs: {
      raw: {
        metadata: {
          namespace: 'ns',
        },
      },
    },
  }
  const result = {
    type: 'link',
    value: {
      data: {
        action: 'show_search',
        kind: 'deployment',
        name: 'name',
        namespace: 'ns',
      },
      id: undefined,
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for details', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for details with model info, unique names', () => {
  const node: NodeLike = {
    type: 'deployment',
    name: 'name',
    namespace: 'ns',
    specs: {
      deploymentModel: {
        obj1_cls1: {
          name: 'obj1',
          namespace: 'ns1',
        },
        obj2_cls1: {
          name: 'obj2',
          namespace: 'ns2',
        },
      },
    },
  }
  const result = {
    type: 'link',
    value: {
      data: {
        action: 'show_search',
        kind: 'deployment',
        name: 'obj1,obj2',
        namespace: 'ns1,ns2',
      },
      id: undefined,
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for details with model info, unique names', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for details with model info, same names', () => {
  const node: NodeLike = {
    type: 'deployment',
    name: 'name',
    namespace: 'ns',
    specs: {
      deploymentModel: {
        obj1_cls1: {
          name: 'name',
          namespace: 'ns1',
        },
        obj2_cls1: {
          name: 'name',
          namespace: 'ns',
        },
      },
    },
  }
  const result = {
    type: 'link',
    value: {
      data: {
        action: 'show_search',
        kind: 'deployment',
        name: 'name',
        namespace: 'ns1,ns',
      },
      id: undefined,
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for details with model info, same names', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('createResourceSearchLink for application node', () => {
  const node: NodeLike = {
    type: 'application',
    id: 'application--app-test',
    name: '',
    namespace: 'ns',
    specs: {
      pulse: 'green',
    },
  }
  const result = {
    type: 'link',
    value: {
      data: {
        action: 'show_search',
        kind: 'application',
        name: 'app-test',
        namespace: '',
      },
      id: 'application--app-test',
      indent: true,
      label: 'Launch resource in Search',
    },
  }
  it('createResourceSearchLink for app node', () => {
    expect(createResourceSearchLink(node, t)).toEqual(result)
  })
})

describe('addNodeOCPRouteLocationForCluster no host spec', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-deployment--deployment--mortgage-app-deploy',

    clusters: {
      specs: {
        clusters: [
          {
            metadata: {
              name: 'possiblereptile',
            },
            clusterip: 'aaa',
          },
        ],
      },
    },
    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            cluster: 'possiblereptile',
          },
        ],
      },
      raw: {
        kind: 'Route',
        metadata: {
          namespace: 'default',
        },
      },
    },
  }
  const obj: NodeLike = {
    id: 'objID',
  }
  const result = [
    {
      indent: true,
      type: 'link',
      value: {
        data: {
          action: 'open_route_url',
          routeObject: {
            id: 'objID',
          },
        },
        id: '0',
        labelValue: 'Launch Route URL',
      },
    },
  ]
  it('addNodeOCPRouteLocationForCluster no host spec', () => {
    expect(addNodeOCPRouteLocationForCluster(node, obj, [], t)).toEqual(result)
  })
})

describe('addOCPRouteLocation spec no tls', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-deployment--deployment--mortgage-app-deploy',
    clusters: {
      specs: {
        clusters: [
          {
            metadata: {
              name: 'possiblereptile',
            },
            clusterip: 'aaa',
          },
        ],
      },
    },
    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            kind: 'route',
            namespace: 'default',
            cluster: 'possiblereptile',
          },
        ],
      },
      raw: {
        kind: 'Route',
        spec: {
          metadata: {
            namespace: 'default',
          },
          host: '1.1.1',
        },
      },
    },
  }
  const result: DetailsList = []
  it('addOCPRouteLocation no tls', () => {
    expect(addOCPRouteLocation(node, 'possiblereptile', 'default', [], t)).toEqual(result)
  })
})

describe('addNodeOCPRouteLocationForCluster spec no route', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',

    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      template: {
        template: {
          kind: 'Route',
          spec: {
            metadata: {
              namespace: 'default',
            },
            host: '1.1.1',
          },
        },
      },
    },
  }
  const result = [{ type: 'spacer' }]
  it('addNodeOCPRouteLocationForCluster no route', () => {
    expect(addNodeOCPRouteLocationForCluster(node, null, [], t)).toEqual(result)
  })
})

describe('addOCPRouteLocation spec with tls', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',
    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      raw: {
        kind: 'Route',
        spec: {
          metadata: {
            namespace: 'default',
          },
          tls: {},
          host: '1.1.1',
        },
      },
    },
  }
  it('addOCPRouteLocation with tls', () => {
    expect(addOCPRouteLocation(node, 'possiblereptile', 'default', [], t)).toEqual([])
  })
})

describe('addNodeOCPRouteLocationForCluster', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',
    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      template: {
        template: {
          kind: 'Route',
          spec: {
            metadata: {
              namespace: 'default',
            },
            tls: {},
            host: '1.1.1',
          },
        },
      },
    },
  }

  const result = [{ type: 'spacer' }]
  it('addNodeOCPRouteLocationForCluster with tls and host', () => {
    expect(addNodeOCPRouteLocationForCluster(node, null, [], t)).toEqual(result)
  })
})

describe('addNodeOCPRouteLocationForCluster', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',
    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      template: {
        template: {
          kind: 'Route',
          spec: {
            metadata: {
              namespace: 'default',
            },
            tls: {},
            host: '1.1.1',
          },
        },
      },
    },
  }

  const result = [{ type: 'spacer' }]
  it('addNodeOCPRouteLocationForCluster with tls and no obj', () => {
    expect(addNodeOCPRouteLocationForCluster(node, undefined, [], t)).toEqual(result)
  })
})

describe('addNodeOCPRouteLocationForCluster', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',
    clusters: {
      specs: {
        clusters: [
          {
            consoleURL: 'https://console-openshift-console.222',
            metadata: {
              name: 'possiblereptile',
            },
          },
        ],
      },
    },
    specs: {
      searchClusters: [
        {
          consoleURL: 'https://console-openshift-console.222',
          metadata: {
            name: 'possiblereptile',
          },
        },
      ],
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      raw: {
        kind: 'Route',
        spec: {
          tls: {},
        },
      },
    },
  }

  const obj: NodeLike = {
    _uid: 'objID',
    cluster: 'possiblereptile',
  }
  const result = [
    {
      indent: true,
      type: 'link',
      value: {
        data: {
          action: 'open_route_url',
          routeObject: {
            cluster: 'possiblereptile',
            _uid: 'objID',
          },
        },
        id: 'objID',
        labelValue: 'Launch Route URL',
      },
    },
  ]

  it('addNodeOCPRouteLocationForCluster with tls and no host', () => {
    expect(addNodeOCPRouteLocationForCluster(node, obj, [], t)).toEqual(result)
  })
})

describe('addNodeOCPRouteLocationForCluster', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',
    clusters: {
      specs: {
        clusters: [
          {
            consoleURL: 'https://console-openshift-console.222',
            metadata: {
              name: 'possiblereptile',
            },
          },
        ],
      },
    },
    specs: {
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      raw: {
        kind: 'Route',
        spec: {
          metadata: {
            namespace: 'default',
          },
          rules: [{}, {}],
        },
      },
    },
  }

  const obj: NodeLike = {
    id: 'objID',
    cluster: 'possiblereptile',
  }
  it('tests Routes generated from Ingress with 2 route rules', () => {
    expect(addNodeOCPRouteLocationForCluster(node, obj, [], t)).toEqual([])
  })
})

describe('addNodeOCPRouteLocationForCluster', () => {
  const node: NodeLike = {
    type: 'route',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-route--route--mortgage-app-deploy',
    clusters: {
      specs: {
        clusters: [
          {
            consoleURL: 'https://console-openshift-console.222',
            metadata: {
              name: 'possiblereptile',
            },
          },
        ],
      },
    },
    specs: {
      searchClusters: [
        {
          consoleURL: 'https://console-openshift-console.222',
          metadata: {
            name: 'possiblereptile',
          },
        },
      ],
      routeModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            kind: 'route',
            cluster: 'possiblereptile',
          },
        ],
      },
      raw: {
        kind: 'Route',
        spec: {
          metadata: {
            namespace: 'default',
          },
          rules: [
            {
              route: 'aaa',
            },
          ],
        },
      },
    },
  }

  const obj: NodeLike = {
    cluster: 'possiblereptile',
    _uid: 'objID',
  }
  const result = [
    {
      indent: true,
      type: 'link',
      value: {
        data: {
          action: 'open_route_url',
          routeObject: {
            cluster: 'possiblereptile',
            _uid: 'objID',
          },
        },
        id: 'objID',
        labelValue: 'Launch Route URL',
      },
    },
  ]

  it('tests Routes generated from Ingress with one route rules', () => {
    expect(addNodeOCPRouteLocationForCluster(node, obj, [], t)).toEqual(result)
  })
})

describe('addIngressNodeInfo 1', () => {
  const node: NodeLike = {
    type: 'ingress',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-service--service--mortgage-app-deploy',
    specs: {
      raw: {
        kind: 'Ingress',
        spec: {
          metadata: {
            namespace: 'default',
          },
          rules: [
            {
              host: 'aaa',
              http: {
                paths: [
                  {
                    backend: {
                      serviceName: 'n1',
                      servicePort: 'p1',
                    },
                  },
                  {
                    backend: {
                      serviceName: 'n2',
                      servicePort: 'p2',
                    },
                  },
                ],
              },
            },
            {
              host: 'bbb',
              http: {
                paths: [
                  {
                    backend: {
                      serviceName: 'bn1',
                      servicePort: 'bp1',
                    },
                  },
                  {
                    backend: {
                      serviceName: 'bn2',
                      servicePort: 'bp2',
                    },
                  },
                ],
              },
            },
          ],
          host: '1.1.1',
        },
      },
    },
  }
  const result = [
    { labelValue: 'Location', type: 'label' },
    { labelValue: 'Host', value: 'aaa' },
    { labelValue: 'Service Name', value: 'n1' },
    { labelValue: 'Service Port', value: 'p1' },
    { labelValue: 'Service Name', value: 'n2' },
    { labelValue: 'Service Port', value: 'p2' },
    { type: 'spacer' },
    { labelValue: 'Host', value: 'bbb' },
    { labelValue: 'Service Name', value: 'bn1' },
    { labelValue: 'Service Port', value: 'bp1' },
    { labelValue: 'Service Name', value: 'bn2' },
    { labelValue: 'Service Port', value: 'bp2' },
    { type: 'spacer' },
  ]
  it('addIngressNodeInfo 1', () => {
    expect(addIngressNodeInfo(node, [], t)).toEqual(result)
  })
})

describe('addIngressNodeInfo other node type', () => {
  const node: NodeLike = {
    type: 'ingress22',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-service--service--mortgage-app-deploy',
    specs: {
      raw: {
        metadata: {
          namespace: 'default',
        },
        kind: 'Ingress22',
      },
    },
  }
  it('addIngressNodeInfo 1', () => {
    expect(addIngressNodeInfo(node, [], t)).toEqual([])
  })
})

describe('addNodeServiceLocation 1', () => {
  const node: NodeLike = {
    type: 'service',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-service--service--mortgage-app-deploy',
    specs: {
      serviceModel: {
        'mortgage-app-deploy-possiblereptile-default': [
          {
            namespace: 'default',
            clusterIP: '1.1',
            port: '80:65/TCP',
          },
        ],
      },
      raw: {
        metadata: {
          namespace: 'default',
          name: 'mortgage-app-deploy',
        },
        kind: 'Service',
        spec: {
          tls: {},
          host: '1.1.1',
        },
      },
    },
  }
  const result = [{ labelValue: 'Location', value: '1.1:80' }]
  it('addNodeServiceLocation 1', () => {
    expect(addNodeServiceLocation(node, 'possiblereptile', 'default', [], t)).toEqual(result)
  })
})

describe('addNodeInfoPerCluster 1', () => {
  const node: NodeLike = {
    type: 'service',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-service--service--mortgage-app-deploy',
    specs: {
      serviceModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            clusterIP: '1.1',
            port: '80:65/TCP',
          },
        ],
      },
      raw: {
        metadata: {
          namespace: 'default',
          name: 'mortgage-app-deploy',
        },
        kind: 'Service',
        spec: {
          tls: {},
          host: '1.1.1',
        },
      },
    },
  }
  const testFn = jest.fn(() => {
    return [
      {
        type: 'label',
        labelValue: 'clusterName',
        value: 'location',
      },
    ]
  })
  it('addNodeInfoPerCluster 1', () => {
    expect(addNodeInfoPerCluster(node, 'possiblereptile', 'default', [], testFn, t)).toEqual([])
  })
})

describe('addNodeServiceLocationForCluster 1', () => {
  const node: NodeLike = {
    type: 'service',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-service--service--mortgage-app-deploy',
    specs: {
      serviceModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            clusterIP: '1.1',
            port: '80:65/TCP',
          },
        ],
      },
      raw: {
        metadata: {
          namespace: 'default',
          name: 'mortgage-app-deploy',
        },
        kind: 'Service',
        spec: {
          tls: {},
          host: '1.1.1',
        },
      },
    },
  }
  const obj: NodeLike = {
    cluster: 'possiblereptile',
    clusterIP: '172.30.129.147',
    created: '2020-05-26T19:18:18Z',
    kind: 'service',
    label: 'app=guestbook; tier=frontend',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    port: '80:31021/TCP',
    selfLink: '/api/v1/namespaces/app-guestbook-git-ns/services/frontend',
    type: 'NodePort',
  }
  const result = [{ labelValue: 'Location', value: '172.30.129.147:80' }]
  it('addNodeServiceLocationForCluster 1', () => {
    expect(addNodeServiceLocationForCluster(node, obj, [], t)).toEqual(result)
  })
})

describe('addNodeServiceLocationForCluster 1', () => {
  const node: NodeLike = {
    type: 'service',
    name: 'mortgage-app-deploy',
    namespace: 'default',
    id: 'member--member--deployable--member--clusters--possiblereptile--default--mortgage-app-workload-mortgage-mortgage-app-deploy-service--service--mortgage-app-deploy',
    specs: {
      serviceModel: {
        'mortgage-app-deploy-possiblereptile': [
          {
            namespace: 'default',
            clusterIP: '1.1',
            port: '80:65/TCP',
          },
        ],
      },
      raw: {
        metadata: {
          namespace: 'default',
          name: 'mortgage-app-deploy',
        },
        kind: 'Service',
        spec: {
          tls: {},
          host: '1.1.1',
        },
      },
    },
  }
  const result: DetailsList = []
  it('addNodeServiceLocationForCluster no obj', () => {
    expect(addNodeServiceLocationForCluster(node, undefined, [], t)).toEqual(result)
  })
})

describe('processResourceActionLink search view2', () => {
  const openSearchView: ResourceAction = {
    action: 'show_search',
    kind: 'Service',
    name: 'frontend',
    namespace: 'open-cluster-management',
  }
  const result =
    '/multicloud/search?filters={"textsearch":"kind:Service namespace:open-cluster-management name:frontend"}'

  it('processResourceActionLink opens search view2', () => {
    expect(processResourceActionLink(openSearchView, () => {}, t, 'local-cluster')).toEqual(result)
  })
})

describe('processResourceActionLink openRemoteresourceYaml', () => {
  const openRemoteresourceYaml: ResourceAction = {
    action: 'show_resource_yaml',
    cluster: 'possiblereptile',
    editLink:
      '/multicloud/search/resources/yaml?cluster=possiblereptile&apiversion=abc&kind=Application&name=ui-git&namespace=ns-123',
  }
  const result =
    '/multicloud/search/resources/yaml?cluster=possiblereptile&apiversion=abc&kind=Application&name=ui-git&namespace=ns-123'
  it('processResourceActionLink openRemoteresourceYaml', () => {
    expect(processResourceActionLink(openRemoteresourceYaml, () => {}, t, 'local-cluster')).toEqual(result)
  })
})

describe('processResourceActionLink search view3', () => {
  const genericLink: ResourceAction = {
    action: 'open_link',
    targetLink: 'http://www.example.com',
  }
  const result = 'http://www.example.com'
  it('processResourceActionLink opens search view3', () => {
    expect(processResourceActionLink(genericLink, () => {}, t, 'local-cluster')).toEqual(result)
  })
})

describe('processResourceActionLink dummy link', () => {
  const genericLink: ResourceAction = {
    action: 'open_link',
    targetLink1: 'http://www.example.com',
  } as any
  const result = ''
  it('processResourceActionLink dummy link', () => {
    expect(processResourceActionLink(genericLink, () => {}, t, 'local-cluster')).toEqual(result)
  })
})

describe('processResourceActionLink open argo editor', () => {
  beforeEach(() => {
    nockIgnoreApiPaths()
  })
  const genericLink: ResourceAction = {
    action: 'open_argo_editor',
    name: 'argo_test',
    namespace: 'argo_test',
    cluster: 'local-cluster',
  }
  const result = ''
  it('processResourceActionLink open argo editor', async () => {
    const listRoutes = {
      apiVersion: 'route.openshift.io/v1',
      kind: 'routes',
      metadata: {
        namespace: 'argo_test',
      },
    }
    const routesNock = nockList(listRoutes, []) // get all 'routes' in 'argo_test' namespace
    expect(processResourceActionLink(genericLink, () => {}, t, 'local-cluster')).toEqual(result)
    await waitForNock(routesNock)
  })
})

describe('processResourceActionLink open route url', () => {
  beforeEach(() => {
    nockIgnoreApiPaths()
    mockUuidV4.mockReset()
    mockUuidV4.mockReturnValue(MOCKED_UUID)
  })
  const genericLink: ResourceAction = {
    action: 'open_route_url',
    name: 'route_test',
    namespace: 'route_test',
    cluster: 'local-cluster',
  }
  const result = ''
  it('processResourceActionLink open route url', () => {
    nockOff(`/apis/view.open-cluster-management.io/v1beta1/managedclusterviews/${MOCKED_UUID}`, 'listViewname1')
    expect(processResourceActionLink(genericLink, () => {}, t, 'local-cluster')).toEqual(result)
  })
})

describe('checkNotOrObjects', () => {
  const definedObj1 = {}
  const definedObj2 = {}
  const undefinedObj = undefined

  it('should return false', () => {
    expect(checkNotOrObjects(definedObj1, definedObj2)).toEqual(false)
  })

  it('should return true', () => {
    expect(checkNotOrObjects(definedObj1, undefinedObj)).toEqual(true)
  })
})

describe('parseApplicationNodeName', () => {
  it('can parse app node name from id', () => {
    expect(parseApplicationNodeName('application--app-test')).toEqual('app-test')
  })

  it('returns id without parsing', () => {
    expect(parseApplicationNodeName('app-test')).toEqual('app-test')
  })
})

describe('createEditLink deployment', () => {
  const node: NodeLike = {
    kind: 'Deployment',
    apigroup: 'apps',
    apiversion: 'v1',
    cluster: 'local-cluster',
    name: 'mydeploy',
    namespace: 'default',
  }
  it('returns deployment link', () => {
    expect(createEditLink(node, 'local-cluster')).toEqual(
      '/multicloud/search/resources/yaml?apiversion=apps%2Fv1&cluster=local-cluster&kind=Deployment&name=mydeploy&namespace=default'
    )
  })
})

describe('createEditLink kind undefined', () => {
  const node: NodeLike = {
    apigroup: 'apps',
    apiversion: 'v1',
    cluster: 'local-cluster',
    name: 'mydeploy',
    namespace: 'default',
  }
  it('returns non-working link', () => {
    expect(createEditLink(node, 'local-cluster')).toEqual(
      '/multicloud/search/resources/yaml?apiversion=apps%2Fv1&cluster=local-cluster&name=mydeploy&namespace=default'
    )
  })
})
