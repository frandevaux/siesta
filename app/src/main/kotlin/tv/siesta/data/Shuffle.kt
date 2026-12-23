package tv.siesta.data

import kotlin.random.Random

/** Mezcla sin repetir hasta agotar la lista, y sin arrancar la vuelta nueva con lo último que sonó. */
fun <T> reshuffle(items: List<T>, last: T? = null, random: Random = Random): List<T> {
	val mixed = items.shuffled(random).toMutableList()
	if (mixed.size > 1 && mixed.first() == last) mixed.add(mixed.removeAt(0))
	return mixed
}
