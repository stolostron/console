/* Copyright Contributors to the Open Cluster Management project */

import { readdirSync, readFileSync, statSync } from 'fs'
import { join, relative } from 'path'

/**
 * The stylesheets in this directory are pulled into the Applications route chunk, so they are injected
 * into the document the first time a user navigates to Applications and stay there for the rest of the
 * session. A rule whose selector only mentions shared PatternFly classes therefore restyles every other
 * page in the console once Applications has been visited -- an unscoped `.pf-v6-c-drawer__body` rule
 * collapsed the cluster import command card that way (ACM-52090).
 *
 * Every such rule must be anchored to a class or id this repository owns, so that it cannot apply
 * outside the Applications section. Most are keyed on `applications-style-scope`, which
 * `useApplicationsStyleScope` puts on the document root while an Applications route is mounted.
 */
const TOPOLOGY_STYLE_DIR = __dirname

/**
 * PatternFly component, layout, utility, modifier and theme classes. They appear throughout the console,
 * so a selector built only from these cannot keep a rule inside the Applications section. Topology
 * classes (`pf-topology-*`) are excluded on purpose: only the topology view renders them.
 */
const SHARED_PATTERNFLY_CLASS = /^pf-(v\d+-)?(c|l|u|m|theme)[-_]/

function collectStylesheets(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = join(dir, entry)
    if (statSync(fullPath).isDirectory()) {
      return collectStylesheets(fullPath)
    }
    return entry.endsWith('.css') ? [fullPath] : []
  })
}

/** Split a selector list on its top-level commas, leaving commas inside `:is()`/`:where()` alone. */
function splitSelectorList(prelude: string): string[] {
  const selectors: string[] = []
  let depth = 0
  let current = ''
  for (const character of prelude) {
    if (character === '(') depth++
    if (character === ')') depth--
    if (character === ',' && depth === 0) {
      selectors.push(current)
      current = ''
    } else {
      current += character
    }
  }
  return [...selectors, current]
}

/** Every selector in the stylesheet, with comments, declaration blocks and at-rule preludes removed. */
function extractSelectors(css: string): string[] {
  const preludes = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g) ?? []
  return preludes
    .flatMap(splitSelectorList)
    .map((selector) => selector.replace(/\s+/g, ' ').trim())
    .filter((selector) => selector.length > 0 && !selector.startsWith('@'))
}

/** Class and id names referenced by a selector, including `[class='name']` attribute selectors. */
function selectorNames(selector: string): string[] {
  const names = (selector.match(/[.#][A-Za-z0-9_-]+/g) ?? []).map((name) => name.slice(1))
  const attributes = (selector.match(/\[class\s*[~|^$*]?=\s*['"]([^'"]+)['"]\]/g) ?? []).flatMap((attribute) =>
    attribute.match(/['"]([^'"]+)['"]/)![1].split(/\s+/)
  )
  return [...names, ...attributes]
}

/** True when the selector is anchored to a class or id this repository owns. */
function isScopedToOwnMarkup(selector: string): boolean {
  return selectorNames(selector).some((name) => !SHARED_PATTERNFLY_CLASS.test(name))
}

describe('Application topology stylesheets', () => {
  const stylesheets = collectStylesheets(TOPOLOGY_STYLE_DIR)

  it('finds the topology stylesheets', () => {
    expect(stylesheets.length).toBeGreaterThan(0)
  })

  it.each(stylesheets.map((file) => [relative(TOPOLOGY_STYLE_DIR, file), file]))(
    '%s keeps every PatternFly override anchored to markup this repository owns',
    (_name, file) => {
      const unscoped = extractSelectors(readFileSync(file, 'utf8')).filter(
        (selector) => selector.includes('pf-') && !isScopedToOwnMarkup(selector)
      )

      expect(unscoped).toEqual([])
    }
  )
})
