/* Copyright Contributors to the Open Cluster Management project */

import { Matcher, render, screen, SelectorMatcherOptions, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { ResourceLabels } from './ResourceLabels'
import { clickElement } from '~/lib/test-util'

const t = i18next.t.bind(i18next)

// Custom matcher function for text that are separated in multiple elements
function getByTextMultiElement(
  label: string,
  value: string,
  getByText: (id: Matcher, options?: SelectorMatcherOptions | undefined) => HTMLElement
) {
  return getByText((content, node) => {
    const foundLabel = content === label
    const foundNodeSiblingWithValue = node?.nextSibling ? node.nextSibling.textContent === value : false
    return foundLabel && foundNodeSiblingWithValue
  })
}

describe('ResourceLabels', () => {
  const appRepos: any[] = [
    { gitPath: 'helloworld', pathName: 'https://git.example/repo', targetRevision: 'main', type: 'git' },
    { chart: 'redis', pathName: 'https://helm.example/repo', targetRevision: '1.0.0', type: 'helmrepo' },
  ]

  it('renders Git and Helm source attributes for supported applications', async () => {
    const { getByText } = render(<ResourceLabels appRepos={appRepos} translation={t} />)

    expect(getByText('Git')).toBeTruthy()
    expect(getByText('Helm')).toBeTruthy()
    await clickElement(screen.getByText('Git'))
    await waitFor(() => expect(screen.getByText('https://git.example/repo')).toBeTruthy())
    expect(getByTextMultiElement('Path:', 'helloworld', getByText)).toBeTruthy()
    expect(getByTextMultiElement('Revision:', 'main', getByText)).toBeTruthy()
    await clickElement(screen.getByText('Helm'))
    await waitFor(() => expect(screen.getByText('https://helm.example/repo')).toBeTruthy())
    expect(getByTextMultiElement('Chart name:', 'redis', getByText)).toBeTruthy()
    expect(getByTextMultiElement('Revision:', '1.0.0', getByText)).toBeTruthy()
  })

  it('groups multiple source repositories by type', () => {
    const { getByText } = render(
      <ResourceLabels
        appRepos={[
          ...appRepos,
          { gitPath: 'backend', pathName: 'https://git.example/backend', targetRevision: 'main', type: 'git' },
        ]}
        translation={t}
      />
    )

    expect(getByText('Git (2)')).toBeTruthy()
    expect(getByText('Helm')).toBeTruthy()
  })
})
