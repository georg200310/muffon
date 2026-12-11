import {
  connectRouter,
  createMainProcess,
  setDeepLink
} from './mainProcess.js'
import {
  collapseMobileSidebar,
  setupMobileSidebar
} from './mobile.js'
import {
  addBackButtonListener,
  addUrlOpenListener,
  exitApp,
  getLaunchUrl,
  isNative
} from './native.js'

if (
  typeof window !==
    'undefined'
) {
  document
    .documentElement
    .classList.add(
      isNative
        ? 'platform-android'
        : 'platform-web'
    )

  if (!window.mainProcess) {
    window.mainProcess = createMainProcess()
  }
}

function formatDeepLinkPath (
  url
) {
  if (!url) { return null }

  const separatorIndex = url.indexOf(
    '://'
  )

  const rawPath = (
    separatorIndex === -1
      ? url
      : url.slice(
        separatorIndex + 3
      )
  )

  return rawPath.replace(
    /^\/+/,
    ''
  )
}

export function setupPlatform (
  router
) {
  connectRouter(
    router
  )

  setupMobileSidebar()

  router.afterEach(
    collapseMobileSidebar
  )

  addBackButtonListener(
    function () {
      const historyState = (
        window.history.state ||
          {}
      )

      if (!historyState.back) {
        exitApp()

        return
      }

      router.back()
    }
  )

  addUrlOpenListener(
    function (
      url
    ) {
      const path = formatDeepLinkPath(
        url
      )

      if (path) {
        setDeepLink(
          path
        )
      }
    }
  )

  getLaunchUrl().then(
    function (
      url
    ) {
      const path = formatDeepLinkPath(
        url
      )

      if (path) {
        setDeepLink(
          path
        )
      }
    }
  )
}
