package tv.siesta.player

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.text.SpannableString
import android.text.Spanned
import android.text.TextPaint
import android.text.style.CharacterStyle
import android.view.View
import android.widget.FrameLayout
import androidx.media3.common.text.Cue
import android.media.session.PlaybackState
import androidx.media3.common.Player
import tv.siesta.data.Item

/** Sesión del sistema: permite manejar la reproducción por voz, desde el teléfono o por HDMI. */
class MediaControls(context: Context, private val player: Player, onNext: () -> Unit, onStop: () -> Unit) : Player.Listener {
	private val session = MediaSession(context, "Siesta")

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

/**
 * Capa de subtítulos, del tamaño del video. Con los controles a la vista sube todo lo que esté en la parte de abajo,
 * sea texto, ASS o imágenes (PGS), y deja en su lugar los carteles de arriba.
 */
class Captions(context: Context) : FrameLayout(context) {
	var raised = false
		set(v) { if (field != v) { field = v; invalidate() } }

	override fun dispatchDraw(canvas: Canvas) {
		val frame = parent as View
		val screen = (frame.parent as View).height
		// Las franjas negras de una película ancha ya los alejan del borde
		val lift = screen * LIFT - (screen - frame.bottom)
		if (!raised || lift <= 0) return super.dispatchDraw(canvas)
		val split = height * SPLIT
		canvas.save()
		canvas.clipRect(0f, 0f, width.toFloat(), split)
		super.dispatchDraw(canvas)
		canvas.restore()
		canvas.save()
		canvas.translate(0f, -lift)
		canvas.clipRect(0f, split, width.toFloat(), height.toFloat())
		super.dispatchDraw(canvas)
		canvas.restore()
	}

	private companion object { const val LIFT = .30f; const val SPLIT = .5f }
}

/** Sombra difusa en vez de contorno, como en los servicios de streaming. Media3 solo trae una corta y corrida a un costado. */
fun Cue.softened(radius: Float, drop: Float, lift: Boolean): Cue {
	val plain = text ?: return this
	return buildUpon().setText(SpannableString(plain).apply { setSpan(SoftShadow(radius, drop), 0, length, Spanned.SPAN_INCLUSIVE_INCLUSIVE) }).apply {
		// WebVTT los apoya en el borde mismo de la pantalla; sin renglón fijo respetan el margen, como los SRT
		if (lift && lineType == Cue.LINE_TYPE_NUMBER && line == -1f) setLine(Cue.DIMEN_UNSET, Cue.TYPE_UNSET)
	}.build()
}

/** Lugar de un subtítulo en imagen, en fracciones del ancho (left, width) y del alto (top, height). */
data class Spot(val left: Float, val top: Float, val width: Float, val height: Float) {
	/**
	 * El mismo lugar cuando un panel deja libre solo la parte izquierda, [free] del ancho: las fracciones pasan a ser de esa parte.
	 * Conserva la forma y, si no entra con un margen, se achica parejo sin despegarse de su borde inferior.
	 */
	fun beside(free: Float): Spot {
		val scale = minOf(1f, free * FILL / width)
		val w = width * scale / free
		return Spot(((left + width / 2) - w / 2).coerceIn(0f, 1f - w), top + height * (1 - scale), w, height * scale)
	}

	private companion object { const val FILL = .9f }
}

/** Los textos se reparten solos en renglones; las imágenes (PGS) se aplastarían con el ancho. */
fun Cue.beside(free: Float): Cue {
	if (bitmap == null || free >= 1f || free <= 0f || listOf(position, line, size, bitmapHeight).any { it == Cue.DIMEN_UNSET }) return this
	val s = Spot(position, line, size, bitmapHeight).beside(free)
	return buildUpon().setPosition(s.left).setLine(s.top, lineType).setSize(s.width).setBitmapHeight(s.height).build()
}

private class SoftShadow(private val radius: Float, private val drop: Float) : CharacterStyle() {
	override fun updateDrawState(paint: TextPaint) = paint.setShadowLayer(radius, 0f, drop, Color.BLACK)
}
