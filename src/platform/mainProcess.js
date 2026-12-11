import sanitizeHtml from 'sanitize-html'
import {
  getDefaults,
  load as loadSettings,
  save as saveSettings
} from './settings.js'
import {
  get as getFile,
  put as putFile,
  remove as removeFile
} from './files.js'
import {
  parseAudioFile
} from './audioMetadata.js'
import {
  exitApp,
  isNative,
  openExternalUrl
} from './native.js'

const encoder = new TextEncoder()

const audioFolder = 'audio'
const backgroundFolder = 'background'

const handlers = new Map()

const importedFiles = new Map()

const defaults = getDefaults()

let settingsData = null

let router = null

let deepLinkPath = null

function getData () {
  if (!settingsData) {
    settingsData = loadSettings()
  }

  return settingsData
}

function getTabId () {
  return (
    getData()['layout.activeTabId'] ||
      null
  )
}

function getTabs () {
  return (
    getData()['layout.tabs'] ||
      []
  )
}

function setKey (
  key,
  value,
  {
    isSave = true
  } = {}
) {
  getData()[key] = value

  if (isSave) {
    saveSettings(
      getData()
    )
  }
}

function emit (
  command,
  data
) {
  const commandHandlers = handlers.get(
    command
  )

  if (!commandHandlers) { return }

  commandHandlers.forEach(
    function (
      handler
    ) {
      try {
        handler(
          {
            command
          },
          data
        )
      } catch (error) {
        console.error(
          error
        )
      }
    }
  )
}

function generateId () {
  return crypto.randomUUID()
}

function getRandomHex (
  bytesCount
) {
  const bytes = crypto.getRandomValues(
    new Uint8Array(
      bytesCount
    )
  )

  return [
    ...bytes
  ]
    .map(
      function (
        byte
      ) {
        return byte
          .toString(
            16
          )
          .padStart(
            2,
            '0'
          )
      }
    )
    .join(
      ''
    )
}

function getAudioFilePath (
  fileName
) {
  return `${audioFolder}/${fileName}`
}

function getBackgroundImagePath (
  imageId
) {
  return `${backgroundFolder}/${imageId}`
}

async function importCryptoKey (
  key,
  {
    usages
  }
) {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(
      key
    ),
    {
      name: 'AES-CBC'
    },
    false,
    usages
  )
}

async function encryptBlob (
  blob
) {
  const key = getRandomHex(
    16
  )

  const iv = getRandomHex(
    8
  )

  const cryptoKey = await importCryptoKey(
    key,
    {
      usages: [
        'encrypt'
      ]
    }
  )

  const data = await crypto.subtle.encrypt(
    {
      name: 'AES-CBC',
      iv: encoder.encode(
        iv
      )
    },
    cryptoKey,
    await blob.arrayBuffer()
  )

  return {
    key,
    iv,
    data
  }
}

function decryptBuffer (
  buffer,
  key,
  iv
) {
  return importCryptoKey(
    key,
    {
      usages: [
        'decrypt'
      ]
    }
  ).then(
    function (
      cryptoKey
    ) {
      return crypto.subtle.decrypt(
        {
          name: 'AES-CBC',
          iv: encoder.encode(
            iv
          )
        },
        cryptoKey,
        buffer
      )
    }
  )
}

async function getStoredFile (
  filePath
) {
  if (typeof filePath !== 'string') {
    return null
  }

  const record = await getFile(
    filePath
  )

  return record || null
}

function dataUrlToBlob (
  dataUrl
) {
  const [
    header,
    base64String
  ] = dataUrl.split(
    ','
  )

  const mimeType = (
    header
      .match(
        /data:([^;]+)/
      )?.[1] ||
      'image/jpeg'
  )

  const binaryString = atob(
    base64String
  )

  const bytes = new Uint8Array(
    binaryString.length
  )

  for (
    let index = 0;
    index < binaryString.length;
    index++
  ) {
    bytes[index] =
      binaryString.charCodeAt(
        index
      )
  }

  return new Blob(
    [
      bytes
    ],
    {
      type: mimeType
    }
  )
}

async function urlToBlob (
  url
) {
  if (url.startsWith(
    'data:'
  )) {
    return dataUrlToBlob(
      url
    )
  }

  const response = await fetch(
    url
  )

  if (!response.ok) {
    throw new Error(
      `Audio download failed with status ${response.status}`
    )
  }

  return response.blob()
}

function getCurrentTime () {
  return new Date()
    .toISOString()
}

function formatSystemTheme () {
  const isDarkMode = window.matchMedia(
    '(prefers-color-scheme: dark)'
  ).matches

  return {
    isDarkMode
  }
}

function findTab (
  tabId
) {
  return getTabs().find(
    function (
      tabData
    ) {
      return (
        tabData.uuid === tabId
      )
    }
  )
}

function addTab (
  data
) {
  const tabData = data

  const isTabPresent = findTab(
    tabData.uuid
  )

  if (!isTabPresent) {
    setKey(
      'layout.tabs',
      [
        ...getTabs(),
        tabData
      ]
    )
  }

  emit(
    'add-tab',
    tabData
  )
}

function setActiveTab (
  tabId
) {
  const isTabSwitch = (
    tabId !== getTabId()
  )

  const tabData = findTab(
    tabId
  )

  setKey(
    'layout.activeTabId',
    tabId
  )

  emit(
    'set-active-tab',
    tabId
  )

  if (!router) { return }

  const isRootPage = (
    router.currentRoute.value.path ===
      '/'
  )

  const isNavigationNeeded = (
    (isTabSwitch || isRootPage) &&
      tabData?.path &&
      router.currentRoute.value.fullPath !== tabData.path
  )

  if (!isNavigationNeeded) { return }

  if (isRootPage) {
    router.replace(
      tabData.path
    )
  } else {
    router.push(
      tabData.path
    )
  }
}

function updateTab (
  {
    tabId,
    ...data
  }
) {
  const tabs = [
    ...getTabs()
  ]

  const tabData = tabs.find(
    function (
      itemData
    ) {
      return (
        itemData.uuid === tabId
      )
    }
  )

  if (!tabData) { return }

  Object.assign(
    tabData,
    data
  )

  setKey(
    'layout.tabs',
    tabs
  )

  emit(
    'update-tab',
    {
      tabId,
      data
    }
  )
}

function deleteTab (
  tabId
) {
  const tabs = getTabs().filter(
    function (
      tabData
    ) {
      return (
        tabData.uuid !== tabId
      )
    }
  )

  setKey(
    'layout.tabs',
    tabs
  )

  emit(
    'delete-tab',
    tabId
  )

  if (tabId === getTabId()) {
    const nextTabData = tabs[0]

    if (nextTabData) {
      setActiveTab(
        nextTabData.uuid
      )
    } else {
      setKey(
        'layout.activeTabId',
        null
      )
    }
  }
}

const commands = {
  'set-title': function (
    value
  ) {
    document.title = (
      value ||
        'muffon'
    )
  },
  'set-tray-tooltip': function () {
  },
  'toggle-tray': function () {
  },
  'set-language': function () {
  },
  'check-native-theme': function () {
    return formatSystemTheme()
  },
  'check-if-is-development': function () {
    return false
  },
  'get-system-name': function () {
    return (
      isNative
        ? 'android'
        : 'web'
    )
  },
  'clear-cache': async function () {
    if (
      typeof caches ===
        'undefined'
    ) {
      return true
    }

    const cacheNames = await caches.keys()

    await Promise.all(
      cacheNames.map(
        function (
          cacheName
        ) {
          return caches.delete(
            cacheName
          )
        }
      )
    )

    return true
  },
  logout: function () {
    emit(
      'logout'
    )
  },
  'account-delete': function () {
    emit(
      'account-delete'
    )
  },
  navigate: function (
    value
  ) {
    emit(
      'navigate',
      JSON.parse(
        value
      )
    )
  },
  'call-open-deep-link': function () {
    if (!deepLinkPath) { return }

    emit(
      'open-deep-link',
      {
        path: deepLinkPath
      }
    )
  },
  'get-settings': function () {
    return {
      ...getData(),
      'layout.tabId': getTabId()
    }
  },
  'get-settings-key': function (
    key
  ) {
    if (key === 'layout.tabId') {
      return getTabId()
    }

    const value = getData()[key]

    return (
      value === undefined
        ? defaults[key]
        : value
    )
  },
  'add-settings-key-value': function (
    {
      key,
      value
    }
  ) {
    const valueFormatted = JSON.parse(
      value
    )

    const oldValue = getData()[key]

    const newValue = [
      ...(Array.isArray(
        oldValue
      )
        ? oldValue
        : []),
      valueFormatted
    ]

    setKey(
      key,
      newValue
    )

    return newValue
  },
  'delete-settings-key-value': function (
    {
      key,
      valueId
    }
  ) {
    const oldValue = getData()[key]

    const newValue = (
      Array.isArray(
        oldValue
      )
        ? oldValue
        : []
    ).filter(
      function (
        itemData
      ) {
        return (
          itemData.uuid !== valueId
        )
      }
    )

    setKey(
      key,
      newValue
    )

    return newValue
  },
  'call-update-store': function (
    value,
    {
      isSave = true
    } = {}
  ) {
    const data = JSON.parse(
      value
    )

    Object.entries(
      data
    ).forEach(
      function (
        [
          key,
          keyValue
        ]
      ) {
        setKey(
          key,
          keyValue,
          {
            isSave: false
          }
        )
      }
    )

    if (isSave) {
      saveSettings(
        getData()
      )
    }

    emit(
      'update-store',
      data
    )
  },
  'add-tab': function (
    value
  ) {
    addTab(
      JSON.parse(
        value
      )
    )
  },
  'set-active-tab': function (
    tabId
  ) {
    setActiveTab(
      tabId
    )
  },
  'update-tab': function (
    value
  ) {
    updateTab(
      value
    )
  },
  'delete-tab': function (
    tabId
  ) {
    deleteTab(
      tabId
    )
  },
  'clear-tabs': function () {
  },
  'create-background-image': async function (
    {
      imageData
    }
  ) {
    const imageId = generateId()

    const imagePath = getBackgroundImagePath(
      imageId
    )

    const blob = await urlToBlob(
      imageData
    )

    await putFile(
      imagePath,
      blob
    )

    emit(
      'create-background-image',
      {
        id: imageId,
        path: imagePath
      }
    )
  },
  'change-background-image': function (
    {
      imageId,
      imagePath
    }
  ) {
    emit(
      'change-background-image',
      {
        imageId,
        imagePath
      }
    )
  },
  'reset-background-image': function () {
    emit(
      'reset-background-image'
    )
  },
  'delete-background-image': async function (
    {
      imageId
    }
  ) {
    await removeFile(
      getBackgroundImagePath(
        imageId
      )
    )

    emit(
      'delete-background-image',
      {
        imageId
      }
    )
  },
  'connect-discord': function () {
    emit(
      'discord-disconnected'
    )
  },
  'disconnect-discord': function () {
    emit(
      'discord-disconnected'
    )
  },
  'set-discord-activity': function () {
  },
  'reset-discord-activity': function () {
  },
  'save-audio-file': async function (
    {
      trackData
    }
  ) {
    const trackDataFormatted = JSON.parse(
      trackData
    )

    const audioLink = trackDataFormatted
      .audio
      ?.link

    if (!audioLink) {
      throw new Error(
        'Audio link is missing'
      )
    }

    const fileName = generateId()

    let localAudio = null

    try {
      const blob = await urlToBlob(
        audioLink
      )

      const {
        key,
        iv,
        data
      } = await encryptBlob(
        blob
      )

      const filePath = getAudioFilePath(
        fileName
      )

      await putFile(
        filePath,
        new Blob(
          [
            data
          ],
          {
            type: 'application/octet-stream'
          }
        )
      )

      localAudio = {
        path: filePath,
        key,
        iv
      }
    } catch (error) {
      // The remote server may refuse the download (CORS).
      // Then the track is saved without a local copy and plays from its link.
      console.warn(
        'Audio file is not stored, the track uses its link',
        error
      )
    }

    if (localAudio) {
      delete trackDataFormatted.audio.link

      trackDataFormatted.audio.local = localAudio
    }

    trackDataFormatted.uuid = fileName

    trackDataFormatted.created = getCurrentTime()

    return trackDataFormatted
  },
  'delete-audio-file': function (
    {
      fileName
    }
  ) {
    return removeFile(
      getAudioFilePath(
        fileName
      )
    )
  },
  'read-audio-file-metadata': async function (
    {
      filePath
    }
  ) {
    const file = importedFiles.get(
      filePath
    )

    if (!file) {
      throw new Error(
        'File is not available'
      )
    }

    return parseAudioFile(
      file,
      file.name
    )
  },
  'read-audio-file-cover': function (
    {
      imageData
    }
  ) {
    const picture = (
      Array.isArray(
        imageData
      )
        ? imageData[0]
        : imageData
    )

    if (!picture) { return null }

    return {
      format: (
        picture.format ||
          'image/jpeg'
      ),
      data: picture.data
    }
  },
  'read-file': async function (
    {
      filePath
    }
  ) {
    const record = await getStoredFile(
      filePath
    )

    if (!record) { return null }

    return record.blob.arrayBuffer()
  },
  'read-file-details': async function (
    {
      filePath
    }
  ) {
    const importedFile = importedFiles.get(
      filePath
    )

    if (importedFile) {
      importedFiles.delete(
        filePath
      )

      return {
        birthtimeMs: importedFile.lastModified
      }
    }

    const record = await getStoredFile(
      filePath
    )

    if (!record) { return null }

    return {
      birthtimeMs: record.created
    }
  },
  'decrypt-file': async function (
    {
      filePath,
      key,
      iv
    }
  ) {
    const record = await getStoredFile(
      filePath
    )

    if (!record) {
      throw new Error(
        'File is not found'
      )
    }

    return decryptBuffer(
      await record.blob.arrayBuffer(),
      key,
      iv
    )
  },
  'read-remote-audio-file-metadata': function () {
    throw new Error(
      'Remote audio metadata is not supported'
    )
  },
  'call-quit': function () {
    emit(
      'quit-called'
    )
  },
  quit: function () {
    exitApp()
  }
}

function sanitizeString (
  string
) {
  return sanitizeHtml(
    String(
      string ??
        ''
    ),
    {
      disallowedTagsMode: 'recursiveEscape'
    }
  )
}

function getFilePath (
  file
) {
  if (!file) { return null }

  const filePath = (
    file.name ||
      `import/${generateId()}`
  )

  importedFiles.set(
    filePath,
    file
  )

  return filePath
}

function sendCommand (
  command,
  value
) {
  const commandHandler = commands[command]

  if (!commandHandler) {
    console.warn(
      `Unknown command: ${command}`
    )

    return
  }

  try {
    const result = commandHandler(
      value
    )

    if (
      result &&
        typeof result.catch ===
          'function'
    ) {
      result.catch(
        function (
          error
        ) {
          console.error(
            error
          )
        }
      )
    }
  } catch (error) {
    console.error(
      error
    )
  }
}

function sendAsyncCommand (
  command,
  ...args
) {
  return Promise.resolve().then(
    function () {
      const commandHandler = commands[command]

      if (!commandHandler) {
        console.warn(
          `Unknown command: ${command}`
        )

        return null
      }

      return commandHandler(
        ...args
      )
    }
  )
}

function addCommandHandler (
  command,
  callback
) {
  const commandHandlers = handlers.get(
    command
  ) || []

  handlers.set(
    command,
    [
      ...commandHandlers,
      callback
    ]
  )
}

export function connectRouter (
  value
) {
  router = value

  router.afterEach(
    function (
      to
    ) {
      const isRootPage = (
        to.path ===
          '/'
      )

      if (isRootPage) { return }

      const tabs = [
        ...getTabs()
      ]

      const tabData = tabs.find(
        function (
          itemData
        ) {
          return (
            itemData.uuid ===
              getTabId()
          )
        }
      )

      if (!tabData) { return }

      if (tabData.path === to.fullPath) { return }

      tabData.path = to.fullPath

      setKey(
        'layout.tabs',
        tabs
      )
    }
  )

  if (
    typeof window !==
      'undefined' &&
    window.matchMedia
  ) {
    window
      .matchMedia(
        '(prefers-color-scheme: dark)'
      )
      .addEventListener(
        'change',
        function () {
          emit(
            'native-theme-updated',
            formatSystemTheme()
          )
        }
      )
  }
}

export function setDeepLink (
  path
) {
  deepLinkPath = path

  emit(
    'open-deep-link',
    {
      path
    }
  )
}

export function createMainProcess () {
  return {
    getFilePath,
    openExternalLink: openExternalUrl,
    sendCommand,
    sendAsyncCommand,
    addCommandHandler,
    sanitizeString
  }
}
