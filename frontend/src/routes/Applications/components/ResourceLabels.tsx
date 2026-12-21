/* Copyright Contributors to the Open Cluster Management project */

import { Divider, Split, SplitItem, Stack, StackItem } from '@patternfly/react-core'
import _ from 'lodash'

import { APPLICATION_SOURCE_TYPES, getResourceLabel, groupByRepoType } from '../helpers/resource-helper'
import LabelWithPopover from './LabelWithPopover'
import type { TFunction } from 'i18next'
import '../css/ResourceLabels.css'
import { Fragment } from 'react'
import { AcmInlineCopy } from '../../../ui-components'

const CHANNEL_TYPES = ['namespace', 'objectbucket']

function repoSort(appRepos: any) {
  return _.sortBy(appRepos, ['pathName', 'gitBranch', 'gitPath'])
}

export function ResourceLabels(props: {
  appRepos: any[]
  translation: TFunction
  attributesByType?: Record<string, string[]>
  sourceTypes?: string[]
}) {
  const t = props.translation
  const repoMap = groupByRepoType(props.appRepos || [])
  const sourceTypes = props.sourceTypes ?? [
    ...APPLICATION_SOURCE_TYPES,
    ...CHANNEL_TYPES.filter((type) => repoMap[type]),
  ]

  function getRepoTypeLabel(attrib: string, t: (arg: string) => string) {
    switch (attrib) {
      case 'gitPath':
        return `${t('Path')}:`
      case 'gitBranch':
        return `${t('Branch')}:`
      case 'targetRevision':
        return `${t('Revision')}:`
      case 'chart':
        return `${t('Chart name')}:`
      case 'package':
        return `${t('Package')}:`
      case 'packageFilterVersion':
        return `${t('Package version')}:`
      case 'bucketPath':
        return `${t('Subfolder')}:`
      default:
        break
    }
  }

  return (
    <div className="label-with-popover-container source-labels">
      {sourceTypes
        .filter((type) => repoMap[type])
        .map((type) => {
          const labelContent = getResourceLabel(type, repoMap[type].length, t)
          return (
            <LabelWithPopover
              key={`${type}`}
              labelContent={labelContent}
              labelColor="grey"
              popoverHeader={repoMap[type].length > 1 ? labelContent : ''}
            >
              <Stack className="source-labels source-labels-popover-content">
                {repoSort(repoMap[type]).map((repo, index) => {
                  const pathName = repo.pathName
                  const repoTypeAttributes =
                    props.attributesByType?.[type] ??
                    (type === 'git' ? ['gitPath', 'targetRevision'] : ['chart', 'targetRevision'])
                  return (
                    <Fragment key={`${type}-${repo.pathname}-${repo.gitBranch}-${repo.gitPath}`}>
                      {index > 0 && (
                        <StackItem>
                          <Divider />
                        </StackItem>
                      )}
                      <StackItem className="source-entry">
                        <Stack>
                          <StackItem className="source-entry-link">
                            <AcmInlineCopy text={pathName} id="pathName" />
                          </StackItem>
                          {repoTypeAttributes.length > 0 && (
                            <Fragment>
                              {repoTypeAttributes.map((attrib: any) => {
                                return (
                                  <StackItem key={attrib} className="source-entry-attribute">
                                    <Split hasGutter>
                                      <SplitItem className="source-entry-attribute-name">
                                        {getRepoTypeLabel(attrib, t)}
                                      </SplitItem>
                                      <SplitItem>{repo[attrib] ? repo[attrib] : t('Not selected')}</SplitItem>
                                    </Split>
                                  </StackItem>
                                )
                              })}
                            </Fragment>
                          )}
                        </Stack>
                      </StackItem>
                    </Fragment>
                  )
                })}
              </Stack>
            </LabelWithPopover>
          )
        })}
    </div>
  )
}

export default ResourceLabels
