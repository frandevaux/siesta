package tv.siesta.player

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent

/** Una app común no puede apagar la pantalla: hace falta que el usuario le dé este permiso, que no habilita nada más. */
class ScreenOff : DeviceAdminReceiver() {
	companion object {
		private fun admin(c: Context) = ComponentName(c, ScreenOff::class.java)
		private fun policy(c: Context) = c.getSystemService(DevicePolicyManager::class.java)

		fun allowed(c: Context) = policy(c)?.isAdminActive(admin(c)) == true
		fun request(c: Context): Intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin(c))
		fun revoke(c: Context) { policy(c)?.removeActiveAdmin(admin(c)) }
		fun now(c: Context) { if (allowed(c)) policy(c)?.lockNow() }
	}
}
