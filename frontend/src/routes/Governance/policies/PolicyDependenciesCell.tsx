/* Copyright Contributors to the Open Cluster Management project */

import { Flex, FlexItem, Icon, Tooltip } from '@patternfly/react-core'
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  QuestionCircleIcon,
} from '@patternfly/react-icons'
import type { TFunction } from 'i18next'
import { useRef, type ReactNode } from 'react'
import { generatePath, Link } from 'react-router'
import { NavigationPath } from '~/NavigationPath'
import type { Policy } from '~/resources/policy'
import type { DependencySummary } from './policyDependencySummary'

export function getDependencySummaryText(summary: DependencySummary | undefined, t: TFunction): string {
  if (!summary) return t('Dependency status unavailable')
  if (summary.unavailable) return t('Dependency status unavailable')
  if (!summary.notEvaluated && summary.met + summary.notMet + summary.unknown + summary.invalid !== summary.total)
    return t('Dependency status unavailable')
  if (summary.total === 0) return '-'
  if (summary.notEvaluated) return t('{{count}} dependencies · not evaluated', { count: summary.total })

  const parts: string[] = []
  if (summary.invalid > 0) parts.push(t('{{count}} invalid', { count: summary.invalid }))
  if (summary.notMet > 0) parts.push(t('{{count}} not met', { count: summary.notMet }))
  if (summary.met > 0) parts.push(t('{{count}} met', { count: summary.met }))
  if (summary.unknown > 0) parts.push(t('{{count}} unknown', { count: summary.unknown }))
  return parts.length > 0 ? parts.join(', ') : t('Dependency status unavailable')
}

export function DependencyHealthCell({
  summary,
  remediation,
  destination,
  ariaLabel,
  disabledTooltip,
  t,
}: Readonly<{
  summary: DependencySummary | undefined
  remediation?: string
  destination?: string
  ariaLabel?: string
  disabledTooltip?: string
  t: TFunction
}>) {
  const linkRef = useRef<HTMLAnchorElement>(null)
  const text = getDependencySummaryText(summary, t)
  if (text === '-') return <span>-</span>

  let icon: ReactNode = <QuestionCircleIcon />
  let status: 'success' | 'warning' | 'danger' | undefined
  let iconTooltip: string | undefined
  const enforce = remediation?.toLowerCase().includes('enforce') ?? false
  const alertStatus = enforce ? 'danger' : 'warning'
  const alertIcon = enforce ? <ExclamationCircleIcon /> : <ExclamationTriangleIcon />
  const alertTooltip = enforce
    ? t('Enforce policy — dependencies that are not met block remediation.')
    : t('Inform policy — waiting on dependencies.')

  if (summary && !summary.notEvaluated && !summary.unavailable) {
    if (summary.invalid > 0 || summary.notMet > 0) {
      status = alertStatus
      icon = alertIcon
      iconTooltip = alertTooltip
    } else if (summary.unknown === 0) {
      status = 'success'
      icon = <CheckCircleIcon />
    }
  }

  const dependencyIcon = (
    <Icon status={status} aria-hidden="true">
      {icon}
    </Icon>
  )
  const iconWithTooltip = iconTooltip ? (
    <Tooltip content={iconTooltip} trigger="mouseenter">
      {dependencyIcon}
    </Tooltip>
  ) : (
    dependencyIcon
  )

  const content = (
    <Flex display={{ default: 'inlineFlex' }} flexWrap={{ default: 'nowrap' }} spaceItems={{ default: 'spaceItemsSm' }}>
      <FlexItem>{iconWithTooltip}</FlexItem>
      <FlexItem>
        {destination ? (
          <Link ref={linkRef} to={destination} aria-label={ariaLabel}>
            {text}
          </Link>
        ) : (
          text
        )}
      </FlexItem>
    </Flex>
  )

  if (!destination) {
    return disabledTooltip ? (
      <Tooltip content={disabledTooltip}>
        <span className="link-disabled">{content}</span>
      </Tooltip>
    ) : (
      <span>{content}</span>
    )
  }

  return (
    <>
      {content}
      {iconTooltip && <Tooltip content={iconTooltip} trigger="focus" triggerRef={linkRef} />}
    </>
  )
}

export function PolicyDependenciesCell({
  policy,
  summary,
  t,
}: Readonly<{ policy: Policy; summary: DependencySummary | undefined; t: TFunction }>) {
  const summaryText = getDependencySummaryText(summary, t)
  return (
    <DependencyHealthCell
      summary={summary}
      remediation={policy.remediationResult}
      destination={generatePath(NavigationPath.policyDetailsResults, {
        namespace: policy.metadata.namespace!,
        name: policy.metadata.name!,
      })}
      ariaLabel={t('View dependency results for {{policy}}: {{summary}}', {
        policy: policy.metadata.name,
        summary: summaryText,
      })}
      t={t}
    />
  )
}
