package com.skyjsl.svcair

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/** 다른 앱을 쓰는 동안에도 호출을 들을 수 있게 앱을 살려 둔다. 듣는 동안 알림에 항상 표시되고, 알림에서 끌 수 있다. */
class ListenService : Service() {
    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        if (i?.action == STOP) { MainActivity.current?.stopBackground(); stopSelf(); return START_NOT_STICKY }
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("listen", "호출 듣기", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val off = PendingIntent.getService(this, 1, Intent(this, ListenService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, "listen").setSmallIcon(R.drawable.ic_listen)
            .setContentTitle("호출을 듣고 있어요").setContentText("마이크 사용 중 · 누르면 앱이 열려요")
            .setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(null, "그만 듣기", off).build()).build()
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(7, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(7, n)
            running = true
        } catch (e: Exception) { stopSelf() }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(i: Intent?) { stopSelf() }
    override fun onDestroy() { running = false; super.onDestroy() }

    companion object { const val STOP = "stop"; @Volatile var running = false }
}
