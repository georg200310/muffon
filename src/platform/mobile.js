const mobileBreakpoint = '(max-width: 767.98px)'

const expandedClassName = 'is-expanded'

let isInitialized = false

function getSidebar () {
  return document.querySelector(
    '.the-sidebar-panel'
  )
}

function isMobileViewport () {
  return window.matchMedia(
    mobileBreakpoint
  ).matches
}

export function collapseMobileSidebar () {
  const sidebar = getSidebar()

  if (!sidebar) { return }

  sidebar
    .classList
    .remove(
      expandedClassName
    )
}

function expandMobileSidebar (
  sidebar
) {
  sidebar
    .classList
    .add(
      expandedClassName
    )
}

function handleDocumentClick (
  event
) {
  if (!isMobileViewport()) { return }

  const sidebar = getSidebar()

  if (!sidebar) { return }

  const isInsideSidebar = sidebar.contains(
    event.target
  )

  if (!isInsideSidebar) {
    collapseMobileSidebar()

    return
  }

  const isExpanded = sidebar
    .classList
    .contains(
      expandedClassName
    )

  if (!isExpanded) {
    event.preventDefault()
    event.stopPropagation()

    expandMobileSidebar(
      sidebar
    )

    return
  }

  setTimeout(
    collapseMobileSidebar,
    300
  )
}

export function setupMobileSidebar () {
  if (isInitialized) { return }

  isInitialized = true

  document.addEventListener(
    'click',
    handleDocumentClick,
    true
  )
}
