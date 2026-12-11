import {
  Capacitor,
  registerPlugin
} from '@capacitor/core'
import {
  App as CapacitorApp
} from '@capacitor/app'
import {
  Browser
} from '@capacitor/browser'

export const isNative = Capacitor.isNativePlatform()

const Playback = registerPlugin(
  'Playback'
)

export function startPlaybackService () {
  if (!isNative) { return }

  Playback
    .start()
    .catch(
      function () {}
    )
}

export function stopPlaybackService () {
  if (!isNative) { return }

  Playback
    .stop()
    .catch(
      function () {}
    )
}

export function openExternalUrl (
  url
) {
  if (!url) { return }

  if (isNative) {
    Browser.open(
      {
        url
      }
    ).catch(
      function () {
        window.open(
          url,
          '_blank',
          'noopener'
        )
      }
    )
  } else {
    window.open(
      url,
      '_blank',
      'noopener'
    )
  }
}

export function exitApp () {
  if (isNative) {
    CapacitorApp.exitApp()

    return
  }

  window.close()
}

export function addBackButtonListener (
  callback
) {
  if (!isNative) { return }

  CapacitorApp.addListener(
    'backButton',
    callback
  )
}

export function addUrlOpenListener (
  callback
) {
  if (!isNative) { return }

  CapacitorApp.addListener(
    'appUrlOpen',
    function (
      event
    ) {
      callback(
        event.url
      )
    }
  )
}

export function getLaunchUrl () {
  if (!isNative) {
    return Promise.resolve(
      null
    )
  }

  return CapacitorApp
    .getLaunchUrl()
    .then(
      function (
        data
      ) {
        return data?.url ?? null
      }
    )
    .catch(
      function () {
        return null
      }
    )
}
