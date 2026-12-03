/* Copyright Contributors to the Open Cluster Management project */

import { ReactNode } from 'react'
import './ApplicationsStyleScope.css'

/**
 * Class marking the Applications section, used to scope the PatternFly overrides that the topology
 * stylesheets declare.
 *
 * Those overrides target shared PatternFly classes -- `.pf-v6-c-drawer__body`, `.pf-v6-c-toolbar` --
 * on elements spread across the page: the details drawer panel is a sibling of the topology view,
 * and the toolbars belong to four different components. They are written as broad rules on purpose.
 *
 * The stylesheets ship in the Applications route chunk, so before this scope existed they were
 * injected on the first visit to Applications and then applied to every page in the console for the
 * rest of the session, which collapsed the cluster import command card (ACM-52090). They also
 * reached the OpenShift console's own masthead and drawer, which they were never meant to style.
 */
export const APPLICATIONS_STYLE_SCOPE = 'applications-style-scope'

/**
 * Wraps the Applications routes so the topology stylesheets can be scoped to them with a descendant
 * selector. The wrapper is `display: contents`, so it adds no box and cannot affect layout.
 */
export default function ApplicationsStyleScope({ children }: Readonly<{ children: ReactNode }>) {
  return <div className={APPLICATIONS_STYLE_SCOPE}>{children}</div>
}
