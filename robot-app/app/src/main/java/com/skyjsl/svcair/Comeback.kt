package com.skyjsl.svcair

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.TextView

/** 음악이 나오기 시작하고 5초 동안 화면을 만지지 않으면 이 앱으로 돌아온다. 작은 안내를 누르면 취소된다. */
class Comeback(context: Context) {
    private val app = context.applicationContext
    private val windows = app.getSystemService(WindowManager::class.java)
    private val audio = app.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    private var pill: TextView? = null
    private var began = 0L
    private var touched = 0L

    fun allowed() = Settings.canDrawOverlays(app)

    @SuppressLint("ClickableViewAccessibility")
    fun start() {
        stop()
        if (!allowed()) return
        val d = app.resources.displayMetrics.density
        val v = TextView(app).apply {
            setTextColor(Color.WHITE)
            textSize = 15f
            setPadding((18 * d).toInt(), (12 * d).toInt(), (18 * d).toInt(), (12 * d).toInt())
            background = GradientDrawable().apply { setColor(0xEE19344F.toInt()); cornerRadius = 28 * d }
            setOnTouchListener { _, e ->
                // 바깥을 만지면 5초를 다시 세고, 안내를 누르면 그대로 머문다
                if (e.action == MotionEvent.ACTION_OUTSIDE) touched = SystemClock.uptimeMillis()
                else if (e.action == MotionEvent.ACTION_DOWN) stop()
                true
            }
        }
        val p = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL; y = (90 * d).toInt() }
        v.visibility = View.GONE
        try { windows.addView(v, p) } catch (e: Exception) { return }
        pill = v
        began = SystemClock.uptimeMillis()
        touched = began
        main.post(tick)
    }

    fun stop() {
        main.removeCallbacks(tick)
        pill?.let { try { windows.removeView(it) } catch (_: Exception) {} }
        pill = null
    }

    private val tick = object : Runnable {
        override fun run() {
            val v = pill ?: return
            val now = SystemClock.uptimeMillis()
            val here = MainActivity.shown != null
            if ((here && now - began > 3000) || now - began > 180_000) return stop()
            v.visibility = if (here) View.GONE else View.VISIBLE
            if (here || !audio.isMusicActive) {
                touched = now
                v.text = "노래가 나오면 5초 뒤 비서로 돌아가요 · 누르면 취소"
            } else {
                val left = 5 - (now - touched) / 1000
                if (left <= 0) {
                    try {
                        app.startActivity(Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                    } catch (_: Exception) {}
                    main.postDelayed({ stop() }, 500)
                    return
                }
                v.text = "${left}초 뒤 비서로 돌아가요 · 누르면 여기 있기"
            }
            main.postDelayed(this, 400)
        }
    }
}
