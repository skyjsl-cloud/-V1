package com.skyjsl.svcair

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject

/** 문자와 카카오톡 알림만 화면(페이지)에 넘긴다. 저장하거나 밖으로 보내지 않는다. */
class NoteService : NotificationListenerService() {
    private val seen = LinkedHashSet<String>()

    override fun onListenerConnected() { live = this }
    override fun onListenerDisconnected() { live = null }
    override fun onDestroy() { live = null; super.onDestroy() }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        if (quiet(sbn)) return
        val o = parse(this, sbn) ?: return
        // 카톡은 같은 알림을 여러 번 다시 띄우므로 같은 내용은 한 번만
        if (!seen.add(o.toString() + sbn.notification.`when`)) return
        if (seen.size > 100) seen.remove(seen.first())
        MainActivity.shown?.js("__note", o)
    }

    fun active(): JSONArray {
        val a = JSONArray()
        val list = try { activeNotifications } catch (e: Exception) { null } ?: return a
        list.filterNot(::quiet).sortedByDescending { it.postTime }.mapNotNull { parse(this, it) }.take(5).forEach { a.put(it) }
        return a
    }

    /** 알림을 끈 대화방처럼 소리 없이 오는 알림, 방해 금지로 막힌 알림은 읽지 않는다 */
    private fun quiet(sbn: StatusBarNotification): Boolean {
        val r = Ranking()
        if (currentRanking?.getRanking(sbn.key, r) != true) return false
        return r.importance < NotificationManager.IMPORTANCE_DEFAULT || !r.matchesInterruptionFilter()
    }

    companion object {
        @Volatile var live: NoteService? = null
        private val CODE = Regex("인증|OTP|비밀번호|보안\\s?코드|승인\\s?번호|일회용|verification|passcode|security code", RegexOption.IGNORE_CASE)
        private val MONEY = Regex("입금|출금|잔액|이체|승인|결제|대출|카드")
        private val WON = Regex("[0-9][0-9,]*\\s*원")

        private fun appName(c: Context, pkg: String): String? = when (pkg) {
            "com.kakao.talk" -> "카카오톡"
            "com.samsung.android.messaging", "com.google.android.apps.messaging",
            Telephony.Sms.getDefaultSmsPackage(c) -> "문자"
            else -> null
        }

        private fun parse(c: Context, sbn: StatusBarNotification): JSONObject? {
            val app = appName(c, sbn.packageName) ?: return null
            val n = sbn.notification
            if (n.flags and (Notification.FLAG_GROUP_SUMMARY or Notification.FLAG_ONGOING_EVENT) != 0) return null
            val e = n.extras
            val who = e.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
            val text = (e.getCharSequence(Notification.EXTRA_TEXT) ?: e.getCharSequence(Notification.EXTRA_BIG_TEXT))?.toString()?.trim().orEmpty()
            if (who.isEmpty() && text.isEmpty()) return null
            val all = "$who $text " + (e.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: "")
            val secret = CODE.containsMatchIn(all) || (MONEY.containsMatchIn(all) && WON.containsMatchIn(all))
            return JSONObject().put("app", app).put("who", if (secret) "" else who)
                .put("text", if (secret) "" else text.take(300)).put("secret", secret)
        }
    }
}
