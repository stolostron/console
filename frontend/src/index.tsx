/* Copyright Contributors to the Open Cluster Management project */
/* istanbul ignore file */

import '@patternfly/patternfly/patternfly-charts.css'
// Utility classes (pf-v6-u-*). Only needed standalone; the OpenShift console supplies them in plugin mode.
import '@patternfly/patternfly/patternfly-addons.css'
import '@patternfly/react-core/dist/styles/base.css'
import { Fragment, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import 'regenerator-runtime/runtime'
import App from './App'

const container = document.getElementById('root')
const root = createRoot(container!)

root.render(
  <StrictMode>
    <Suspense fallback={<Fragment />}>
      <App />
    </Suspense>
  </StrictMode>
)
