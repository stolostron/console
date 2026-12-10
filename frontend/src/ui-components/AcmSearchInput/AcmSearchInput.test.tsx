/* Copyright Contributors to the Open Cluster Management project */
import { useState } from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { MenuToggle, Select, SelectOption, SelectList } from '@patternfly/react-core'
import { AcmSearchInput, SearchableColumn, SearchConstraint, SearchOperator } from '../AcmSearchInput'
import { axe } from 'jest-axe'
import { clickElement } from '~/lib/test-util'

describe('AcmSearchInput', () => {
  const columns: SearchableColumn[] = [
    { columnId: 'name', availableOperators: [SearchOperator.Equals] },
    { columnId: 'namespace', availableOperators: [SearchOperator.Equals] },
    {
      columnId: 'distribution',
      columnDisplayName: 'distribution',
      availableOperators: [
        SearchOperator.Equals,
        SearchOperator.GreaterThan,
        SearchOperator.LessThan,
        SearchOperator.GreaterThanOrEqualTo,
        SearchOperator.LessThanOrEqualTo,
        SearchOperator.NotEquals,
      ],
    },
  ]

  const AcmSearchInputComponent = () => {
    const [pendingConstraints, setPendingConstraints] = useState<SearchConstraint[]>([
      { operator: undefined, value: '', columnId: '' },
    ])
    return (
      <AcmSearchInput
        useAdvancedSearchPopper
        canAddConstraints
        setActiveConstraints={() => {}}
        pendingConstraints={pendingConstraints}
        setPendingConstraints={setPendingConstraints}
        searchableColumns={columns}
      />
    )
  }

  test('renders', () => {
    const { getByLabelText } = render(<AcmSearchInputComponent />)
    expect(getByLabelText('Open advanced search')).toBeInTheDocument()
  })

  test('popper renders', async () => {
    const { getByLabelText, getByText } = render(<AcmSearchInputComponent />)
    expect(getByLabelText('Open advanced search')).toBeInTheDocument()
    await clickElement(getByLabelText('Open advanced search'))
    await clickElement(getByText('Fuzzy search'))
  })

  test('can add search constraints', async () => {
    const { getByLabelText, getByText, getAllByText } = render(<AcmSearchInputComponent />)
    expect(getByLabelText('Open advanced search')).toBeInTheDocument()
    await clickElement(getByLabelText('Open advanced search'))
    expect(getByText('Add a search constraint')).toBeInTheDocument()
    await clickElement(getByText('Add a search constraint'))
    expect(getAllByText('Column')).toHaveLength(2)
  })

  test('can add search constraint with operator', async () => {
    const { getByLabelText, getByText, getAllByText } = render(<AcmSearchInputComponent />)
    expect(getByLabelText('Open advanced search')).toBeInTheDocument()
    await clickElement(getByLabelText('Open advanced search'))
    expect(getAllByText('Column')).toHaveLength(1)

    await clickElement(getByText('Select a column'))
    await clickElement(getByText('distribution'))

    await clickElement(getByText('Select an operator'))
    expect(getByText('=')).toBeInTheDocument()
    expect(getByText('!=')).toBeInTheDocument()
    expect(getByText('>')).toBeInTheDocument()
    expect(getByText('<')).toBeInTheDocument()
    expect(getByText('>=')).toBeInTheDocument()
    expect(getByText('<=')).toBeInTheDocument()
  })

  /* AcmSearchInput rendered alongside a PatternFly Select, mirroring how the table
     Filter menu and search input sit together in the AcmTable toolbar (ACM-52884) */
  const AcmSearchInputWithFilterMenu = () => {
    const [pendingConstraints, setPendingConstraints] = useState<SearchConstraint[]>([
      { operator: undefined, value: '', columnId: '' },
    ])
    const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false)
    return (
      <>
        <Select
          aria-label="search-input-test-filter-menu"
          isOpen={isFilterMenuOpen}
          onOpenChange={setIsFilterMenuOpen}
          toggle={(toggleRef) => (
            <MenuToggle
              ref={toggleRef}
              onClick={() => setIsFilterMenuOpen(!isFilterMenuOpen)}
              isExpanded={isFilterMenuOpen}
            >
              Test filter menu
            </MenuToggle>
          )}
        >
          <SelectList>
            <SelectOption value="test-filter-option">Test filter option</SelectOption>
          </SelectList>
        </Select>
        <AcmSearchInput
          useAdvancedSearchPopper
          canAddConstraints
          setActiveConstraints={() => {}}
          pendingConstraints={pendingConstraints}
          setPendingConstraints={setPendingConstraints}
          searchableColumns={columns}
          fuzzySearchValue="abc"
          resultsCount="5 / 5"
        />
      </>
    )
  }

  test('opening the fuzzy search menu closes an already open popover such as the table filter menu', async () => {
    const { getByLabelText, getByRole, getByText, queryByText } = render(<AcmSearchInputWithFilterMenu />)

    // Open the filter menu, simulating the table Filter dropdown
    await clickElement(getByRole('button', { name: 'Test filter menu' }))
    expect(getByText('Test filter option')).toBeInTheDocument()

    // Open the fuzzy search menu while the filter menu is still open
    await clickElement(getByLabelText('Open advanced search'))

    // The filter menu must close so only one toolbar popover is visible at a time
    await waitFor(() => expect(queryByText('Test filter option')).not.toBeInTheDocument())
    // The fuzzy search popper must remain open
    expect(getByLabelText('Fuzzy search')).toBeInTheDocument()
  })

  test('clicking inside the search widget keeps the fuzzy search menu open', async () => {
    const { getByLabelText, getByText, queryByLabelText } = render(<AcmSearchInputWithFilterMenu />)

    await clickElement(getByLabelText('Open advanced search'))
    expect(getByLabelText('Fuzzy search')).toBeInTheDocument()

    // Click a part of the search widget outside the text input and outside the popper pane,
    // e.g. the results-count utility. The whole search widget counts as inside, so the
    // fuzzy search menu must stay open (it also must not immediately self-close on toggle).
    await clickElement(getByText('5 / 5'))
    // flush any pending outside-click state updates
    await act(async () => {})

    expect(getByLabelText('Fuzzy search')).toBeInTheDocument()

    // Clicking genuinely outside the search widget must still close the menu
    await clickElement(document.body)
    await waitFor(() => expect(queryByLabelText('Fuzzy search')).not.toBeInTheDocument())
  })

  test('has zero accessibility defects', async () => {
    const { container } = render(<AcmSearchInputComponent />)
    expect(await axe(container)).toHaveNoViolations()
  })
})
