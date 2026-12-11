import schema from '../../electron/plugins/electronStore/schema.js'

const storageKey = 'muffon.store'

function cloneValue (
  value
) {
  if (value === undefined) {
    return null
  }

  return structuredClone(
    value
  )
}

function getDefinitionDefault (
  definition
) {
  if (
    Object.hasOwn(
      definition,
      'default'
    )
  ) {
    return definition.default
  }

  if (definition.anyOf) {
    return getDefinitionDefault(
      definition.anyOf[0]
    )
  }

  return null
}

export function getDefaults () {
  const defaults = {}

  Object.keys(
    schema
  ).forEach(
    function (
      key
    ) {
      defaults[key] = cloneValue(
        getDefinitionDefault(
          schema[key]
        )
      )
    }
  )

  return defaults
}

function getSavedData () {
  try {
    const string = localStorage.getItem(
      storageKey
    )

    return (
      string
        ? JSON.parse(
          string
        )
        : {}
    )
  } catch {
    return {}
  }
}

export function load () {
  const defaults = getDefaults()

  const savedData = getSavedData()

  return {
    ...defaults,
    ...savedData
  }
}

let pendingData = null
let isSavePending = false

function flush () {
  if (!isSavePending) {
    return
  }

  isSavePending = false

  const string = JSON.stringify(
    pendingData
  )

  pendingData = null

  try {
    localStorage.setItem(
      storageKey,
      string
    )
  } catch (error) {
    console.error(
      error
    )
  }
}

export function save (
  data
) {
  pendingData = data

  if (isSavePending) {
    return
  }

  isSavePending = true

  setTimeout(
    flush,
    150
  )
}

if (
  typeof window !==
    'undefined'
) {
  window.addEventListener(
    'pagehide',
    flush
  )

  document.addEventListener(
    'visibilitychange',
    function () {
      if (
        document.visibilityState ===
          'hidden'
      ) {
        flush()
      }
    }
  )
}
