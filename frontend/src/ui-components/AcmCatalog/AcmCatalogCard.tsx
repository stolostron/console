/* Copyright Contributors to the Open Cluster Management project */

import {
  Alert,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Divider,
  Dropdown,
  DropdownItem,
  DropdownList,
  Icon,
  Label,
  LabelGroup,
  MenuToggle,
  Popover,
  Split,
  SplitItem,
} from '@patternfly/react-core'
import { EllipsisVIcon, ExternalLinkAltIcon } from '@patternfly/react-icons'
import { useState } from 'react'
import { useTranslation } from '~/lib/acm-i18next'
import { usesHorizontalFacts } from './catalogCardItemUtils'
import { CatalogItemAction, ICatalogCard } from './catalogTypes'
import { renderHorizontalFactItems } from './renderHorizontalFactItems'
import { renderLegacyCardItems } from './renderLegacyCardItems'

export function AcmCatalogCard({
  card,
  itemActions,
  showSelect = false,
  selected = false,
  onSelect,
}: Readonly<{
  card: ICatalogCard
  itemActions?: CatalogItemAction[]
  showSelect?: boolean
  selected?: boolean
  onSelect?: () => void
}>) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  const disabled = !card.onClick
  const showDropdown = !!itemActions?.length
  const fadedStyle = { opacity: disabled ? 0.5 : undefined }
  const learnMoreLabel = card.learnMoreLabel ?? t('Learn more')

  return (
    <Card
      id={card.id}
      isLarge
      onClick={card.onClick}
      onKeyDown={(event) => {
        if (!disabled && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          card.onClick?.()
        }
      }}
      role={disabled ? undefined : 'button'}
      tabIndex={disabled ? undefined : 0}
      style={{ cursor: disabled ? undefined : 'pointer' }}
    >
      <CardHeader
        actions={
          showSelect || showDropdown
            ? {
                actions: (
                  <>
                    {showDropdown && (
                      <Dropdown
                        isOpen={isOpen}
                        onOpenChange={setIsOpen}
                        popperProps={{ position: 'right' }}
                        toggle={(toggleRef) => (
                          <MenuToggle
                            ref={toggleRef}
                            variant="plain"
                            isExpanded={isOpen}
                            onClick={(event) => {
                              event.stopPropagation()
                              setIsOpen(!isOpen)
                            }}
                          >
                            <EllipsisVIcon />
                          </MenuToggle>
                        )}
                      >
                        <DropdownList>
                          {itemActions?.map((action, index) =>
                            'isSeparator' in action ? (
                              <Divider key={`DropdownList-divider-${index}`} component="li" />
                            ) : (
                              <DropdownItem
                                key={action.label}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  action.onClick(card)
                                  setIsOpen(false)
                                }}
                              >
                                {action.label}
                              </DropdownItem>
                            )
                          )}
                        </DropdownList>
                      </Dropdown>
                    )}
                    {showSelect && (
                      <Checkbox
                        id={`select-${card.id}`}
                        aria-label={card.title}
                        isChecked={selected}
                        onChange={onSelect}
                      />
                    )}
                  </>
                ),
                hasNoOffset: true,
              }
            : undefined
        }
        style={fadedStyle}
      >
        <Split hasGutter style={{ width: '100%' }}>
          <SplitItem isFilled>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              {card.icon && (
                <div
                  style={{
                    display: 'flex',
                    height: 40,
                    width: 40,
                    marginTop: -20,
                    marginBottom: -20,
                    marginRight: 'var(--pf-t--global--spacer--md)',
                    alignItems: 'center',
                  }}
                >
                  <Icon size="xl" className="pf-v6-u-font-size-2xl">
                    {card.icon}
                  </Icon>
                </div>
              )}
              <CardTitle>{card.title}</CardTitle>
            </div>
          </SplitItem>
          {card.badgeList
            ? card.badgeList.map(({ badge, badgeColor }, index) => (
                <SplitItem key={`badgelist-item-${index}`}>
                  <Label color={badgeColor}>{badge}</Label>
                </SplitItem>
              ))
            : card.badge && (
                <SplitItem>
                  {card.badgeTooltip ? (
                    <Popover headerContent={card.badgeTooltipTitle} bodyContent={card.badgeTooltip}>
                      <button type="button" onClick={(event) => event.stopPropagation()} style={{ all: 'unset' }}>
                        <Label color={card.badgeColor}>{card.badge}</Label>
                      </button>
                    </Popover>
                  ) : (
                    <Label color={card.badgeColor}>{card.badge}</Label>
                  )}
                </SplitItem>
              )}
        </Split>
      </CardHeader>
      {card.items && (
        <CardBody style={{ paddingTop: 0, ...fadedStyle }}>
          {usesHorizontalFacts(card.items) ? renderHorizontalFactItems(card.items) : renderLegacyCardItems(card.items)}
        </CardBody>
      )}
      {(card.labels || card.learnMore) && (
        <CardFooter>
          <div style={{ display: 'flex', alignItems: 'end', gap: 'var(--pf-t--global--spacer--md)' }}>
            <div style={{ flexGrow: 1, ...fadedStyle }}>
              {card.labels && (
                <LabelGroup>
                  {card.labels.map(({ label, color }) => (
                    <Label color={color} key={label}>
                      <span style={{ display: 'inline-grid', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {label}
                      </span>
                    </Label>
                  ))}
                </LabelGroup>
              )}
            </div>
            {card.learnMore && (
              <Button
                variant="link"
                component="a"
                href={card.learnMore}
                target="_blank"
                rel="noopener noreferrer"
                icon={<ExternalLinkAltIcon />}
                iconPosition="right"
                isInline
                onClick={(event) => event.stopPropagation()}
              >
                {learnMoreLabel}
              </Button>
            )}
          </div>
        </CardFooter>
      )}
      {card.alertTitle && (
        <Alert title={card.alertTitle} isInline variant={card.alertVariant}>
          {card.alertContent}
        </Alert>
      )}
    </Card>
  )
}
