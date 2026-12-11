import {
  isElectron as isElectronPlatform
} from '@/helpers/data/env'

export default {
  computed: {
    isWebAudioSupported () {
      return isElectronPlatform
    }
  }
}
