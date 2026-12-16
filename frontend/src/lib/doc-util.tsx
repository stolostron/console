/* Copyright Contributors to the Open Cluster Management project */

import type { JSX } from 'react'
import { Content } from '@patternfly/react-core'
import { ExternalLinkAltIcon } from '@patternfly/react-icons'
import { AcmButton } from '../ui-components'
import { useTranslation } from './acm-i18next'

export const DOC_VERSION = '5.1'
export const OCP_DOC_VERSION = '5.1'

export const DOC_HOME = `https://docs.redhat.com/en/documentation/red_hat_advanced_cluster_management_for_kubernetes/${DOC_VERSION}`
export const DOC_BASE_PATH = `${DOC_HOME}/html-single`
export const OCP_DOC = 'https://docs.redhat.com/en/documentation/openshift_container_platform'
const OCP_DOC_HOME = `https://docs.redhat.com/en/documentation/openshift_container_platform/${OCP_DOC_VERSION}`
const OCP_DOC_BASE_PATH = `${OCP_DOC_HOME}/html-single`

const ROSA_DOCS_BASE = 'https://docs.redhat.com/en/documentation/red_hat_openshift_service_on_aws/4/html'
const ROSA_CP_DOCS_BASE = 'https://access.redhat.com/documentation/en-us/red_hat_openshift_service_on_aws/4/html'

export const DOC_LINKS = {
  CLUSTERS: `${DOC_BASE_PATH}/clusters/index#cluster-intro`,
  CREATE_CONNECTION: `${DOC_BASE_PATH}/clusters/index#credentials`,
  CREATE_CONNECTION_AWS: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-amazon-web-services`,
  CREATE_CONNECTION_AZURE: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-microsoft-azure`,
  CREATE_CONNECTION_GCP: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-google-cloud-platform`,
  CREATE_CONNECTION_VMWARE: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-vmware-vsphere`,
  CREATE_CONNECTION_OPENSTACK: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-openstack`,
  CREATE_CONNECTION_ANSIBLE: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-ansible`,
  CREATE_CONNECTION_REDHATCLOUD: `${DOC_BASE_PATH}/clusters/index#creating-a-credential-for-openshift-cluster-manager`,
  CREATE_CONNECTION_PROXY: `${DOC_BASE_PATH}/clusters/index#cluster-intro`,
  CREATE_CONNECTION_PROXY_VMWARE: `${DOC_BASE_PATH}/clusters/index#proxy-virtualization`,
  CREATE_CONNECTION_PROXY_AWS: `${DOC_BASE_PATH}/clusters/index#proxy-aws`,
  CREATE_CONNECTION_PROXY_AZURE: `${DOC_BASE_PATH}/clusters/index#proxy-azure`,
  CREATE_CONNECTION_PROXY_GCP: `${DOC_BASE_PATH}/clusters/index#proxy-google`,
  CREATE_CONNECTION_PROXY_OPENSTACK: `${DOC_BASE_PATH}/clusters/index#proxy-openstack`,
  CREATE_CLUSTER: `${DOC_BASE_PATH}/clusters/index#create-intro`,
  CREATE_CLUSTER_PREREQ: `${DOC_BASE_PATH}/clusters/index#create-a-cluster-prereq`,
  MCE_ADVANCED_CONFIG: `${DOC_BASE_PATH}/clusters/index#advanced-config-engine`,
  IMPORT_CLUSTER: `${DOC_BASE_PATH}/clusters/index#import-intro`,
  CLUSTER_SETS: `${DOC_BASE_PATH}/clusters/index#managedclustersets-intro`,
  GLOBAL_CLUSTER_SET: `${DOC_BASE_PATH}/clusters/index#managedclustersets_global`,
  CLUSTER_POOLS: `${DOC_BASE_PATH}/clusters/index#managing-cluster-pools`,
  CLUSTER_CLAIMS: `${DOC_BASE_PATH}/clusters/index#claiming-clusters-from-cluster-pools`,
  SUBMARINER: `${DOC_BASE_PATH}/networking/index#submariner`,
  CONFIG_DISCONNECTED_INSTALL: `${DOC_BASE_PATH}/clusters/index#cluster-intro`,
  CIM_CONFIG_DISONNECTED: `${DOC_BASE_PATH}/clusters/index#enable-cim`,
  CIM_CONFIG: `${DOC_BASE_PATH}/clusters/index#enable-cim`,
  CIM_CONFIG_AWS: `${DOC_BASE_PATH}/clusters/index#enable-cim-aws`,
  CONFIG_DISCONNECTED_INSTALL_VMWARE: `${DOC_BASE_PATH}/clusters/index#disconnected-vm`,
  CONFIG_DISCONNECTED_INSTALL_OPENSTACK: `${DOC_BASE_PATH}/clusters/index#disconnected-openstack`,
  INFRASTRUCTURE_ENVIRONMENTS: `${DOC_BASE_PATH}/clusters/index#create-host-inventory-console`,
  DISCOVERED_CLUSTERS: `${DOC_BASE_PATH}/clusters/index#discovery-intro`,
  MANAGE_APPLICATIONS: `${DOC_BASE_PATH}/applications/index#managing-applications`,
  APPLICATIONS_ADVANCED_CONFIGURATION: `${DOC_BASE_PATH}/applications/managing-applications#application-advanced-configuration`,
  ANSIBLE_JOBS: `${DOC_BASE_PATH}/clusters/index#ansible-config-cluster`,
  TROUBLESHOOTING_CLUSTER_IMPORT_FAILURE: `${DOC_BASE_PATH}/clusters/cluster_mce_overview#troubleshooting-a-managed-cluster-import-failure-mce`,
  TROUBLESHOOTING_CERTIFICATE_AUTHORITY_ERROR: `${DOC_BASE_PATH}/clusters/cluster_mce_overview#ca-update-error-hive-ai`,
  MANAGED_NETWORK_CONFIG: `${DOC_BASE_PATH}/networking/networking#managed-network-config`,
  POLICIES_OVERVIEW: `${DOC_BASE_PATH}/governance/index#hub-policy-framework`,
  GITOPS_CONFIG: `${DOC_BASE_PATH}/gitops/gitops-overview`,
  GITOPS_REGISTER: `${DOC_BASE_PATH}/gitops/index#gitops-push-pull`,
  DEPRECATIONS_ACM: `${DOC_BASE_PATH}/release_notes/release-notes#deprecations-removals-acm`,
  ENABLE_OBSERVABILITY: `${DOC_BASE_PATH}/observability/observing-environments-intro#enabling-observability-service`,
  ACCESSING_CONSOLE: `${DOC_BASE_PATH}/web_console/web-console#accessing-your-console`,
  ROSA_DISCOVERY_AUTOIMPORT_POLICY_EXAMPLE: `${DOC_BASE_PATH}/multicluster_engine_operator_with_red_hat_advanced_cluster_management/mce-acm-integration#import-discover-rosa`,
  VIRTUALIZATION_DOC_BASE_PATH: `${DOC_BASE_PATH}/virtualization/index`,
  VIRTUALIZATION_ENABLE_MIGRATION: `${DOC_BASE_PATH}/virtualization/index#migrate-vm`,
  RBAC: `${DOC_BASE_PATH}/secure_clusters/securing-cluster-intro#fine-grain-rbac-ui`,
  ACM_WELCOME: `${DOC_BASE_PATH}/about/welcome-to-red-hat-advanced-cluster-management-for-kubernetes`,
  GITOPS_CLUSTER_AGENT_PULL: `${DOC_BASE_PATH}/gitops/gitops-pull-overview#gitops-pull-agent`,
  GITOPS_CLUSTER_MANIFESTWORK_PULL: `${DOC_BASE_PATH}/gitops/gitops-pull-overview#gitops-pull-manifest`,
  // OCP doc links
  HYPERSHIFT_INTRO: `${OCP_DOC_BASE_PATH}/hosted_control_planes/hosted-control-planes-overview#hosted-control-planes-overview_hcp-overview`,
  HYPERSHIFT_DEPLOY_AWS: `${OCP_DOC_BASE_PATH}/hosted_control_planes/hosted-control-planes-overview#deploying-hosted-control-planes-on-aws`,
  HYPERSHIFT_STS_ARN: `${OCP_DOC_BASE_PATH}/hosted_control_planes/hosted-control-planes-overview#hcp-aws-create-role-sts-creds_hcp-deploy-aws`,
  HYPERSHIFT_MANAGE_KUBEVIRT: `${OCP_DOC_BASE_PATH}/hosted_control_planes/hosted-control-planes-overview#deploying-hosted-control-planes-on-openshift-virtualization`,
  HOSTED_ENABLE_FEATURE_AWS: `${OCP_DOC_BASE_PATH}/hosted_control_planes/hosted-control-planes-overview#hcp-enable-manual_hcp-enable-disable`,
  HYPERSHIFT_DEPLOY_AZURE_PREREQ: `${OCP_DOC_BASE_PATH}/hosted_control_planes/index#hcp-azure-prereq-summary_hcp-deploy-azure`,
  HYPERSHIFT_DEPLOY_AZURE: `${OCP_DOC_BASE_PATH}/hosted_control_planes/index#hcp-azure-hosted_hcp-deploy-azure`,
  HYPERSHIFT_DEPLOY_AZURE_OIDC: `${OCP_DOC_BASE_PATH}/hosted_control_planes/index#hcp-azure-oidc_hcp-deploy-azure`,
  HYPERSHIFT_DEPLOY_AZURE_WORKLOAD_IDENTITIES: `${OCP_DOC_BASE_PATH}/hosted_control_planes/index#hcp-azure-infra_hcp-deploy-azure`,
  HYPERSHIFT_DEPLOY_AZURE_INFRASTRUCTURE: `${OCP_DOC_BASE_PATH}/hosted_control_planes/index#hcp-azure-infra_hcp-deploy-azure`,
  HOSTED_ENABLE_FEATURE_AZURE: `${OCP_DOC_BASE_PATH}/hosted_control_planes/index#hcp-enable-disable`,
  HYPERSHIFT_OIDC: `${OCP_DOC_BASE_PATH}/hosted_control_planes/hosted-control-planes-overview#hcp-aws-prereqs_hcp-deploy-aws`,
  IDENTITY_PROVIDER_CONFIGURATION: `${OCP_DOC_BASE_PATH}/authentication_and_authorization/understanding-identity-provider#understanding-identity-provider`,
  OCP_CONTROL_PLANE_ARCHITECTURE: `${OCP_DOC_BASE_PATH}/architecture/control-plane`,
  // Virtualization
  VM_SNAPSHOT: `${OCP_DOC_BASE_PATH}/storage/using-container-storage-interface-csi#persistent-storage-csi-snapshots`,
  // AI doc links
  NUTANIX_POST_INSTALL: `https://docs.redhat.com/en/documentation/assisted_installer_for_openshift_container_platform/2024/html/installing_openshift_container_platform_with_the_assisted_installer/assembly_installing-on-nutanix#nutanix-post-installation-configuration_installing-on-nutanix`,
  // ROSA HCP WIZARD
  WHAT_IS_ROSA: 'https://www.redhat.com/en/technologies/cloud-computing/openshift/aws',
  ROSA_COMMUNITY_SLACK: 'https://red.ht/rosa-slack',
  ROSA_AWS_FEDRAMP: `${ROSA_DOCS_BASE}/getting_started_with_rosa_govcloud/index`,
  FEDRAMP_ACCESS_REQUEST_FORM: 'https://console.redhat.com/openshift/create/rosa/govcloud',
  AWS_CONSOLE_ROSA_HOME_GET_STARTED: 'https://console.aws.amazon.com/rosa/home#/get-started',
  AWS_ROSA_GET_STARTED: 'https://docs.aws.amazon.com/ROSA/latest/userguide/getting-started.html',
  ROSA_CLI_DOCS: `${ROSA_CP_DOCS_BASE}/rosa_cli/rosa-get-started-cli`,
  AWS_CLI: 'https://aws.amazon.com/cli/',
  AWS_CLI_CONFIGURATION_INSTRUCTIONS: 'https://docs.aws.amazon.com/cli/latest/userguide/cli-chap-configure.html',
  ROSA_SERVICE_ACCOUNT: 'https://console.redhat.com/iam/service-accounts',
  LEARN_MORE_SSO_ROSA: `${ROSA_DOCS_BASE}/cli_tools/rosa-cli#rosa-login-sso_rosa-getting-started-cli`,
  AWS_CLI_GETTING_STARTED_MANUAL: 'https://docs.aws.amazon.com/ROSA/latest/userguide/getting-started-sts-manual.html',
  ROSA_CREATE_NETWORK: `https://access.redhat.com/articles/7096266`,
  CREATE_VPC_WAYS: `https://docs.aws.amazon.com/rosa/latest/userguide/getting-started-hcp.html#create-vpc-hcp`,
  ROSA_HCP_CLI_URL: `${ROSA_DOCS_BASE}/install_clusters/rosa-hcp-sts-creating-a-cluster-quickly`,
  TERRAFORM_ROSA_HCP_URL: `${ROSA_DOCS_BASE}/install_clusters/creating-a-rosa-cluster-using-terraform`,
  TERRAFORM_REGISTRY_ROSA_HCP:
    'https://registry.terraform.io/providers/terraform-redhat/rhcs/latest/docs/guides/hosted-control-planes',
}

export function ViewDocumentationLink(props: { doclink: string; topPadding?: boolean }): JSX.Element {
  const { t } = useTranslation()
  const { doclink, topPadding = true } = props
  return (
    <Content>
      <AcmButton
        variant="link"
        component="a"
        href={doclink}
        target="_blank"
        rel="noreferrer"
        isInline
        icon={<ExternalLinkAltIcon />}
        iconPosition="right"
        style={{
          ...(topPadding ? { paddingTop: '15px' } : {}),
          fontSize: '14px',
        }}
      >
        {t('View documentation')}
      </AcmButton>
    </Content>
  )
}
