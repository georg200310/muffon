<template>
  <audio
    ref="audio"
    class="main-audio-element"
    :crossorigin="isWebAudioSupported ? 'anonymous' : null"
    controls
    :autoplay="isAudioAutoplay"
    @loadstart="handleLoadStart"
    @durationchange="handleDurationChange"
    @loadeddata="handleLoadedData"
    @progress="handleProgress"
    @canplay="handleCanPlay"
    @play="handlePlay"
    @timeupdate="handleTimeUpdate"
    @pause="handlePause"
    @ended="handleEnded"
    @volumechange="handleVolumeChange"
    @emptied="handleEmptied"
    @error="handleAudioError"
  />
</template>

<script>
import {
  mapState,
  mapActions
} from 'pinia'
import audioStore from '@/stores/audio'
import playerStore from '@/stores/player'
import {
  startPlaybackService,
  stopPlaybackService
} from '@/platform/native'
import webAudioMixin from '@/mixins/webAudioMixin'
import {
  update as updateGlobalStore
} from '@/helpers/actions/store/global'

const silentAudioLink = (
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'
)

export default {
  name: 'AudioElement',
  mixins: [
    webAudioMixin
  ],
  data () {
    return {
      isAudioUnlocked: false,
      isUnlocking: false,
      isGestureRetryScheduled: false,
      audioUnlockHandler: null,
      gestureRetryHandler: null
    }
  },
  computed: {
    ...mapState(
      audioStore,
      {
        audioContext: 'context',
        audioSource: 'source',
        isAudioAutoplay: 'isAutoplay',
        isAudioEqualizerEnabled: 'isEqualizerEnabled',
        isAudioLoop: 'isLoop',
        isAudioMuted: 'isMuted',
        isAudioVolume: 'volume'
      }
    ),
    ...mapState(
      playerStore,
      {
        playerPlaying: 'playing'
      }
    ),
    audioLink () {
      return this.playerPlaying.audio.link
    },
    audioOutput () {
      return this.audioContext?.destination
    },
    normalizedAudioVolume () {
      if (typeof this.isAudioVolume === 'number') {
        return this.isAudioVolume
      } else {
        return 1
      }
    }
  },
  watch: {
    isAudioLoop: {
      immediate: true,
      handler: 'handleIsAudioLoopChange'
    },
    isAudioMuted: {
      immediate: true,
      handler: 'handleIsAudioMutedChange'
    },
    isAudioVolume: {
      immediate: true,
      handler: 'handleIsAudioVolumeChange'
    },
    playerPlaying:
      'handlePlayerPlayingChange',
    isAudioEqualizerEnabled:
      'handleIsAudioEqualizerEnabledChange'
  },
  mounted () {
    this.setAudioElement(
      this.$refs.audio
    )

    this.setupAudioUnlock()

    if (this.playerPlaying) {
      this.loadAudio()

      this.setAudioStatusWithGlobal(
        'pause'
      )
    }

    if (this.isWebAudioSupported) {
      this.setAudioContextData()

      this.setAudioSourceData()

      if (!this.isAudioEqualizerEnabled) {
        this.setAudioSourceConnection()
      }
    }
  },
  beforeUnmount () {
    this.removeAudioUnlockListeners()

    this.removeGestureRetryListener()
  },
  methods: {
    ...mapActions(
      audioStore,
      {
        setAudioElement: 'setElement',
        setAudioContext: 'setContext',
        setAudioSource: 'setSource',
        setAudioDuration: 'setDuration',
        setAudioProgress: 'setProgress',
        setIsAudioLoop: 'setIsLoop',
        setIsAudioPlayable: 'setIsPlayable',
        setAudioStatus: 'setStatus',
        setAudioCurrentTime: 'setCurrentTime',
        setAudioVolume: 'setVolume',
        setIsAudioStartedLoading: 'setIsStartedLoading'
      }
    ),
    handlePlayerPlayingChange (
      value
    ) {
      this.setIsAudioStartedLoading(
        false
      )

      if (value) {
        this.loadAudio()

        this.playAudio()
      } else {
        this.stopAudio()
      }

      this.setIsAudioLoop(
        false
      )
    },
    handleIsAudioEqualizerEnabledChange (
      value
    ) {
      if (!this.isWebAudioSupported) {
        return
      }

      if (value) {
        this.resetAudioSourceConnection()
      } else {
        this.setAudioSourceConnection()
      }
    },
    handleLoadStart () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      this.setIsAudioPlayable(
        false
      )

      this.setAudioDuration(
        0
      )

      this.setAudioProgress(
        0
      )
    },
    handleDurationChange (
      event
    ) {
      if (this.isUnlocking && this.isSilentSource()) { return }

      const {
        duration
      } = event.target

      this.setAudioDuration(
        duration
      )

      this.setProgress(
        event
      )
    },
    handleLoadedData () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      this.setIsAudioStartedLoading(
        true
      )
    },
    handleProgress (
      event
    ) {
      this.setProgress(
        event
      )
    },
    handleCanPlay () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      this.setIsAudioPlayable(
        true
      )
    },
    handlePlay () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      startPlaybackService()

      this.setAudioStatusWithGlobal(
        'play'
      )
    },
    handleTimeUpdate (
      event
    ) {
      if (this.isUnlocking && this.isSilentSource()) { return }

      const {
        currentTime
      } = event.target

      this.setAudioCurrentTime(
        currentTime
      )

      updateGlobalStore(
        {
          'audio.currentTime': currentTime
        },
        {
          isSave: false
        }
      )
    },
    handlePause () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      stopPlaybackService()

      this.setAudioStatusWithGlobal(
        'pause'
      )
    },
    handleEnded () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      stopPlaybackService()
    },
    handleVolumeChange (
      event
    ) {
      const {
        volume
      } = event.target

      this.setAudioVolume(
        volume
      )
    },
    handleEmptied () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      this.setIsAudioPlayable(
        false
      )
    },
    handleAudioError () {
      if (this.isUnlocking && this.isSilentSource()) { return }

      this.setIsAudioPlayable(
        false
      )

      this.setAudioStatusWithGlobal(
        'pause'
      )
    },
    async handleIsAudioLoopChange (
      value
    ) {
      await this.$nextTick()

      this.$refs
        .audio
        .loop = value
    },
    async handleIsAudioMutedChange (
      value
    ) {
      await this.$nextTick()

      this.$refs
        .audio
        .muted = value
    },
    async handleIsAudioVolumeChange () {
      await this.$nextTick()

      this.applyAudioVolume()
    },
    isSilentSource () {
      const audio = this.$refs.audio

      return !!audio && audio.src === silentAudioLink
    },
    applyAudioVolume () {
      const audio = this.$refs.audio

      if (!audio) { return }

      audio.volume = this.normalizedAudioVolume
    },
    setupAudioUnlock () {
      this.audioUnlockHandler = () => {
        this.unlockAudio()
      }

      document.addEventListener(
        'pointerdown',
        this.audioUnlockHandler,
        true
      )

      document.addEventListener(
        'touchstart',
        this.audioUnlockHandler,
        true
      )
    },
    removeAudioUnlockListeners () {
      if (!this.audioUnlockHandler) { return }

      document.removeEventListener(
        'pointerdown',
        this.audioUnlockHandler,
        true
      )

      document.removeEventListener(
        'touchstart',
        this.audioUnlockHandler,
        true
      )

      this.audioUnlockHandler = null
    },
    unlockAudio () {
      const audio = this.$refs.audio

      if (
        !audio ||
          this.isAudioUnlocked ||
          audio.src
      ) {
        return
      }

      audio.muted = true

      this.isUnlocking = true

      audio.src = silentAudioLink

      const playPromise = audio.play()

      if (!playPromise) {
        this.isUnlocking = false

        return
      }

      playPromise.then(
        () => {
          const isStillUnlockSource = (
            audio.src === silentAudioLink
          )

          if (isStillUnlockSource) {
            audio.pause()

            audio.removeAttribute(
              'src'
            )

            audio.load()
          }

          audio.muted = this.isAudioMuted

          this.isAudioUnlocked = true
          this.isUnlocking = false

          this.removeAudioUnlockListeners()

          if (
            this.playerPlaying &&
              !audio.paused &&
              !audio.ended
          ) {
            startPlaybackService()

            this.setAudioStatusWithGlobal(
              'play'
            )
          }
        }
      ).catch(
        () => {
          this.isUnlocking = false

          audio.muted = this.isAudioMuted
        }
      )
    },
    scheduleGestureRetry () {
      if (this.isGestureRetryScheduled) { return }

      this.isGestureRetryScheduled = true

      this.removeGestureRetryListener()

      this.gestureRetryHandler = () => {
        this.isGestureRetryScheduled = false

        this.removeGestureRetryListener()

        if (this.playerPlaying) {
          this.playAudio()
        }
      }

      document.addEventListener(
        'pointerdown',
        this.gestureRetryHandler,
        true
      )
    },
    removeGestureRetryListener () {
      if (!this.gestureRetryHandler) { return }

      document.removeEventListener(
        'pointerdown',
        this.gestureRetryHandler,
        true
      )

      this.gestureRetryHandler = null
    },
    setAudioContextData () {
      if (!this.isWebAudioSupported) {
        return
      }

      if (!this.audioContext) {
        const context =
          new AudioContext()

        this.setAudioContext(
          context
        )
      }
    },
    setAudioSourceData () {
      if (!this.isWebAudioSupported || !this.audioContext) {
        return
      }

      if (!this.audioSource) {
        const source =
          this.audioContext.createMediaElementSource(
            this.$refs.audio
          )

        this.setAudioSource(
          source
        )
      }
    },
    setAudioSourceConnection () {
      if (!this.audioSource || !this.audioOutput) {
        return
      }

      this.audioSource.connect(
        this.audioOutput
      )
    },
    resetAudioSourceConnection () {
      if (!this.audioSource || !this.audioOutput) {
        return
      }

      this.audioSource.disconnect(
        this.audioOutput
      )
    },
    loadAudio () {
      let link = this.audioLink

      // The app runs over https on Android. A plain http stream would be
      // blocked as mixed content and stay silent.
      if (
        location.protocol === 'https:' &&
          link?.startsWith('http:')
      ) {
        link = link.replace(
          /^http:/,
          'https:'
        )
      }

      this.$refs.audio.src = link

      this.$refs
        .audio
        .load()
    },
    playAudio () {
      const audio = this.$refs.audio

      if (!audio) { return }

      audio.muted = this.isAudioMuted
      audio.volume = this.normalizedAudioVolume

      const playPromise = audio.play()

      if (!playPromise) { return }

      playPromise.catch(
        (error) => {
          this.setAudioStatusWithGlobal(
            'pause'
          )

          if (
            error &&
              error.name === 'NotAllowedError'
          ) {
            this.scheduleGestureRetry()
          }
        }
      )
    },
    stopAudio () {
      this.setAudioStatusWithGlobal(
        'stop'
      )

      this.$refs
        .audio
        .src = ''
    },
    setProgress (
      event
    ) {
      const {
        buffered
      } = event.target

      if (buffered.length) {
        const progress =
          buffered.end(
            buffered.length - 1
          )

        this.setAudioProgress(
          progress
        )
      }
    },
    setAudioStatusWithGlobal (
      value
    ) {
      this.setAudioStatus(
        value
      )

      updateGlobalStore(
        {
          'audio.status': value
        },
        {
          isSave: false
        }
      )
    }
  }
}
</script>

<style lang="sass" scoped>
.main-audio-element
  position: absolute
  width: 1px
  height: 1px
  opacity: 0
  pointer-events: none
</style>
