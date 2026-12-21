/* Copyright Contributors to the Open Cluster Management project */

import { ApolloError } from '@apollo/client'
import { Alert } from '@patternfly/react-core'
import {
  createContext,
  Fragment,
  ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react'
import type { TFunction } from 'i18next'
import { generatePath, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router'
import { LoadingPage } from '../../../components/LoadingPage'
import { RbacDropdown } from '../../../components/Rbac'
import { useLocalHubName } from '../../../hooks/use-local-hub'
import { useTranslation } from '../../../lib/acm-i18next'
import { PluginContext } from '../../../lib/PluginContext'
import { canUser, rbacPatch } from '../../../lib/rbac-util'
import { NavigationPath } from '../../../NavigationPath'
import { ApplicationSetDefinition, IResource, IUIResource } from '../../../resources'
import { useSharedValueGetter, useSharedAtoms } from '../../../shared-atoms'
import {
  AcmActionGroup,
  AcmAlert,
  AcmLoadingPage,
  AcmPage,
  AcmPageHeader,
  AcmSecondaryNav,
} from '../../../ui-components'
import { useAllClusters } from '../../Infrastructure/Clusters/ManagedClusters/components/useAllClusters'
import { searchClient } from '../../Search/search-sdk/search-client'
import { useSearchCompleteQuery } from '../../Search/search-sdk/search-sdk'
import { DeleteResourceModal, IDeleteResourceModalProps } from '../components/DeleteResourceModal'
import { getSearchLink, isResourceTypeOf } from '../helpers/resource-helper'
import { getApplication } from './ApplicationTopology/model/application'
import { getResourceStatuses } from './ApplicationTopology/model/computeStatuses'
import { getTopology } from './ApplicationTopology/model/topology'
import { getApplicationData } from './ApplicationTopology/model/topologyUtils'
import { ToolbarControl, useToolbarControl } from './ApplicationTopology/topology/components/TopologyToolbar'

export const ApplicationContext = createContext<{
  readonly actions: null | ReactNode
  setActions: (actions: null | ReactNode) => void
}>({
  actions: null,
  setActions: () => {},
})

const namespaceString = ':namespace'
const nameString = ':name'

export type ApplicationDataType = {
  refreshTime: number
  application: any
  appData: any
  topology: any
  statuses?: any
}

export type ApplicationDetailsContext = {
  applicationData?: ApplicationDataType
  toolbarControl: ToolbarControl
  /** Re-fetches application, topology, and resource statuses (same as the periodic refresh). */
  refreshResources?: () => void
}

function searchError(completeError: ApolloError | undefined, t: TFunction) {
  if (completeError && completeError.message.includes('not enabled')) {
    return (
      <AcmAlert
        noClose
        variant="info"
        isInline
        title={t('Info')}
        subtitle={`${completeError?.message} ${t('Enable search to display application statuses properly.')}`}
      />
    )
  }
}

export default function ApplicationDetailsPage() {
  const { search } = useLocation()
  const { name = '', namespace = '' } = useParams()

  const { t } = useTranslation()
  const { THROTTLE_EVENTS_DELAY, servicesState } = useSharedAtoms()

  const [waitForApplication, setWaitForApplication] = useState<boolean>(true)
  const [applicationNotFound, setApplicationNotFound] = useState<boolean>(false)
  const toolbarControl = useToolbarControl()
  const [applicationData, setApplicationData] = useState<ApplicationDataType>()
  const [modalProps, setModalProps] = useState<IDeleteResourceModalProps | { open: false }>({
    open: false,
  })
  const [canDeleteApplicationSet, setCanDeleteApplicationSet] = useState<boolean>(false)
  const [pluginModal, setPluginModal] = useState<JSX.Element>()
  const { acmExtensions } = useContext(PluginContext)

  const { dataContext } = useContext(PluginContext)
  const { backendUrl } = useContext(dataContext)

  const lastRefreshRef = useRef<any>(undefined)
  const refreshRequestIdRef = useRef(0)
  const refreshApplicationResourcesRef = useRef<() => Promise<void>>(async () => {})
  const navigate = useNavigate()
  const isAppSet = applicationData?.application?.isAppSet
  const isOCPApp = applicationData?.application?.isOCPApp
  const clusters = useAllClusters(true)

  const servicesGetter = useSharedValueGetter(servicesState)

  const getActions = useCallback(() => {
    const actions: any = [
      {
        id: 'search-application',
        text: t('Search application'),
        click: () => {
          if (applicationData) {
            const [apigroup, apiversion] = applicationData.application.app.apiVersion.split('/')
            const isOCPorFluxApp = applicationData.application.isOCPApp ?? applicationData.application.isFluxApp
            const searchLink = isOCPorFluxApp
              ? getSearchLink({
                  properties: {
                    namespace: applicationData?.application.app.metadata?.namespace,
                    label: applicationData?.application.isOCPApp
                      ? `app=${applicationData?.application.app.metadata?.name},app.kubernetes.io/part-of=${applicationData?.application.app.metadata?.name}`
                      : `kustomize.toolkit.fluxcd.io/name=${applicationData?.application.app.metadata?.name},helm.toolkit.fluxcd.io/name=${applicationData?.application.app.metadata?.name}`,
                    cluster: applicationData?.application.app.cluster.name,
                  },
                })
              : getSearchLink({
                  properties: {
                    name: applicationData?.application.app.metadata?.name,
                    namespace: applicationData?.application.app.metadata?.namespace,
                    kind: applicationData?.application.app.kind,
                    apigroup: apigroup as string,
                    apiversion: apiversion as string,
                  },
                })
            void navigate(searchLink)
          }
        },
      },
    ]

    if (applicationData && isAppSet) {
      const selectedApp = applicationData?.application.app
      actions.push({
        id: 'edit-application',
        text: t('Edit application'),
        click: () => {
          void navigate(
            NavigationPath.editApplicationArgo
              .replace(namespaceString, selectedApp.metadata?.namespace)
              .replace(nameString, selectedApp.metadata?.name)
          )
        },
        rbac: [
          selectedApp &&
            rbacPatch(selectedApp, selectedApp?.metadata.namespace ?? '', selectedApp?.metadata.name ?? ''),
        ],
      })
      actions.push({
        id: 'delete-application',
        text: t('Delete application'),
        click: () => {
          const appSetPlacementData = (selectedApp as IUIResource)?.uidata?.appSetPlacementData ?? ['', []]
          setModalProps({
            open: true,
            canRemove: canDeleteApplicationSet,
            resource: selectedApp,
            loading: false,
            appSetPlacement: appSetPlacementData[0] as string,
            appSetsSharingPlacement: appSetPlacementData[1] as string[],
            appKind: selectedApp.kind,
            appSetApps: (selectedApp as IUIResource)?.uidata?.appSetApps ?? [],
            close: () => {
              setModalProps({ open: false })
            },
            t,
            redirect: NavigationPath.applications,
          })
        },
      })
    }

    if (acmExtensions?.applicationAction?.length) {
      if (applicationData) {
        const selectedApp = applicationData.application.app
        acmExtensions.applicationAction.forEach((appAction) => {
          if (appAction?.model ? isResourceTypeOf(selectedApp, appAction?.model) : isOCPApp) {
            const ModalComp = appAction.component
            const close = () => setPluginModal(<></>)
            actions.push({
              id: appAction.id,
              text: appAction.title,
              click: async (item: any) => {
                setPluginModal(<ModalComp isOpen={true} close={close} resource={item} />)
              },
            })
          }
        })
      }
    }
    return actions
  }, [t, applicationData, isOCPApp, acmExtensions.applicationAction, navigate, isAppSet, canDeleteApplicationSet])

  const searchCompleteResults = useSearchCompleteQuery({
    skip: false,
    client: process.env.NODE_ENV === 'test' ? undefined : searchClient,
    variables: {
      property: '',
      query: {
        filters: [],
        keywords: [],
        limit: 1000,
      },
    },
  })

  useEffect(() => {
    const canDeleteApplicationSetPromise = canUser('delete', ApplicationSetDefinition)
    canDeleteApplicationSetPromise.promise
      .then((result) => setCanDeleteApplicationSet(result.status?.allowed!))
      .catch((err) => console.error(err))
    return () => canDeleteApplicationSetPromise.abort()
  }, [])

  const urlParams = search ? decodeURIComponent(search).substring(1).split('&') : []
  let apiVersion: string | undefined
  let cluster: string | undefined
  urlParams.forEach((param) => {
    if (param.startsWith('apiVersion')) {
      apiVersion = param.split('=')[1]
    }
    if (param.startsWith('cluster')) {
      cluster = param.split('=')[1]
    }
  })

  useEffect(() => {
    // if application wasn't found wait and try again
    if (applicationNotFound) {
      setTimeout(() => {
        setWaitForApplication(false)
      }, THROTTLE_EVENTS_DELAY)
    }
  }, [applicationNotFound, THROTTLE_EVENTS_DELAY])

  const localHubName = useLocalHubName()

  // use clustersString instead of clusters
  // because clusters has lots of constaantly changing things
  const clustersString = JSON.stringify(
    clusters.map((cluster) => {
      return {
        name: cluster.name,
        status: cluster.status,
      }
    })
  )
  // refresh application the first time and then every n seconds
  const toolbarActives = JSON.stringify({
    activeTypes: toolbarControl.activeTypes,
    activeClusters: toolbarControl.activeClusters,
    activeApplications: toolbarControl.activeApplications,
  })

  refreshApplicationResourcesRef.current = async () => {
    const requestId = ++refreshRequestIdRef.current
    const isLatestRefresh = () => requestId === refreshRequestIdRef.current

    try {
      const services = servicesGetter()

      const application = await getApplication(namespace, name, backendUrl, cluster, apiVersion, clusters, localHubName)
      if (!isLatestRefresh()) {
        return
      }
      if (!application) {
        setApplicationNotFound(true)
      } else {
        setApplicationNotFound(false)
        const topology: any = await getTopology(
          toolbarControl,
          application,
          clusters,
          localHubName,
          {
            cluster,
          },
          services
        )
        if (!isLatestRefresh()) {
          return
        }
        const appData = getApplicationData(topology?.nodes, topology?.hubClusterName)

        if (!lastRefreshRef?.current?.resourceStatuses) {
          setApplicationData({
            refreshTime: Date.now(),
            application,
            topology,
            appData,
          })
        }

        if (!topology) {
          lastRefreshRef.current = { application }
          return
        }

        const { resourceStatuses, appDataWithStatuses } = await getResourceStatuses(application, appData, topology)
        if (!isLatestRefresh()) {
          return
        }
        const topologyWithRelated = await getTopology(
          toolbarControl,
          application,
          clusters,
          localHubName,
          {
            topology,
            cluster,
          },
          services
        )
        if (!isLatestRefresh()) {
          return
        }
        setApplicationData({
          refreshTime: Date.now(),
          application,
          topology: topologyWithRelated,
          appData: appDataWithStatuses,
          statuses: resourceStatuses,
        })
        lastRefreshRef.current = { application, resourceStatuses }
      }
    } catch (err) {
      if (isLatestRefresh()) {
        console.error(err)
      }
    }
  }

  const refreshResources = useCallback(() => {
    void refreshApplicationResourcesRef.current()
  }, [])

  useEffect(() => {
    const requestIdRef = refreshRequestIdRef
    void refreshApplicationResourcesRef.current()
    const interval = setInterval(() => {
      void refreshApplicationResourcesRef.current()
    }, 15000)
    return () => {
      clearInterval(interval)
      requestIdRef.current++
    }
    // disabling to use clustersString instead of clusters
    // because clusters is an array and will change on every render
  }, [
    waitForApplication,
    apiVersion,
    cluster,
    name,
    namespace,
    servicesGetter,
    backendUrl,
    clustersString,
    localHubName,
    toolbarActives,
  ])

  const overviewPath = generatePath(NavigationPath.applicationOverview, { name, namespace })
  const topologyPath = generatePath(NavigationPath.applicationTopology, { name, namespace })

  const applicationDetailsContext = useMemo<ApplicationDetailsContext>(
    () => ({
      applicationData,
      toolbarControl,
      refreshResources,
    }),
    [applicationData, refreshResources, toolbarControl]
  )

  if (!applicationData && !applicationNotFound) {
    return <LoadingPage />
  }
  return (
    <AcmPage
      hasDrawer
      header={
        <AcmPageHeader
          breadcrumb={[
            { text: t('Applications'), to: NavigationPath.applications },
            { text: name, to: '' },
          ]}
          title={name}
          navigation={
            <AcmSecondaryNav
              navItems={[
                {
                  key: 'apps-details-topology',
                  title: t('Topology'),
                  isActive: location.pathname === topologyPath,
                  to: { pathname: topologyPath, search },
                },
                {
                  key: 'apps-details-details',
                  title: t('Details'),
                  isActive: location.pathname === overviewPath,
                  to: { pathname: overviewPath, search },
                },
              ]}
            />
          }
          actions={
            applicationNotFound || !applicationData ? (
              <Fragment />
            ) : (
              <AcmActionGroup>
                {[
                  <RbacDropdown<IResource>
                    id={`${applicationData?.application.app?.metadata.name ?? 'app'}-actions`}
                    key={`${applicationData?.application.app?.metadata.name ?? 'app'}-actions`}
                    item={applicationData?.application.app}
                    isKebab={false}
                    text={t('actions')}
                    actions={getActions()}
                  />,
                ]}
              </AcmActionGroup>
            )
          }
        />
      }
    >
      {applicationNotFound && waitForApplication ? (
        <AcmLoadingPage />
      ) : applicationNotFound ? (
        <Alert isInline variant="danger" title={t('Application not found!')} component="h2" />
      ) : (
        <Fragment>
          {searchError(searchCompleteResults.error, t)}
          <DeleteResourceModal {...modalProps} />
          {pluginModal}
          <Suspense fallback={<Fragment />}>
            <Outlet context={applicationDetailsContext} />
          </Suspense>
        </Fragment>
      )}
    </AcmPage>
  )
}

export function useApplicationDetailsContext() {
  return useOutletContext<ApplicationDetailsContext>()
}
