package com.skyjsl.svcair

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.WindowManager
import android.widget.ImageView
import kotlin.math.abs

/** 다른 앱 위에 뜨는 작은 눈. 지금 듣는지 색으로 보여 주고, 누르면 바로 말할 수 있다. 끌어서 옮긴다. */
class Bubble(context: Context, private val tap: () -> Unit) {
    private val app = context.applicationContext
    private val windows = app.getSystemService(WindowManager::class.java)
    private val d = app.resources.displayMetrics.density
    private var view: ImageView? = null
    private val ring = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    private var at = (180 * d).toInt()

    @SuppressLint("ClickableViewAccessibility")
    fun show() {
        if (view != null || !Settings.canDrawOverlays(app)) return
        val size = (58 * d).toInt()
        val p = WindowManager.LayoutParams(size, size, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL, PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.END; x = (6 * d).toInt(); y = at }
        val v = ImageView(app).apply {
            setImageResource(R.drawable.ic_fg)
            scaleType = ImageView.ScaleType.CENTER_CROP
            background = ring
            clipToOutline = true
            contentDescription = "비서에게 말하기"
            var y0 = 0f; var from = 0; var moved = false
            setOnTouchListener { me, e ->
                when (e.action) {
                    MotionEvent.ACTION_DOWN -> { y0 = e.rawY; from = p.y; moved = false }
                    MotionEvent.ACTION_MOVE -> if (moved || abs(e.rawY - y0) > 10 * d) {
                        moved = true; p.y = (from + e.rawY - y0).toInt().coerceAtLeast(0); at = p.y
                        try { windows.updateViewLayout(me, p) } catch (_: Exception) {}
                    }
                    MotionEvent.ACTION_UP -> if (!moved) tap()
                }
                true
            }
        }
        try { windows.addView(v, p); view = v } catch (_: Exception) {}
        mood("idle")
    }
    fun mood(s: String) = ring.setColor(when (s) { "listen" -> 0xFF62D66F.toInt(); "think" -> 0xFF7FA8FF.toInt(); "speak" -> 0xFFFFC94D.toInt(); else -> 0xFFBFE6F2.toInt() })
    fun hide() { view?.let { try { windows.removeView(it) } catch (_: Exception) {} }; view = null }
}
