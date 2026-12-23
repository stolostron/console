// Copyright (c) 2022 Red Hat, Inc.
// Copyright Contributors to the Open Cluster Management project
'use strict'
import {
  differentiateCuratorSecrets,
  reverseBridgeNetworkName,
  reverseEnableCCM,
  reverseKubeVirtMachineStorageClass,
  reverseMultitext,
  reverseNetworkingMode,
  reverseSecondaryNetworkName,
  secretName,
  setAvailableStorageClasses,
  toK8sDnsLabel,
  yamlDoubleQuoted,
} from './ControlDataHelpers'

const controlTemplate = {
  tooltip: 'Add the ingress to be created',
  id: 'ingressVIP',
  type: 'multitext',
  name: 'IngressVIPs',
  placeholder: 'Enter ingressVIP',
  addButtonText: 'Add additional ingressVIP',
  active: {
    multitextEntries: ['10.0.0.0', '10.0.0.9'],
  },
  controlData: [
    {
      id: 'ingressVIP',
      type: 'multitextMember',
      active: '10.0.0.0',
      validation: {
        required: true,
      },
    },
    {
      id: 'ingressVIP',
      type: 'multitextMember',
      active: '10.0.0.9',
      validation: {
        required: true,
      },
    },
  ],
}
const pathTemplate = {
  unknown: [
    {
      $raw: {
        platform: {
          vsphere: {
            ingressVIPs: ['10.0.0.2', '10.0.0.3', '10.0.0.1', '10.0.0.8', '10.0.0.0'],
          },
        },
        pullSecret: '',
      },
      $synced: {
        platform: {
          $r: 35,
          $l: 16,
          $v: {
            vsphere: {
              $r: 36,
              $l: 15,
              $v: {
                ingressVIPs: {
                  $r: 44,
                  $l: 6,
                  $v: [
                    { $v: '10.0.0.2', $r: 45, $l: 1 },
                    { $v: '10.0.0.3', $r: 46, $l: 1 },
                    { $v: '10.0.0.1', $r: 47, $l: 1 },
                    { $v: '10.0.0.8', $r: 48, $l: 1 },
                    { $v: '10.0.0.0', $r: 49, $l: 1 },
                  ],
                },
              },
            },
          },
        },
      },
    },
  ],
}
describe('ControlDataHelper', () => {
  it('Adjusts IngressVIPs active control correctly', () => {
    const control = JSON.parse(JSON.stringify(controlTemplate))
    const path = JSON.parse(JSON.stringify(pathTemplate))
    expect(control.active.multitextEntries.length).toEqual(2)
    expect(control.controlData.length).toEqual(2)
    expect(control.active.multitextEntries[0]).toEqual('10.0.0.0')
    expect(control.controlData[1].active).toEqual('10.0.0.9')

    reverseMultitext('platform.vsphere.ingressVIPs')(control, path)
    expect(control.active.multitextEntries.length).toEqual(5)
    expect(control.controlData.length).toEqual(5)
    expect(control.active.multitextEntries[0]).toEqual('10.0.0.2')
    expect(control.controlData[1].active).toEqual('10.0.0.3')
  })

  it('handles empty active control', () => {
    const control = {
      active: {
        multitextEntries: [''],
      },
      controlData: [
        {
          id: 'ingressVIP',
          type: 'multitextMember',
          active: 'test-1',
          validation: {
            required: true,
          },
        },
        {
          id: 'ingressVIP',
          type: 'multitextMember',
          active: 'test-2',
          validation: {
            required: true,
          },
        },
      ],
    }
    const path = {
      unknown: [
        {
          $raw: {
            platform: {
              vsphere: {
                ingressVIPs: [],
              },
            },
            pullSecret: '',
          },
          $synced: {
            platform: {
              $v: {
                vsphere: {
                  $v: {
                    ingressVIPs: {
                      $v: [],
                    },
                  },
                },
              },
            },
          },
        },
      ],
    }
    expect(control.active.multitextEntries.length).toEqual(1)
    expect(control.controlData.length).toEqual(2)

    reverseMultitext('platform.vsphere.ingressVIPs')(control, path)
    expect(control.active.multitextEntries.length).toEqual(1)
    expect(control.controlData.length).toEqual(1)
    expect(control.active.multitextEntries[0]).toEqual('')
    expect(control.controlData[0].active).toEqual('')
  })
})

describe('automation secret naming (ACM-39253)', () => {
  it('differentiates by cluster name only when the namespace differs from the name', () => {
    expect(secretName('install', 'mycluster', 'clusters')).toEqual('toweraccess-install-mycluster')
    expect(secretName('upgrade', 'mycluster', 'mycluster')).toEqual('toweraccess-upgrade')
    expect(secretName('scale', 'mycluster', undefined)).toEqual('toweraccess-scale')
    expect(secretName('destroy', 'mycluster', '')).toEqual('toweraccess-destroy')
  })

  it('rewrites each ClusterCurator towerAuthSecret to the differentiated Secret name', () => {
    const specYaml =
      'spec:\n  install:\n    towerAuthSecret: toweraccess-install\n  upgrade:\n    towerAuthSecret: toweraccess-upgrade\n'
    const result = differentiateCuratorSecrets(specYaml, 'mycluster', 'clusters')
    expect(result).toContain('towerAuthSecret: toweraccess-install-mycluster')
    expect(result).toContain('towerAuthSecret: toweraccess-upgrade-mycluster')
  })

  it('recomputes from the current cluster name without drift or double-append', () => {
    const staleYaml = 'spec:\n  install:\n    towerAuthSecret: toweraccess-install-oldname\n'
    const renamed = differentiateCuratorSecrets(staleYaml, 'newname', 'clusters')
    expect(renamed).toContain('towerAuthSecret: toweraccess-install-newname')
    expect(renamed).not.toContain('oldname')
    const cleared = differentiateCuratorSecrets(staleYaml, 'oldname', '')
    expect(cleared).toContain('toweraccess-install\n')
    expect(cleared).not.toContain('oldname')
  })

  it('returns an empty spec unchanged when no automation template is selected', () => {
    expect(differentiateCuratorSecrets('', 'mycluster', 'clusters')).toEqual('')
  })
})

describe('setAvailableStorageClasses ranking', () => {
  it('skips storage classes without a name and sorts alphabetically when no defaults exist', () => {
    const control = {
      available: [],
      availableMap: {},
      rankStorageClasses: true,
    }
    setAvailableStorageClasses(control, {
      loading: false,
      data: [{ metadata: {} }, { metadata: { name: 'zeta' } }, { metadata: { name: 'alpha' } }],
    })
    expect(control.available).toEqual(['alpha', 'zeta'])
    expect(control.active).toBe('alpha')
    expect(control.availableMap.alpha.recommended).toBe(false)
  })

  it('uses setActive for the recommended class and preserves an existing selection', () => {
    const setActive = jest.fn(function (value) {
      this.active = value
    })
    const control = {
      available: [],
      availableMap: {},
      rankStorageClasses: true,
      setActive,
    }
    setAvailableStorageClasses(control, {
      loading: false,
      data: [
        { metadata: { name: 'zeta' } },
        {
          metadata: {
            name: 'virt-default',
            annotations: { 'storageclass.kubevirt.io/is-default-virt-class': 'true' },
          },
        },
      ],
    })
    expect(setActive).toHaveBeenCalledWith('virt-default')
    expect(control.active).toBe('virt-default')

    setActive.mockClear()
    control.available = []
    control.availableMap = {}
    control.active = 'user-picked'
    setAvailableStorageClasses(control, {
      loading: false,
      data: [{ metadata: { name: 'virt-default' } }],
    })
    expect(setActive).not.toHaveBeenCalled()
    expect(control.active).toBe('user-picked')
  })
})

describe('reverseKubeVirtMachineStorageClass', () => {
  const storageSynced = (name) => ({
    $synced: {
      spec: {
        $v: {
          template: {
            $v: {
              spec: {
                $v: {
                  virtualMachineTemplate: {
                    $v: {
                      spec: {
                        $v: {
                          dataVolumeTemplates: {
                            $v: [
                              {
                                $v: {
                                  spec: {
                                    $v: {
                                      storage: {
                                        $v: {
                                          storageClassName: { $v: name },
                                        },
                                      },
                                    },
                                  },
                                },
                              },
                            ],
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  })

  it('reads the control-plane class from the controlplane KubevirtMachineTemplate', () => {
    const control = { active: undefined }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('cp-storage') },
        { $raw: { metadata: { name: 'demo-workers' } }, ...storageSynced('worker-storage') },
      ],
    })
    expect(control.active).toBe('cp-storage')
  })

  it('does not pick a worker template that only shares the -controlplane suffix', () => {
    const control = { active: undefined }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-extra-controlplane' } }, ...storageSynced('worker-storage') },
        { $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('cp-storage') },
      ],
    })
    expect(control.active).toBe('cp-storage')
  })

  it('keeps worker and control-plane storage classes distinct when both templates exist', () => {
    const templateObject = {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-compute' } }, ...storageSynced('worker-storage') },
        { $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('cp-storage') },
      ],
    }
    const workerControl = {
      active: undefined,
      groupControlData: [{ id: 'workerGroupName', active: 'compute' }],
    }
    const controlPlaneControl = { active: undefined }

    reverseKubeVirtMachineStorageClass(workerControl, templateObject)
    reverseKubeVirtMachineStorageClass(controlPlaneControl, templateObject)

    expect(workerControl.active).toBe('worker-storage')
    expect(controlPlaneControl.active).toBe('cp-storage')
  })

  it('uses OpenshiftAssistedControlPlane infrastructureRef when present', () => {
    const control = { active: undefined }
    reverseKubeVirtMachineStorageClass(control, {
      OpenshiftAssistedControlPlane: [
        {
          $raw: {
            spec: {
              machineTemplate: {
                infrastructureRef: { name: 'custom-cp-template' },
              },
            },
          },
        },
      ],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('wrong-storage') },
        { $raw: { metadata: { name: 'custom-cp-template' } }, ...storageSynced('cp-storage') },
      ],
    })
    expect(control.active).toBe('cp-storage')
  })

  it('reads the worker class from the matching worker KubevirtMachineTemplate', () => {
    const control = {
      active: undefined,
      groupControlData: [{ id: 'workerGroupName', active: 'workers' }],
    }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('cp-storage') },
        { $raw: { metadata: { name: 'demo-workers' } }, ...storageSynced('worker-storage') },
      ],
    })
    expect(control.active).toBe('worker-storage')
  })

  it('does not match a longer group name that shares the same suffix', () => {
    const control = {
      active: undefined,
      groupControlData: [{ id: 'workerGroupName', active: 'compute' }],
    }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-high-compute' } }, ...storageSynced('high-storage') },
        { $raw: { metadata: { name: 'demo-compute' } }, ...storageSynced('compute-storage') },
      ],
    })
    expect(control.active).toBe('compute-storage')
  })

  it('matches truncated worker template names from toK8sDnsLabel', () => {
    const clusterName = 'a'.repeat(40)
    const workerGroupName = 'b'.repeat(40)
    const expected = toK8sDnsLabel(clusterName, workerGroupName)
    const control = {
      active: undefined,
      groupControlData: [{ id: 'workerGroupName', active: workerGroupName }],
    }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: clusterName } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: `${clusterName}-controlplane` } }, ...storageSynced('cp-storage') },
        { $raw: { metadata: { name: expected } }, ...storageSynced('long-storage') },
      ],
    })
    expect(control.active).toBe('long-storage')
  })

  it('overwrites a stale form value when YAML has a different non-empty class', () => {
    const control = { active: 'form-storage' }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [
        { $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('yaml-storage') },
      ],
    })
    expect(control.active).toBe('yaml-storage')
  })

  it('leaves the form value alone when YAML storage class is empty', () => {
    const control = { active: 'form-storage' }
    reverseKubeVirtMachineStorageClass(control, {
      ManagedCluster: [{ $raw: { metadata: { name: 'demo' } } }],
      KubevirtMachineTemplate: [{ $raw: { metadata: { name: 'demo-controlplane' } }, ...storageSynced('') }],
    })
    expect(control.active).toBe('form-storage')
  })
})

describe('toK8sDnsLabel', () => {
  it('joins parts and keeps short names unchanged', () => {
    expect(toK8sDnsLabel('short', 'name')).toBe('short-name')
    expect(toK8sDnsLabel('short', 'name', { hash: {} })).toBe('short-name')
  })

  it('keeps truncated labels unique when group prefixes collide', () => {
    const clusterName = 'a'.repeat(50)
    const first = toK8sDnsLabel(clusterName, 'sharedprefix-one')
    const second = toK8sDnsLabel(clusterName, 'sharedprefix-two')
    expect(first.length).toBeLessThanOrEqual(63)
    expect(second.length).toBeLessThanOrEqual(63)
    expect(first).not.toBe(second)
    expect(first).toMatch(/-[0-9a-f]{8}$/)
    expect(second).toMatch(/-[0-9a-f]{8}$/)
  })
})

describe('yamlDoubleQuoted', () => {
  it('emits a single-line JSON string and trims trailing whitespace', () => {
    expect(yamlDoubleQuoted('ssh-rsa AAAAB3 key\n')).toBe('"ssh-rsa AAAAB3 key"')
    expect(yamlDoubleQuoted('line1\nline2', {})).toBe('"line1\\nline2"')
    expect(yamlDoubleQuoted(null)).toBe('""')
  })
})

describe('networking reverse helpers', () => {
  it('leaves bridge and secondary names alone when the control-plane networks are missing', () => {
    const bridge = { active: 'keep-bridge' }
    const secondary = { active: 'keep-secondary' }
    const empty = {}

    expect(reverseBridgeNetworkName(bridge, empty)).toBe(bridge)
    expect(bridge.active).toBe('keep-bridge')
    expect(reverseSecondaryNetworkName(secondary, empty)).toBe(secondary)
    expect(secondary.active).toBe('keep-secondary')
  })

  it('selects pod mode and leaves CCM alone when API VIPs are absent or bridge YAML is present', () => {
    const mode = { active: 'bridge' }
    reverseNetworkingMode(mode, {})
    expect(mode.active).toBe('pod')

    const ccm = { active: false }
    reverseEnableCCM(ccm, {
      OpenshiftAssistedControlPlane: [{ $raw: { spec: { config: { apiVIPs: ['10.0.0.1'] } } } }],
    })
    expect(ccm.active).toBe(false)
  })
})
