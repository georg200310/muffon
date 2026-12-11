import axios from 'axios'

const isDevelopment =
  await window
    .mainProcess
    .sendAsyncCommand(
      'check-if-is-development'
    )

let serverBaseUrl

if (isDevelopment) {
  serverBaseUrl = 'http://localhost:4000'
} else {
  serverBaseUrl = (
    import.meta.env.VITE_APP_SERVER_URL ||
      'https://muffon.app'
  )
}

const serverUrl = `${serverBaseUrl}/api/`

export default function () {
  axios.defaults.baseURL = serverUrl
}
