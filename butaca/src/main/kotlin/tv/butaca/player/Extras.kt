package tv.butaca.player

import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import androidx.media3.common.Player
import tv.butaca.data.Item

/** Sesión del sistema: permite manejar la reproducción por voz, desde el teléfono o por HDMI. */
class MediaControls(context: Context, private val player: Player, onNext: () -> Unit, onStop: () -> Unit) : Player.Listener {
	private val session = MediaSession(context, "Butaca")

	init {
		session.setCallback(object : MediaSession.Callback() {
			override fun onPlay() = player.play()
			override fun onPause() = player.pause()
			override fun onSeekTo(pos: Long) = player.seekTo(pos)
			override fun onFastForward() = player.seekTo(player.currentPosition + 30_000)
			override fun onRewind() = player.seekTo((player.currentPosition - 10_000).coerceAtLeast(0))
			override fun onSkipToNext() = onNext()
			override fun onStop() = onStop()
		})
		session.isActive = true
		player.addListener(this)
	}

	fun show(item: Item) = session.setMetadata(MediaMetadata.Builder()
		.putString(MediaMetadata.METADATA_KEY_TITLE, item.name)
		.putString(MediaMetadata.METADATA_KEY_ARTIST, item.seriesName.orEmpty())
		.putLong(MediaMetadata.METADATA_KEY_DURATION, item.runtimeMs).build())

	override fun onEvents(player: Player, events: Player.Events) {
		if (!events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_PLAYBACK_STATE_CHANGED)) return
		val state = when {
			player.isPlaying -> PlaybackState.STATE_PLAYING
			player.playbackState == Player.STATE_BUFFERING -> PlaybackState.STATE_BUFFERING
			else -> PlaybackState.STATE_PAUSED
		}
		session.setPlaybackState(PlaybackState.Builder().setActions(
			PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or
				PlaybackState.ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_STOP
		).setState(state, player.currentPosition, player.playbackParameters.speed).build())
	}

	fun release() { session.isActive = false; session.release() }
}
