package tv.siesta.data

import androidx.annotation.StringRes

/** Texto de la interfaz en el idioma de la tele. Los textos están en res/values (inglés) y res/values-xx. */
fun tr(@StringRes id: Int, vararg args: Any): String = translate(id, args)

/** Lo define App. Aparte para que los modelos no dependan de un Context. */
var translate: (Int, Array<out Any>) -> String = { _, args -> args.joinToString(" ") }
