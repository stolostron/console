/* Copyright Contributors to the Open Cluster Management project */

import { fireEvent, render, screen } from '@testing-library/react'
import { AcmCatalogCard } from './AcmCatalogCard'
import { CatalogCardItemType } from './catalogTypes'

test('renders card details, labels, and alerts', () => {
  render(
    <AcmCatalogCard
      card={{
        id: 'aws',
        title: 'Amazon Web Services',
        badge: 'Recommended',
        labels: [{ label: 'Saved credentials' }],
        items: [
          { type: CatalogCardItemType.Description, description: 'Create on AWS' },
          { type: CatalogCardItemType.List, title: 'Features', items: [{ text: 'Hosted control plane' }] },
        ],
        alertTitle: 'Release images unavailable',
        alertContent: 'Add an image set',
        alertVariant: 'info',
        onClick: jest.fn(),
      }}
    />
  )

  expect(screen.getByText('Amazon Web Services')).toBeInTheDocument()
  expect(screen.getByText('Recommended')).toBeInTheDocument()
  expect(screen.getByText('Saved credentials')).toBeInTheDocument()
  expect(screen.getByText('Create on AWS')).toBeInTheDocument()
  expect(screen.getByText('Hosted control plane')).toBeInTheDocument()
  expect(screen.getByText('Release images unavailable')).toBeInTheDocument()
  expect(screen.getByText('Add an image set')).toBeInTheDocument()
})

test('activates an actionable card with pointer, Enter, and Space', () => {
  const onCardClick = jest.fn()
  render(<AcmCatalogCard card={{ id: 'aws', title: 'Amazon Web Services', onClick: onCardClick }} />)

  const card = screen.getByRole('button', { name: 'Amazon Web Services' })
  expect(card).toHaveAttribute('tabindex', '0')

  fireEvent.click(card)
  card.focus()
  fireEvent.keyDown(card, { key: 'Enter' })
  fireEvent.keyDown(card, { key: ' ' })

  expect(onCardClick).toHaveBeenCalledTimes(3)
})

test('does not make an inactive card a keyboard action', () => {
  render(<AcmCatalogCard card={{ id: 'aws', title: 'Amazon Web Services' }} />)

  const card = screen.getByText('Amazon Web Services').closest('#aws')
  expect(card).not.toHaveAttribute('role', 'button')
  expect(card).not.toHaveAttribute('tabindex')
})

test('does not activate the card when a nested control receives a key', () => {
  const onCardClick = jest.fn()
  render(
    <AcmCatalogCard
      card={{ id: 'aws', title: 'Amazon Web Services', learnMore: 'https://example.com', onClick: onCardClick }}
    />
  )

  const learnMore = screen.getByRole('link', { name: 'Learn more' })
  fireEvent.keyDown(learnMore, { key: 'Enter' })
  fireEvent.keyDown(learnMore, { key: ' ' })

  expect(onCardClick).not.toHaveBeenCalled()
})

test('renders Learn more as an external link without selecting the card', () => {
  const onCardClick = jest.fn()
  render(
    <AcmCatalogCard
      card={{ id: 'aws', title: 'Amazon Web Services', learnMore: 'https://example.com', onClick: onCardClick }}
    />
  )

  const learnMore = screen.getByRole('link', { name: 'Learn more' })
  expect(learnMore).toHaveAttribute('href', 'https://example.com')
  expect(learnMore).toHaveAttribute('target', '_blank')
  expect(learnMore).toHaveAttribute('rel', 'noopener noreferrer')

  fireEvent.click(learnMore)

  expect(onCardClick).not.toHaveBeenCalled()
})

test('uses an optional custom learn-more label', () => {
  render(
    <AcmCatalogCard
      card={{
        id: 'aws',
        title: 'Amazon Web Services',
        learnMore: 'https://example.com',
        learnMoreLabel: 'Learn more about Standalone',
        onClick: jest.fn(),
      }}
    />
  )

  expect(screen.getByRole('link', { name: 'Learn more about Standalone' })).toHaveAttribute(
    'href',
    'https://example.com'
  )
})

test('renders consecutive horizontal facts as plain text separated by dividers', () => {
  const { container } = render(
    <AcmCatalogCard
      card={{
        id: 'standalone',
        title: 'Standalone',
        items: [
          {
            type: CatalogCardItemType.Description,
            description: 'Run a full OpenShift cluster with a dedicated control plane on virtual machines.',
          },
          {
            type: CatalogCardItemType.List,
            title: 'Choose when',
            horizontal: true,
            items: [{ text: 'You need a dedicated control plane and manage the cluster from within it.' }],
          },
          {
            type: CatalogCardItemType.List,
            title: 'Control plane',
            horizontal: true,
            items: [{ text: 'One or three virtual machines.' }],
          },
          {
            type: CatalogCardItemType.List,
            title: 'Worker nodes',
            horizontal: true,
            items: [{ text: 'Optional virtual machines.' }],
          },
        ],
        onClick: jest.fn(),
      }}
    />
  )

  expect(screen.getByText('Choose when')).toBeInTheDocument()
  expect(screen.getByText('One or three virtual machines.')).toBeInTheDocument()
  expect(screen.getByText('Optional virtual machines.')).toBeInTheDocument()

  const horizontalLists = container.querySelectorAll('.pf-v6-c-description-list.pf-m-horizontal')
  expect(horizontalLists).toHaveLength(3)
  expect(container.querySelectorAll('.pf-v6-c-divider')).toHaveLength(3)
  expect(container.querySelectorAll('.pf-v6-c-list')).toHaveLength(0)
})
