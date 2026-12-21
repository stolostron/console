// Copyright Contributors to the Open Cluster Management project

import { DetailItem, ResourceItemWithStatus, TopologyNodeWithStatus } from '../types'

export const genericNodeYellowNotDefined: TopologyNodeWithStatus = {
  id: 'member--member--service--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--service--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: '',
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'service',
  specs: {
    clustersNames: ['feng'],
    raw: {
      apiVersion: 'apps/v1',
      kind: 'Service',
      metadata: {
        labels: { app: 'mortgage-app-mortgage' },
        name: 'mortgage-app-deploy',
      },
      spec: {
        selector: {
          matchLabels: { app: 'mortgage-app-mortgage' },
        },
        template: {
          metadata: {
            labels: { app: 'mortgage-app-mortgage' },
          },
        },
      },
    },
  },
}

export const persVolumePending: ResourceItemWithStatus = {
  accessMode: ['ReadWriteOnce'],
  apiversion: 'v1',
  cluster: 'feng',
  kind: 'persistentvolumeclaim',
  name: 'minio',
  namespace: 'default',
  request: '8Gi',
  status: 'Pending',
  storageClassName: 'gp2',
}
export const persVolumeBound: ResourceItemWithStatus = {
  accessMode: ['ReadWriteOnce'],
  apiversion: 'v1',
  cluster: 'feng',
  kind: 'persistentvolumeclaim',
  name: 'minio',
  namespace: 'default',
  request: '8Gi',
  status: 'Bound',
  storageClassName: 'gp2',
}

export const persVolumePendingStateYellow: TopologyNodeWithStatus = {
  id: 'member--member--service--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--persistentvolumeclaim--mortgage-app-deploy',
  uid: 'member--member--service--member--clusters--feng--default--mortgage-app-deployable--persistentvolumeclaim--mortgage-app-deploy',
  name: 'minio',
  namespace: 'default',
  cluster: '',
  clusterName: null,
  clusters: {
    specs: {
      targetNamespaces: {
        feng: ['default'],
      },
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'persistentvolumeclaim',
  specs: {
    clustersNames: ['feng'],
    persistentvolumeclaimModel: {
      'minio-persistentvolumeclaim-feng': [persVolumePending],
    },
    raw: {},
  },
}

export const persVolumePendingStatePendingRes: DetailItem[] = [
  {
    type: 'spacer',
  },
  {
    labelValue: 'Cluster deploy status',
    type: 'label',
  },
  {
    type: 'spacer',
  },
  {
    labelValue: 'Cluster name',
    value: 'feng',
  },
  {
    labelValue: 'default',
    status: 'warning',
    value: 'Pending',
  },
  {
    indent: true,
    type: 'link',
    value: {
      data: {
        action: 'show_resource_yaml',
        cluster: 'feng',
        editLink:
          '/multicloud/search/resources/yaml?apiversion=v1&cluster=feng&kind=PersistentVolumeClaim&name=minio&namespace=default',
      },
      label: 'View resource YAML',
    },
  },
  {
    type: 'spacer',
  },
]

export const persVolumePendingStateGreenRes: DetailItem[] = [
  {
    type: 'spacer',
  },
  {
    labelValue: 'Cluster deploy status',
    type: 'label',
  },
  {
    type: 'spacer',
  },
  {
    labelValue: 'Cluster name',
    value: 'feng',
  },
  {
    labelValue: 'default',
    status: 'checkmark',
    value: 'Bound',
  },
  {
    indent: true,
    type: 'link',
    value: {
      data: {
        action: 'show_resource_yaml',
        cluster: 'feng',
        editLink:
          '/multicloud/search/resources/yaml?apiversion=v1&cluster=feng&kind=PersistentVolumeClaim&name=minio&namespace=default',
      },
      label: 'View resource YAML',
    },
  },
  {
    type: 'spacer',
  },
]
export const persVolumePendingStateGreen: TopologyNodeWithStatus = {
  id: 'member--member--service--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--persistentvolumeclaim--mortgage-app-deploy',
  uid: 'member--member--service--member--clusters--feng--default--mortgage-app-deployable--persistentvolumeclaim--mortgage-app',
  name: 'mortgage-app',
  namespace: 'default',
  cluster: '',
  clusterName: null,
  clusters: {
    specs: {
      targetNamespaces: {
        feng: ['default'],
      },
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'persistentvolumeclaim',
  specs: {
    clustersNames: ['feng'],
    persistentvolumeclaimModel: {
      'mortgage-app-persistentvolumeclaim-feng': [persVolumeBound],
    },
    raw: {},
  },
}

export const appSetDeployable: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--cluster1--default--appSet1--applicationset--appSet1',
  uid: 'member--member--deployable--member--clusters--cluster1--default--appSet1--applicationset--appSet1',
  name: 'appSet1',
  namespace: 'default',
  specs: {
    applicationsetModel: [],
  },
  type: 'applicationset',
}

export const placementDeployable: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--cluster1--default--appSet1--placement--placement1',
  uid: 'member--member--deployable--member--clusters--cluster1--default--appSet1--placement--placement1',
  name: 'placement1',
  namespace: 'default',
  specs: {
    placementModel: [],
  },
  type: 'placementDecision',
}

export const clusterNode: TopologyNodeWithStatus = {
  id: 'cluster-id',
  uid: 'cluster-id',
  name: 'local-cluster',
  namespace: 'local-cluster',
  type: 'cluster',
  specs: {
    clustersNames: ['local-cluster'],
    clusters: [{ name: 'local-cluster', status: 'ready' }],
  },
}

export const appSetDesignFalse: TopologyNodeWithStatus = {
  id: 'member--applicationset--default--appSet1',
  name: 'appSet2',
  namespace: 'default',
  specs: {
    design: false,
    applicationsetModel: [],
  },
  type: 'applicationset',
}

export const genericNodeInputRed: TopologyNodeWithStatus = {
  id: 'member--pod--default--mortgagedc',
  name: 'mortgagedc',
  namespace: 'default',
  clusters: {
    specs: {
      clusters: [],
    },
  },
  specs: {
    raw: {
      spec: { template: { spec: { containers: [{ name: 'c1' }] } } },
    },
    row: 12,
  },
  type: 'pod',
}

export const genericNodeInputRed2: TopologyNodeWithStatus = {
  id: 'member--pod--default--mortgagedc',
  name: 'mortgagedc',
  namespace: 'default',
  clusters: {
    specs: {
      clusters: [],
    },
  },
  specs: {
    raw: {
      spec: { template: { spec: { containers: [{ name: 'c1' }] } } },
    },
    pulse: 'red',
    row: 12,
  },
  type: 'pod',
}

export const deploymentNodeYellow: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    raw: {
      spec: {
        replicas: 3,
      },
    },
    deploymentModel: {
      'mortgage-app-deploy-feng': {
        ready: 2,
        desired: 3,
      },
      'mortgage-app-deploy-cluster1': {
        desired: 1,
      },
    },
  },
}

export const deploymentNodeRed: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    pulse: 'red',
  },
}

export const deploymentNodeYellow4: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    pulse: 'green',
    raw: {
      metadata: {
        namespace: 'default',
      },
    },
  },
}

export const deploymentNodeYellow2: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    raw: {
      spec: {
        metadata: {
          namespace: 'default',
        },
        replicas: 3,
      },
    },
  },
}

export const deploymentNodeNoPODS: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    raw: {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: {
        labels: { app: 'mortgage-app-mortgage' },
        namespace: 'default',
        name: 'mortgage-app-deploy',
      },
      spec: {
        replicas: 1,
        selector: {
          matchLabels: { app: 'mortgage-app-mortgage' },
        },
        template: {
          metadata: {
            labels: { app: 'mortgage-app-mortgage' },
          },
          spec: {
            containers: [
              {
                image: 'fxiang/mortgage:0.4.0',
                imagePullPolicy: 'Always',
                name: 'mortgage-app-mortgage',
                ports: [
                  {
                    containerPort: 9080,
                  },
                ],
                resources: {
                  limits: { cpu: '200m', memory: '256Mi' },
                  request: { cpu: '200m', memory: '256Mi' },
                },
              },
            ],
          },
        },
      },
    },
    deployStatuses: [
      {
        phase: 'Subscribed',
        resourceStatus: {
          availableReplicas: 1,
        },
      },
    ],
  },
  topology: null,
  labels: null,
  __typename: 'Resource',
  layout: {
    hasPods: true,
    uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
    type: 'deployment',
    label: 'mortgage-app-↵deploy',
    compactLabel: 'mortgage-app-↵deploy',
    nodeStatus: '',
    isDisabled: false,
    title: '',
    description: '',
    tooltips: [
      {
        name: 'Deployment',
        value: 'mortgage-app-deploy',
        href: "/multicloud/search?filters={'textsearch':'kind:Deployment name:mortgage-app-deploy'}",
      },
    ],
    x: 151.5,
    y: 481.5,
    section: { name: 'preset', hashCode: 872479835, x: 0, y: 0 },
    textBBox: {
      x: -39.359375,
      y: 5,
      width: 78.71875,
      height: 27.338897705078125,
    },
    lastPosition: { x: 151.5, y: 481.5 },
    selected: true,
    nodeIcons: {
      status: {
        icon: 'success',
        classType: 'success',
        width: 16,
        height: 16,
        dx: 16,
        dy: -16,
      },
    },
    pods: [
      {
        cluster: 'cluster1',
        name: 'pod1',
        namespace: 'default',
        type: 'pod',
        layout: {
          type: 'layout1',
        },
        specs: {
          podModel: {
            'mortgage-app-deploy-55c65b9c8f-6v9bn': [
              {
                namespace: 'default',
                cluster: 'cluster1',
                hostIP: '1.1.1.1',
                status: 'Running',
                startedAt: '2020-04-20T22:03:52Z',
                restarts: 0,
                podIP: '1.1.1.1',
                //startedAt: 'Monday',
              },
            ],
          },
        },
      },
    ],
  },
}

export const deploymentNodeNoPODSNoRes: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng4', 'cluster1', 'cluster2'],
    raw: {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: {
        labels: { app: 'mortgage-app-mortgage' },
        namespace: 'default',
        name: 'mortgage-app-deploy',
      },
      spec: {
        replicas: 1,
        selector: {
          matchLabels: { app: 'mortgage-app-mortgage' },
        },
        template: {
          metadata: {
            labels: { app: 'mortgage-app-mortgage' },
          },
          spec: {
            containers: [
              {
                image: 'fxiang/mortgage:0.4.0',
                imagePullPolicy: 'Always',
                name: 'mortgage-app-mortgage',
                ports: [
                  {
                    containerPort: 9080,
                  },
                ],
                resources: {
                  limits: { cpu: '200m', memory: '256Mi' },
                  request: { cpu: '200m', memory: '256Mi' },
                },
              },
            ],
          },
        },
      },
    },
    deployStatuses: [
      {
        phase: 'Subscribed',
        resourceStatus: {
          availableReplicas: 1,
        },
      },
    ],
  },
  namespace: '',
  topology: null,
  labels: null,
  __typename: 'Resource',
  layout: {
    hasPods: true,
    uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
    type: 'deployment',
    label: 'mortgage-app-↵deploy',
    compactLabel: 'mortgage-app-↵deploy',
    nodeStatus: '',
    isDisabled: false,
    title: '',
    description: '',
    tooltips: [
      {
        name: 'Deployment',
        value: 'mortgage-app-deploy',
        href: "/multicloud/search?filters={'textsearch':'kind:Deployment name:mortgage-app-deploy'}",
      },
    ],
    x: 151.5,
    y: 481.5,
    section: { name: 'preset', hashCode: 872479835, x: 0, y: 0 },
    textBBox: {
      x: -39.359375,
      y: 5,
      width: 78.71875,
      height: 27.338897705078125,
    },
    lastPosition: { x: 151.5, y: 481.5 },
    selected: true,
    nodeIcons: {
      status: {
        icon: 'success',
        classType: 'success',
        width: 16,
        height: 16,
        dx: 16,
        dy: -16,
      },
    },
    pods: [
      {
        cluster: 'cluster1',
        name: 'pod1',
        namespace: 'default',
        type: 'pod',
        layout: {
          type: 'layout1',
        },
        specs: {
          podModel: {
            'mortgage-app-deploy-55c65b9c8f-6v9bn': {
              cluster: 'cluster1',
              hostIP: '1.1.1.1',
              status: 'Running',
              startedAt: '2020-04-20T22:03:52Z',
              restarts: 0,
              podIP: '1.1.1.1',
              //startedAt: 'Monday',
            },
          },
        },
      },
    ],
  },
}

export const deploymentNodeRed3: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    deploymentModel: {
      'mortgage-app-deploy-feng': [
        {
          cluster: 'feng',
          namespace: 'default',
          ready: 3,
          desired: 3,
        },
      ],
      'mortgage-app-deploy-cluster1': [],
    },
    podModel: {
      'mortgagedc-deploy-1-q9b5r-feng': [
        {
          cluster: 'feng',
          container: 'mortgagedc-mortgage',
          created: '2020-04-20T22:03:52Z',
          hostIP: '1.1.1.1',
          image: 'fxiang/mortgage:0.4.0',
          kind: 'pod',
          label:
            'app=mortgagedc-mortgage; deployment=mortgagedc-deploy-1; deploymentConfig=mortgagedc-mortgage; deploymentconfig=mortgagedc-deploy',
          name: 'mortgagedc-deploy-1-q9b5r',
          namespace: 'default',
          podIP: '10.128.2.80',
          restarts: 0,
          selfLink: '/api/v1/namespaces/default/pods/mortgagedc-deploy-1-q9b5r',
          startedAt: '2020-04-20T22:03:52Z',
          status: 'CrashLoopBackOff',
        },
      ],
      'mortgagedc-deploy-1-q9b5rr-feng': [
        {
          cluster: 'feng',
          container: 'mortgagedc-mortgage',
          created: '2020-04-20T22:03:52Z',
          hostIP: '1.1.1.1',
          image: 'fxiang/mortgage:0.4.0',
          kind: 'pod',
          label:
            'app=mortgagedc-mortgage; deployment=mortgagedc-deploy-1; deploymentConfig=mortgagedc-mortgage; deploymentconfig=mortgagedc-deploy',
          name: 'mortgagedc-deploy-1-q9b5rr',
          namespace: 'default',
          podIP: '10.128.2.80',
          restarts: 0,
          selfLink: '/api/v1/namespaces/default/pods/mortgagedc-deploy-1-q9b5r',
          startedAt: '2020-04-20',
          status: 'Running',
        },
      ],
    },
    raw: {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: {
        labels: { app: 'mortgage-app-mortgage' },
        name: 'mortgage-app-deploy',
        namespace: 'default',
      },
      spec: {
        replicas: 1,
        selector: {
          matchLabels: { app: 'mortgage-app-mortgage' },
        },
        template: {
          metadata: {
            labels: { app: 'mortgage-app-mortgage' },
          },
          spec: {
            containers: [
              {
                image: 'fxiang/mortgage:0.4.0',
                imagePullPolicy: 'Always',
                name: 'mortgage-app-mortgage',
                ports: [
                  {
                    containerPort: 9080,
                  },
                ],
                resources: {
                  limits: { cpu: '200m', memory: '256Mi' },
                  request: { cpu: '200m', memory: '256Mi' },
                },
              },
            ],
          },
        },
      },
    },
    deployStatuses: [
      {
        phase: 'Subscribed',
        resourceStatus: {
          availableReplicas: 1,
        },
      },
    ],
  },
  namespace: 'test-app',
  topology: null,
  labels: null,
  __typename: 'Resource',
  layout: {
    hasPods: true,
    uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
    type: 'deployment',
    label: 'mortgage-app-↵deploy',
    compactLabel: 'mortgage-app-↵deploy',
    nodeStatus: '',
    isDisabled: false,
    title: '',
    description: '',
    tooltips: [
      {
        name: 'Deployment',
        value: 'mortgage-app-deploy',
        href: "/multicloud/search?filters={'textsearch':'kind:Deployment name:mortgage-app-deploy'}",
      },
    ],
    x: 151.5,
    y: 481.5,
    section: { name: 'preset', hashCode: 872479835, x: 0, y: 0 },
    textBBox: {
      x: -39.359375,
      y: 5,
      width: 78.71875,
      height: 27.338897705078125,
    },
    lastPosition: { x: 151.5, y: 481.5 },
    selected: true,
    nodeIcons: {
      status: {
        icon: 'success',
        classType: 'success',
        width: 16,
        height: 16,
        dx: 16,
        dy: -16,
      },
    },
    pods: [
      {
        cluster: 'cluster1',
        name: 'pod1',
        namespace: 'default',
        type: 'pod',
        layout: {
          type: 'layout1',
        },
        specs: {
          podModel: {
            'mortgage-app-deploy-55c65b9c8f-6v9bn': {
              cluster: 'cluster1',
              hostIP: '1.1.1.1',
              status: 'Running',
              startedAt: '2020-04-20T22:03:52Z',
              restarts: 0,
              podIP: '1.1.1.1',
              //startedAt: 'Monday',
            },
          },
        },
      },
    ],
  },
}

export const deploymentNodeNoPodModel: TopologyNodeWithStatus = {
  id: 'member--member--deployable--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--deployable--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'deployment',
  specs: {
    clustersNames: ['feng'],
    raw: {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: {
        labels: { app: 'mortgage-app-mortgage' },
        name: 'mortgage-app-deploy',
        namespace: 'default',
      },
      spec: {
        replicas: 1,
        selector: {
          matchLabels: { app: 'mortgage-app-mortgage' },
        },
        template: {
          metadata: {
            labels: { app: 'mortgage-app-mortgage' },
          },
          spec: {
            containers: [
              {
                image: 'fxiang/mortgage:0.4.0',
                imagePullPolicy: 'Always',
                name: 'mortgage-app-mortgage',
                ports: [
                  {
                    containerPort: 9080,
                  },
                ],
                resources: {
                  limits: { cpu: '200m', memory: '256Mi' },
                  request: { cpu: '200m', memory: '256Mi' },
                },
              },
            ],
          },
        },
      },
    },
    deployStatuses: [
      {
        phase: 'Subscribed',
        resourceStatus: {
          availableReplicas: 1,
        },
      },
    ],
  },
  namespace: '',
  topology: null,
  labels: null,
  __typename: 'Resource',
}

export const genericNodeYellow: TopologyNodeWithStatus = {
  id: 'member--member--service--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--service--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'service',
  specs: {
    clustersNames: ['feng'],
    raw: {
      apiVersion: 'apps/v1',
      kind: 'Service',
      metadata: {
        labels: { app: 'mortgage-app-mortgage' },
        name: 'mortgage-app-deploy',
      },
      spec: {
        selector: {
          matchLabels: { app: 'mortgage-app-mortgage' },
        },
        template: {
          metadata: {
            labels: { app: 'mortgage-app-mortgage' },
          },
        },
      },
    },
  },
}

export const packageNodeOrange: TopologyNodeWithStatus = {
  id: 'member--member--package--member--clusters--feng, cluster1, cluster2--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  uid: 'member--member--package--member--clusters--feng--default--mortgage-app-deployable--deployment--mortgage-app-deploy',
  name: 'mortgage-app-deploy',
  namespace: 'default',
  cluster: undefined,
  clusterName: null,
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'feng',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster1',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'cluster2',
          },
          status: 'ok',
        },
      ],
    },
  },
  type: 'package',
  specs: {
    clustersNames: ['feng'],
  },
}

export const podCrash: ResourceItemWithStatus = {
  id: 'member--deployable--member--clusters--possiblereptile, braveman, sharingpenguin, relievedox--deployment--frontend',
  uid: 'member--deployable--member--clusters--possiblereptile, braveman, sharingpenguin, relievedox--deployment--frontend',
  clusters: {
    specs: {
      clusters: [
        {
          metadata: {
            name: 'braveman',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'possiblereptile',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'sharingpenguin',
          },
          status: 'ok',
        },
        {
          metadata: {
            name: 'relievedox',
          },
          status: 'ok',
        },
      ],
    },
  },
  specs: {
    clustersNames: ['braveman', 'possiblereptile', 'sharingpenguin', 'relievedox'],
    podModel: {
      'frontend-6cb7f8bd65-g25j6-possiblereptile': {
        apiversion: 'v1',
        cluster: 'braveman',
        kind: 'pod',
        label: 'app=guestbook; pod-template-hash=6cb7f8bd65; tier=frontend',
        name: 'frontend-6cb7f8bd65-8d9x2',
        namespace: 'open-cluster-management',
        status: 'CrashLoopBackOff',
      },
    },
    raw: {
      spec: {
        replicas: 1,
      },
    },
  },
}
/** *****************************************************************************
 * Licensed Materials - Property of IBM
 * (c) Copyright IBM Corporation 2019. All Rights Reserved.
 *
 * Note to U.S. Government Users Restricted Rights:
 * Use, duplication or disclosure restricted by GSA ADP Schedule
 * Contract with IBM Corp.
 ****************************************************************************** */
// Copyright (c) 2020 Red Hat, Inc.
// Copyright Contributors to the Open Cluster Management project
export const ansibleSuccess: TopologyNodeWithStatus = {
  type: 'ansiblejob',
  name: 'bigjoblaunch',
  namespace: 'default',
  id: 'member--deployable--member--clusters--local-cluster--ansiblejob--bigjoblaunch',
  specs: {
    clustersNames: ['local-cluster'],
    searchClusters: ['local-cluster'],
    raw: {
      metadata: {
        name: 'bigjoblaunch',
        namespace: 'default',
      },
      spec: {
        ansibleJobResult: {
          url: 'http://ansible_url/job',
          status: 'successful',
        },
        conditions: [
          {
            ansibleResult: {},
            message: 'Success',
            reason: 'Successful',
          },
        ],
      },
    },
    ansiblejobModel: {
      'bigjoblaunch-local-cluster': [
        {
          label: 'tower_job_id=999999999',
          namespace: 'default',
          cluster: 'local-cluster',
        },
      ],
    },
  },
}
export const ansibleError: TopologyNodeWithStatus = {
  type: 'ansiblejob',
  name: 'bigjoblaunch',
  namespace: 'default',
  id: 'member--deployable--member--clusters--local-cluster--ansiblejob--bigjoblaunch',
  specs: {
    clustersNames: ['local-cluster'],
    searchClusters: ['local-cluster'],
    raw: {
      hookType: 'pre-hook',
      metadata: {
        name: 'bigjoblaunch',
        namespace: 'default',
      },
    },
    ansiblejobModel: {
      'bigjoblaunch-local-cluster': {
        label: 'tower_job_id=999999999',
      },
    },
  },
}
export const ansibleError2: TopologyNodeWithStatus = {
  type: 'ansiblejob',
  name: 'bigjoblaunch',
  namespace: 'default',
  id: 'member--deployable--member--clusters--local-cluster--ansiblejob--bigjoblaunch',
  specs: {
    clustersNames: ['local-cluster'],
    searchClusters: ['local-cluster'],
    raw: {
      hookType: 'pre-hook',
      metadata: {
        name: 'bigjoblaunch',
        namespace: 'default',
      },
      spec: {
        conditions: [
          {
            ansibleResult: {
              failures: 0,
            },
            message: 'Awaiting next reconciliation',
            reason: 'Failed',
          },
        ],
        k8sJob: {
          message: 'some message',
        },
      },
    },
    ansiblejobModel: {
      'bigjoblaunch-local-cluster': [
        {
          label: 'tower_job_id=999999999',
          cluster: 'local-cluster',
          namespace: 'default',
        },
      ],
    },
  },
}

export const ansibleErrorAllClusters: TopologyNodeWithStatus = {
  type: 'ansiblejob',
  name: 'bigjoblaunch',
  namespace: 'default',
  id: 'member--member--deployable--member--clusters--fxiang-eks,local-cluster,ui-remote--vb-ansible-2--prehook-test-1-c0b22a--ansiblejob--prehook-test-1-c0b22a',
  specs: {
    clustersNames: ['local-cluster', 'ui-remote', 'fxiang-eks'],
    searchClusters: ['local-cluster'],
    raw: {
      hookType: 'pre-hook',
      metadata: {
        name: 'bigjoblaunch',
        namespace: 'default',
      },
      spec: {
        conditions: [
          {
            ansibleResult: {
              failures: 0,
            },
            message: 'Awaiting next reconciliation',
            reason: 'Failed',
          },
        ],
        k8sJob: {
          message: 'some message',
        },
      },
    },
    ansiblejobModel: {
      'bigjoblaunch-local-cluster': [
        {
          label: 'tower_job_id=999999999',
          cluster: 'local-cluster',
          namespace: 'default',
        },
      ],
    },
  },
}
