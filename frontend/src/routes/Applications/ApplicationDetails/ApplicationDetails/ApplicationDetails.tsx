/* Copyright Contributors to the Open Cluster Management project */

import {
  ButtonVariant,
  Card,
  CardBody,
  Content,
  Flex,
  FlexItem,
  PageSection,
  Spinner,
  Tooltip,
} from '@patternfly/react-core'
import { OutlinedQuestionCircleIcon, SyncAltIcon } from '@patternfly/react-icons'
import { cloneDeep } from 'lodash'
import { Fragment, useEffect, useState } from 'react'
import type { TFunction } from 'i18next'
import { Link } from 'react-router'
import { getPlacementsForApplicationSet, PlacementLinkList } from '~/routes/Infrastructure/Clusters/Placements/utils'
import { useLocalHubName } from '../../../../hooks/use-local-hub'
import { useTranslation } from '../../../../lib/acm-i18next'
import AcmTimestamp from '../../../../lib/AcmTimestamp'
import { canUser } from '../../../../lib/rbac-util'

import {
  ApplicationSet,
  ApplicationSetDefinition,
  ArgoApplication,
  ArgoApplicationDefinition,
  ArgoApplicationKind,
  IResource,
} from '../../../../resources'
import {
  AcmActionGroup,
  AcmButton,
  AcmDescriptionList,
  AcmInlineStatusGroup,
  AcmPageContent,
  ListItems,
} from '../../../../ui-components'
import LabelWithPopover from '../../components/LabelWithPopover'
import ResourceLabels from '../../components/ResourceLabels'
import { ISyncArgoCDModalProps, SyncArgoCDModal } from '../../components/SyncArgoCDModal'
import '../../css/ApplicationDetails.css'
import {
  getClusterCount,
  getClusterCountField,
  getClusterCountSearchLink,
  getClusterCountString,
  getSearchLink,
} from '../../helpers/resource-helper'
import { getApplicationRepos } from '../../Overview'
import { ApplicationDataType, useApplicationDetailsContext } from '../ApplicationDetails'
import { DrawerShapes } from '../ApplicationTopology/components/DrawerShapes'
import { isSearchAvailable } from '../ApplicationTopology/helpers/search-helper'
import { buildDiagramElements } from '../ApplicationTopology/model/topology'
import { getNestedProperty } from '../ApplicationTopology/utils'

const clusterResourceStatusText = (t: TFunction) => t('Cluster resource status')
const clusterResourceStatusTooltipOther = (t: TFunction) => t('Status of resources within the topology.')

export function ApplicationDetailsPageContent() {
  const { applicationData } = useApplicationDetailsContext()
  const { t } = useTranslation()
  const localCluster = useLocalHubName()
  const [argoAppModalProps, setArgoAppModalProps] = useState<ISyncArgoCDModalProps | { open: false }>({
    open: false,
  })
  const [hasArgoSyncPermission, setHasArgoSyncPermission] = useState(false)
  const openTabIcon = '#drawerShapes_open-new-tab'

  let isArgoApp = false
  let isAppSet = false
  let isOCPApp = false
  let isFluxApp = false
  let isPullModel = false
  let leftItems: ListItems[] = []
  let rightItems: ListItems[] | undefined = undefined

  useEffect(() => {
    if (applicationData) {
      const isArgoApp = applicationData.application?.isArgoApp
      const isAppSet = applicationData.application?.isAppSet

      if (isArgoApp || isAppSet) {
        const resourceDefinition = isAppSet ? ApplicationSetDefinition : ArgoApplicationDefinition
        const namespace = applicationData.application.metadata.namespace
        const name = applicationData.application.metadata.name

        const canPatchArgoResource = canUser('patch', resourceDefinition, namespace, name)
        canPatchArgoResource.promise
          .then((result) => setHasArgoSyncPermission(result.status?.allowed!))
          .catch((err) => console.error(err))
        return () => canPatchArgoResource.abort()
      }
    }
  }, [applicationData])

  if (applicationData) {
    isArgoApp = applicationData.application?.isArgoApp
    isAppSet = applicationData.application?.isAppSet
    isOCPApp = applicationData.application?.isOCPApp
    isFluxApp = applicationData.application?.isFluxApp

    if (isAppSet) {
      if (
        applicationData.application?.app?.spec?.template?.metadata?.annotations?.[
          'apps.open-cluster-management.io/ocm-managed-cluster'
        ]
      ) {
        isPullModel = true
      }
    }
    const { name, namespace } = applicationData.application.metadata
    const applicationResource = applicationData.application.app

    const clusterList = applicationData.application?.clusterList ?? []
    const clusterCount = getClusterCount(clusterList, localCluster)
    const clusterCountString = getClusterCountString(t, clusterCount, clusterList, applicationResource)
    const clusterCountSearchLink = getClusterCountSearchLink(applicationResource, clusterCount, clusterList)

    ////////////////////////////////// argo items ////////////////////////////////////
    if (isOCPApp || isFluxApp) {
      const cluster = applicationData.application?.app?.cluster?.name
      leftItems = [
        { key: t('Name'), value: name },
        {
          key: t('Type'),
          value: <Fragment>{getApplicationType(isArgoApp, isAppSet, isOCPApp, isFluxApp, isPullModel, t)}</Fragment>,
        },
        { key: t('Namespace'), value: namespace },
      ]
      rightItems = [
        {
          key: t('Clusters'),
          value: cluster,
        },
        {
          key: clusterResourceStatusText(t),
          value: createStatusIcons(applicationData, t),
          keyAction: (
            <Tooltip content={clusterResourceStatusTooltipOther(t)}>
              <OutlinedQuestionCircleIcon className="help-icon" />
            </Tooltip>
          ),
        },
      ]
    } else {
      let lastSyncedTimeStamp = ''
      if (isArgoApp) {
        lastSyncedTimeStamp = applicationData?.application?.app?.status?.reconciledAt ?? ''
      } else if (isAppSet) {
        applicationData.application.appSetApps?.forEach((appSet: ApplicationSet) => {
          if (!lastSyncedTimeStamp) {
            lastSyncedTimeStamp = (appSet as any)?.status?.reconciledAt ?? ''
          }
        })
      }

      leftItems = [
        {
          key: t('Name'),
          value: (
            <Fragment>
              <div className="app-name-container">
                <div className="app-name">{name}</div>
              </div>
            </Fragment>
          ),
        },
        {
          key: t('Type'),
          value: (
            <Fragment>
              {getApplicationType(isArgoApp, isAppSet, isOCPApp, isFluxApp, isPullModel, t)}
              <span style={{ paddingLeft: '10px' }} />
              {createArgoAppIcon(isArgoApp, isAppSet, t)}
            </Fragment>
          ),
        },
        {
          key: t('Namespace'),
          value: namespace,
          keyAction: (
            <Tooltip content={<div>{t('Namespace where the selected Argo application resources are deployed.')}</div>}>
              <OutlinedQuestionCircleIcon className="help-icon" />
            </Tooltip>
          ),
        },
        {
          key: t('Clusters'),
          value: getClusterCountField(clusterCount, clusterCountString, clusterCountSearchLink),
          keyAction: (
            <Tooltip
              content={
                <div>{t("Number of clusters where the grouped Argo applications' resources are deployed.")}</div>
              }
            >
              <OutlinedQuestionCircleIcon className="help-icon" />
            </Tooltip>
          ),
        },
        {
          key: t('Repository'),
          value: createSourceCards(applicationData?.application.app, t),
        },
      ]
      rightItems = [
        {
          key: clusterResourceStatusText(t),
          value: createStatusIcons(applicationData, t),
          keyAction: (
            <Tooltip content={clusterResourceStatusTooltipOther(t)}>
              <OutlinedQuestionCircleIcon className="help-icon" />
            </Tooltip>
          ),
        },
        {
          key: t('Created'),
          value: <AcmTimestamp timestamp={applicationData.application.metadata.creationTimestamp} />,
        },
        {
          key: t('Last reconciled'),
          keyAction: (
            <Tooltip content={t('Date and time of the most recent reconcile for application resources.')}>
              <OutlinedQuestionCircleIcon className="help-icon" />
            </Tooltip>
          ),
          value: (
            <Flex gap={{ default: 'gapNone' }} alignItems={{ default: 'alignItemsCenter' }}>
              <FlexItem>
                <AcmTimestamp timestamp={lastSyncedTimeStamp} />
              </FlexItem>
              <FlexItem>
                {isAppSet && createArgoAppSyncButton(t, hasArgoSyncPermission, applicationData, setArgoAppModalProps)}
              </FlexItem>
            </Flex>
          ),
        },
        {
          key: t('Placement'),
          value: <PlacementLinkList placementsForCluster={getPlacementsForApplicationSet(applicationData)} />,
        },
      ]
    }
  }
  return (
    <AcmPageContent id="overview">
      <SyncArgoCDModal {...argoAppModalProps} />
      <DrawerShapes />
      <PageSection hasBodyWrapper={false}>
        <div className="overview-cards-container">
          <AcmDescriptionList title={t('Details')} leftItems={leftItems} rightItems={rightItems}></AcmDescriptionList>
        </div>
        {renderCardsSection({
          resource: applicationData?.application?.app,
          isArgoApp,
          isAppSet,
          t,
          openTabIcon,
        })}
      </PageSection>
    </AcmPageContent>
  )
}

function createArgoAppSyncButton(
  t: TFunction,
  hasSyncPermission: boolean,
  applicationData: ApplicationDataType,
  setArgoAppModalProps: any
) {
  return (
    <AcmButton
      isDisabled={!hasSyncPermission}
      variant={ButtonVariant.link}
      id="sync-argo-app"
      component="a"
      rel="noreferrer"
      icon={<SyncAltIcon />}
      iconPosition="left"
      size="sm"
      onClick={() => {
        setArgoAppModalProps({
          open: true,
          close: () => {
            setArgoAppModalProps({ open: false })
          },
          appOrAppSet: applicationData.application,
        })
      }}
    >
      {t('Sync')}
    </AcmButton>
  )
}

interface INodeStatuses {
  green: number
  yellow: number
  red: number
  orange: number
}

function createStatusIcons(applicationData: ApplicationDataType, t: TFunction) {
  const { application, appData, statuses, topology } = applicationData
  let elements: {
    nodes: any[]
    links: any[]
  } = { nodes: [], links: [] }
  const nodeStatuses: INodeStatuses = { green: 0, yellow: 0, red: 0, orange: 0 }
  const canUpdateStatuses = !!statuses
  if (application && appData && topology) {
    elements = cloneDeep(buildDiagramElements(cloneDeep(topology), statuses, canUpdateStatuses, t))

    elements.nodes?.forEach((node) => {
      //get pulse for all objects generated from a deployable
      const pulse: 'green' = node?.specs?.pulse

      if (pulse) {
        // Get cluster resource statuses
        if ((node?.id ?? '').indexOf('--deployed') !== -1 || (node?.id ?? '').indexOf('--deployable') !== -1) {
          nodeStatuses[pulse]++
        }
      }
    })
  }

  if (statuses) {
    // render the status of the application
    return (
      <Fragment>
        <AcmInlineStatusGroup
          healthy={nodeStatuses.green}
          progress={nodeStatuses.orange}
          warning={nodeStatuses.yellow}
          danger={nodeStatuses.red}
        />
      </Fragment>
    )
  }

  return <Spinner size="sm" />
}

interface IRenderCardsSectionProps {
  isAppSet: boolean
  isArgoApp: boolean
  t: TFunction
  resource: IResource
  openTabIcon: string
}

function renderCardsSection(props: IRenderCardsSectionProps) {
  const { isAppSet, isArgoApp, t, resource, openTabIcon } = props
  if (resource) {
    const [apigroup, apiversion] = resource.apiVersion.split('/')
    const targetLink = getSearchLink({
      properties: {
        name: resource.metadata?.name,
        namespace: resource.metadata?.namespace,
        kind: resource.kind,
        apigroup,
        apiversion,
      },
    })
    if (isArgoApp || isAppSet) {
      return (
        <Card className="argo-links-container">
          <CardBody>
            {isSearchAvailable() && (
              <Fragment>
                <AcmActionGroup>
                  <Link id="search-resource" to={targetLink}>
                    {t('Search resource')}
                  </Link>
                  <Link
                    id="app-search-argo-apps-link"
                    to={getSearchLinkForArgoApplications(resource, isArgoApp, isAppSet)}
                  >
                    {t('Search all related applications')}{' '}
                    <svg className="new-tab-icon">
                      <use href={openTabIcon} />
                    </svg>
                  </Link>
                </AcmActionGroup>
              </Fragment>
            )}
          </CardBody>
        </Card>
      )
    }
  }

  return null
}

function createSourceCards(application: ArgoApplication | ApplicationSet, t: TFunction) {
  const appRepos = getApplicationRepos(application)

  return appRepos?.map((appRepo) => {
    if (appRepo) {
      return (
        <Card key={appRepo.pathName}>
          <CardBody className="source-card-container">
            <div className="source-card-content">
              <ResourceLabels appRepos={[appRepo] as any[]} translation={t} />
            </div>
            <div className="source-card-content">
              <Content component="p">{appRepo?.pathName}</Content>
            </div>
          </CardBody>
        </Card>
      )
    }
  })
}

function createArgoAppIcon(isArgoApp: boolean, isAppSet: boolean, t: TFunction) {
  return (
    <Fragment>
      {isArgoApp || isAppSet ? (
        <LabelWithPopover key="ArgoCD" labelContent={t('Argo')}>
          <div style={{ padding: '1rem 4rem 1rem 1rem' }}>
            {t(
              'The OpenShift GitOps Operator is required on the hub cluster and all managed clusters to create an application set pull model type. Make sure the operator is installed on the hub cluster and all managed clusters you are targeting.'
            )}
          </div>
        </LabelWithPopover>
      ) : (
        <span />
      )}
    </Fragment>
  )
}

function getApplicationType(
  isArgoApp: boolean,
  isAppSet: boolean,
  isOCPApp: boolean,
  isFluxApp: boolean,
  isPullModel: boolean,
  t: TFunction
) {
  if (isArgoApp) {
    return t('ArgoCD')
  } else if (isAppSet) {
    if (isPullModel) {
      return t('Application set - Pull model')
    } else {
      return t('Application set - Push model')
    }
  } else if (isOCPApp) {
    return t('OpenShift')
  } else if (isFluxApp) {
    return t('Flux')
  }

  return t('Application')
}

function getSearchLinkForArgoApplications(resource: IResource, isArgoApp: boolean, isAppSet: boolean) {
  let sourcePath = ''
  const sourcesPath = 'spec.template.spec.sources'
  let path = ''
  let repoURL = ''
  let chart = ''
  const repoURLList: any[] = []
  const chartList: any[] = []
  const pathList: any[] = []

  if (isArgoApp) {
    sourcePath = 'spec.source'
  } else if (isAppSet) {
    sourcePath = 'spec.template.spec.source'
  }

  const source = getNestedProperty(resource, sourcePath)
  const sources = getNestedProperty(resource, sourcesPath)

  sources?.forEach((source: { repoURL: string; chart: string; path: string }) => {
    const { repoURL, chart, path } = source
    if (repoURL) {
      repoURLList.push(repoURL)
    }

    if (chart) {
      chartList.push(chart)
    }

    if (path) {
      pathList.push(path)
    }
  })

  if (!sources && source) {
    const sourceObj = getNestedProperty(resource, sourcePath)
    path = sourceObj.path
    repoURL = sourceObj.repoURL
    chart = sourceObj.chart
  }

  const [apigroup, apiversion] = resource.apiVersion.split('/')
  return getSearchLink({
    properties: {
      kind: ArgoApplicationKind,
      path: path || pathList,
      chart: chart || chartList,
      repoURL: repoURL || repoURLList,
      apigroup,
      apiversion,
    },
  })
}
