<template>
  <div class="track-section flex-full">
    <BaseAudioVisualiser
      v-if="isCurrent && isWebAudioSupported"
      class="width-100 height-100"
    />
  </div>
</template>

<script>
import {
  mapState
} from 'pinia'
import playerStore from '@/stores/player'
import BaseAudioVisualiser from '@/components/audio/BaseAudioVisualiser.vue'
import webAudioMixin from '@/mixins/webAudioMixin'

export default {
  name: 'VisualizerSection',
  components: {
    BaseAudioVisualiser
  },
  mixins: [
    webAudioMixin
  ],
  props: {
    trackId: {
      type: String,
      required: true
    }
  },
  computed: {
    ...mapState(
      playerStore,
      {
        playerPlaying: 'playing'
      }
    ),
    isCurrent () {
      return (
        this.trackId ===
          this.currentTrackId
      )
    },
    currentTrackId () {
      return this.playerPlaying?.player_id
    }
  }
}
</script>

<style lang="sass" scoped></style>
