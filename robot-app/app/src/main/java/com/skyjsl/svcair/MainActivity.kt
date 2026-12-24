package com.skyjsl.svcair

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var audio: AudioManager
    private val main = Handler(Looper.getMainLooper())
    private var sr: SpeechRecognizer? = null
    private var srId = -1
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var muted = false
    private val asks = HashMap<Int, (Boolean) -> Unit>()
    private var askNo = 100
    private val comeback by lazy { Comeback(this) }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        audio = getSystemService(AudioManager::class.java)
        startTts("")
        web = object : WebView(this) {
            // 뒤에서 듣는 동안에는 페이지가 멈추지 않게 보이는 상태로 둔다
            override fun onWindowVisibilityChanged(v: Int) = super.onWindowVisibilityChanged(if (listening()) View.VISIBLE else v)
        }
        setContentView(web)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
        }
        web.webViewClient = object : WebViewClient() {
            // 앱 안에 든 파일만 https 주소처럼 보여 준다
            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                if (r.url.host != HOST) return null
                val name = r.url.path.orEmpty().trimStart('/')
                val type = when { name.endsWith(".html") -> "text/html"; name.endsWith(".js") -> "text/javascript"; else -> "" }
                return try {
                    if (type.isEmpty()) throw java.io.IOException()
                    WebResourceResponse(type, "utf-8", assets.open(name))
                } catch (e: java.io.IOException) {
                    WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
                }
            }
            // 전화·연락처 기능이 있는 화면이므로 다른 사이트로는 이동하지 않는다
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = r.url.host != HOST
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) =
                need(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION)) { cb.invoke(origin, it, false) }
        }
        web.addJavascriptInterface(Bridge(), "Native")
        web.loadUrl("https://$HOST/index.html")
    }

    override fun onResume() {
        super.onResume()
        shown = this
        current = this
        bubble.hide()
        startBackground()
        requestedOrientation = turn
        hideBars()
        if (noteAllowed() && NoteService.live == null)
            NotificationListenerService.requestRebind(ComponentName(this, NoteService::class.java))
        js("__resume")
    }

    override fun onPause() {
        shown = null
        if (listening()) { bubble.show(); super.onPause(); return }
        srId = -1
        sr?.cancel()
        tts?.stop()
        unmute()
        super.onPause()
    }

    override fun onDestroy() {
        comeback.stop()
        bubble.hide()
        stopService(Intent(this, ListenService::class.java))
        if (current === this) current = null
        sr?.destroy()
        tts?.shutdown()
        web.destroy()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(has: Boolean) { super.onWindowFocusChanged(has); if (has) hideBars() }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { moveTaskToBack(true) }

    @Suppress("DEPRECATION")
    private fun hideBars() {
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
    }

    /** 페이지의 함수를 부른다. 값은 모두 JSON으로 감싸 코드로 실행되지 않게 한다. */
    fun js(fn: String, vararg a: Any) {
        val args = a.joinToString(",") { if (it is String) JSONObject.quote(it) else it.toString() }
        main.post { if (!isDestroyed) web.evaluateJavascript("window.$fn&&window.$fn($args)", null) }
    }

    // ---- 다른 앱을 쓰는 동안 듣기 ----
    private val bubble by lazy { Bubble(this) { js("__tap") } }
    @Volatile private var bg = false
    private fun listening() = bg && ListenService.running && has(Manifest.permission.RECORD_AUDIO)
    private fun active() = shown != null || listening()
    /** 뒤에 있을 때 다른 앱을 여는 건 "다른 앱 위에 표시"가 허용돼야 된다 */
    private fun canOpen() = shown != null || (listening() && comeback.allowed())
    private fun startBackground() {
        if (!bg || ListenService.running || shown == null || !has(Manifest.permission.RECORD_AUDIO)) return
        try { startForegroundService(Intent(this, ListenService::class.java)) } catch (_: Exception) {}
    }
    fun stopBackground() { bg = false; bubble.hide(); js("__bgOff"); if (shown == null) { srId = -1; sr?.cancel(); tts?.stop(); unmute() } }

    // ---- 화면 방향 ----
    private var turn = ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
    /** 지도는 직전 화면 방향을 이어받을 수 있어서, 폰이면 세로로 돌린 뒤에 연다 */
    private fun portraitFirst() {
        if (shown == null) return
        val c = resources.configuration
        if (c.orientation != Configuration.ORIENTATION_LANDSCAPE || c.smallestScreenWidthDp >= 600) return
        main.post { requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
        for (i in 1..12) { Thread.sleep(100); if (resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT) break }
        Thread.sleep(250)
    }

    // ---- 권한 ----
    private fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun need(p: Array<String>, done: (Boolean) -> Unit) {
        if (p.all(::has)) return done(true)
        asks[++askNo] = done
        requestPermissions(p, askNo)
    }
    override fun onRequestPermissionsResult(code: Int, p: Array<out String>, r: IntArray) {
        asks.remove(code)?.invoke(r.isNotEmpty() && r.all { it == PackageManager.PERMISSION_GRANTED })
    }
    private fun noteAllowed() =
        Settings.Secure.getString(contentResolver, "enabled_notification_listeners").orEmpty()
            .split(":").any { ComponentName.unflattenFromString(it)?.packageName == packageName }

    // ---- 목소리 ----
    private var engine = ""
    private var voice = ""
    private var speed = 1f
    private var pitch = 1f
    private var loud = 1f
    /** 고른 엔진이 없으면 구글 음성을, 그것도 없으면 폰의 기본 음성을 쓴다 */
    private fun startTts(want: String) {
        val pick = want.ifEmpty { GOOGLE_TTS }
        tts?.shutdown()
        ttsReady = false
        engine = want
        val use = if (installed(pick)) pick else null
        var made: TextToSpeech? = null
        made = TextToSpeech(this, { ok ->
            main.post {
                if (made === tts) {
                    ttsReady = ok == TextToSpeech.SUCCESS
                    if (!ttsReady && use != null) startFallback() else js("__voice")
                }
            }
        }, use)
        tts = made
        made.setOnUtteranceProgressListener(speechEvents)
    }
    private fun startFallback() {
        tts?.shutdown()
        var made: TextToSpeech? = null
        made = TextToSpeech(this) { ok -> main.post { if (made === tts) { ttsReady = ok == TextToSpeech.SUCCESS; js("__voice") } } }
        tts = made
        made.setOnUtteranceProgressListener(speechEvents)
    }
    private fun installed(pkg: String) =
        packageManager.queryIntentServices(Intent(TextToSpeech.Engine.INTENT_ACTION_TTS_SERVICE), 0).any { it.serviceInfo.packageName == pkg }
    private fun koreanVoices(): List<Voice> = try {
        tts?.voices.orEmpty().filter { it.locale.language.let { l -> l == "ko" || l == "kor" } && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features.orEmpty() }
            .sortedWith(compareBy({ it.isNetworkConnectionRequired }, { -it.quality }, { it.name }))
    } catch (e: Exception) { emptyList() }
    private val speechEvents = object : UtteranceProgressListener() {
            override fun onStart(id: String) = js("__tts", id, "start")
            override fun onDone(id: String) = js("__tts", id, "end")
            override fun onStop(id: String, interrupted: Boolean) = js("__tts", id, "end")
            @Deprecated("Deprecated in Java")
            override fun onError(id: String) = js("__tts", id, "error")
            override fun onError(id: String, code: Int) = js("__tts", id, "error")
        }

    // ---- 듣기 시작할 때 나는 '띵' 소리 줄이기 ----
    private val unmuteLater = Runnable { unmute() }
    private fun mute() {
        if (muted || audio.isMusicActive || audio.isStreamMute(AudioManager.STREAM_MUSIC)) return
        try { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_MUTE, 0); muted = true } catch (e: SecurityException) { return }
        main.postDelayed(unmuteLater, 1500)
    }
    private fun unmute() {
        main.removeCallbacks(unmuteLater)
        if (!muted) return
        muted = false
        try { audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_UNMUTE, 0) } catch (_: SecurityException) {}
    }

    // ---- 음성 인식 ----
    private fun startListen(lang: String, id: Int) {
        if (!active()) return srEnd(id, "aborted")
        if (!has(Manifest.permission.RECORD_AUDIO)) return srEnd(id, "not-allowed")
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return srEnd(id, "service-not-allowed")
        val r = sr ?: SpeechRecognizer.createSpeechRecognizer(this).also { sr = it }
        srId = id
        r.setRecognitionListener(Ears(id))
        mute()
        r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, packageName))
    }
    private fun srEnd(id: Int, err: String) = js("__sr", id, "end", err)

    private inner class Ears(val id: Int) : RecognitionListener {
        private fun first(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
        override fun onReadyForSpeech(b: Bundle?) { main.postDelayed(unmuteLater, 400) }
        override fun onBeginningOfSpeech() { if (id == srId) js("__sr", id, "speech", "") }
        override fun onRmsChanged(v: Float) {}
        override fun onBufferReceived(b: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(t: Int, b: Bundle?) {}
        override fun onPartialResults(b: Bundle?) { val t = first(b); if (id == srId && t.isNotEmpty()) js("__sr", id, "partial", t) }
        override fun onResults(b: Bundle?) {
            if (id != srId) return
            srId = -1
            unmute()
            val t = first(b)
            if (t.isNotEmpty()) js("__sr", id, "final", t)
            srEnd(id, if (t.isEmpty()) "no-speech" else "")
        }
        override fun onError(e: Int) {
            if (id != srId) return
            srId = -1
            unmute()
            if (e == SpeechRecognizer.ERROR_CLIENT || e == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || e >= 10) { sr?.destroy(); sr = null }
            srEnd(id, when (e) {
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "network"
                SpeechRecognizer.ERROR_AUDIO -> "audio-capture"
                12, 13 -> "language-not-supported"
                else -> "aborted"
            })
        }
    }

    inner class Bridge {
        @JavascriptInterface fun listen(lang: String, id: Int) { main.post { startListen(lang, id) } }
        @JavascriptInterface fun stopListen(id: Int) { main.post { if (id == srId) sr?.stopListening() } }
        @JavascriptInterface fun cancelListen(id: Int) { main.post { if (id == srId) { srId = -1; sr?.cancel(); unmute() } } }

        @JavascriptInterface fun speak(text: String, lang: String, rate: Float, id: String) {
            main.post {
                unmute()
                val t = tts
                if (t == null || !ttsReady || !active()) { js("__tts", id, "error"); return@post }
                val v = if (voice.isNotEmpty() && lang.startsWith("ko")) koreanVoices().find { it.name == voice } else null
                if (v == null || t.setVoice(v) != TextToSpeech.SUCCESS) t.setLanguage(Locale.forLanguageTag(lang))
                t.setSpeechRate(rate * speed)
                t.setPitch(pitch)
                if (t.speak(text, TextToSpeech.QUEUE_ADD, Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, loud) }, id) != TextToSpeech.SUCCESS) js("__tts", id, "error")
            }
        }
        @JavascriptInterface fun setLoud(v: Float) { main.post { loud = v.coerceIn(0.2f, 1f) } }
        @JavascriptInterface fun setVoice(e: String, v: String, r: Float, p: Float) {
            main.post {
                voice = v
                speed = r.coerceIn(0.5f, 2f)
                pitch = p.coerceIn(0.5f, 2f)
                if (e != engine) startTts(e) else js("__voice")
            }
        }
        @JavascriptInterface fun voiceInfo(): String {
            val t = tts
            val engines = JSONArray()
            val voices = JSONArray()
            if (t != null && ttsReady) {
                t.engines.forEach { engines.put(JSONObject().put("id", it.name).put("name", it.label)) }
                koreanVoices().forEach { voices.put(JSONObject().put("name", it.name).put("net", it.isNetworkConnectionRequired)) }
            }
            return JSONObject().put("ready", ttsReady).put("engines", engines).put("voices", voices).toString()
        }
        @JavascriptInterface fun hush() { main.post { tts?.stop() } }

        /** what: mic 또는 phone. 결과는 __perm(번호, 허용됨) */
        @JavascriptInterface fun ask(what: String, id: Int) {
            val p = if (what == "mic") arrayOf(Manifest.permission.RECORD_AUDIO)
            else arrayOf(Manifest.permission.READ_CONTACTS, Manifest.permission.CALL_PHONE)
            // 정확한 위치를 거절하고 대략적인 위치만 허용해도 쓸 수 있다
            if (what == "place") main.post {
                need(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) { js("__perm", id, has(Manifest.permission.ACCESS_COARSE_LOCATION)) }
            } else main.post { need(p) { js("__perm", id, it) } }
        }
        @JavascriptInterface fun state(): String = JSONObject()
            .put("mic", has(Manifest.permission.RECORD_AUDIO))
            .put("phone", has(Manifest.permission.READ_CONTACTS) && has(Manifest.permission.CALL_PHONE))
            .put("over", comeback.allowed())
            .put("note", noteAllowed()).toString()

        /** 지도 앱에서 장소를 찾거나(query) 좌표에 표시한다. 연 앱의 이름을, 못 열면 빈 글자를 돌려준다 */
        @JavascriptInterface fun openMap(want: String, query: String, lat: Double, lng: Double): String {
            if (!canOpen()) return ""
            portraitFirst()
            val q = Uri.encode(query)
            val here = query.isEmpty()
            val label = Uri.encode("현재 위치")
            val apps = listOf(
                Triple("naver", "com.nhn.android.nmap", if (here) "nmap://place?lat=$lat&lng=$lng&name=$label&appname=$packageName" else "nmap://search?query=$q&appname=$packageName"),
                Triple("kakao", "net.daum.android.map", if (here) "kakaomap://look?p=$lat,$lng" else "kakaomap://search?q=$q"),
                Triple("google", "com.google.android.apps.maps", if (here) "geo:$lat,$lng?q=$lat,$lng($label)" else "geo:0,0?q=$q")
            ).sortedByDescending { it.first == want }
            for ((name, pkg, uri) in apps) try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setPackage(pkg).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                return name
            } catch (_: Exception) {}
            return try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(if (here) "geo:$lat,$lng?q=$lat,$lng" else "https://map.naver.com/p/search/$q")))
                "web"
            } catch (e: Exception) { main.post { requestedOrientation = turn }; "" }
        }

        /** 고른 브라우저로 웹페이지를 연다. 없으면 폰의 기본 브라우저로 연다 */
        @JavascriptInterface fun openWeb(want: String, url: String): String {
            if (!canOpen() || !(url.startsWith("https://") || url.startsWith("http://"))) return ""
            val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val pkg = mapOf("edge" to "com.microsoft.emmx", "chrome" to "com.android.chrome", "brave" to "com.brave.browser", "samsung" to "com.sec.android.app.sbrowser")[want]
            if (pkg != null) try { startActivity(Intent(view).setPackage(pkg)); return want } catch (_: Exception) {}
            return try { startActivity(view); "other" } catch (e: Exception) { "" }
        }

        /** 유튜브 주소를 Brave로 연다. 없으면 기본 앱으로 연다 */
        @JavascriptInterface fun openVideo(url: String): String {
            if (!canOpen() || !url.startsWith("https://www.youtube.com/")) return ""
            val view = Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)
            try { startActivity(Intent(view).setPackage("com.brave.browser")); return "brave" } catch (_: Exception) {}
            return try { startActivity(view); "other" } catch (e: Exception) { "" }
        }
        @JavascriptInterface fun musicOn(): Boolean = audio.isMusicActive
        private fun mediaKey(code: Int) { for (a in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) audio.dispatchMediaKeyEvent(KeyEvent(a, code)) }
        @JavascriptInterface fun pauseMusic() = mediaKey(KeyEvent.KEYCODE_MEDIA_PAUSE)
        @JavascriptInterface fun playMusic() = mediaKey(KeyEvent.KEYCODE_MEDIA_PLAY)
        @JavascriptInterface fun comeBack() { main.post { comeback.start() } }
        @JavascriptInterface fun overSettings() { main.post {
            try { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.fromParts("package", packageName, null))) } catch (_: android.content.ActivityNotFoundException) { appSettings() }
        } }

        /** auto: 폰을 돌리는 대로, wide: 가로 고정, tall: 세로 고정 */
        @JavascriptInterface fun setTurn(mode: String) { main.post {
            turn = when (mode) {
                "wide" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                "tall" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                else -> ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
            }
            if (shown != null) requestedOrientation = turn
        } }

        @JavascriptInterface fun setBg(on: Boolean) { main.post {
            bg = on
            if (on) {
                startBackground()
                if (Build.VERSION.SDK_INT >= 33 && shown != null && !asked && !has(Manifest.permission.POST_NOTIFICATIONS) && has(Manifest.permission.RECORD_AUDIO)) {
                    asked = true
                    need(arrayOf(Manifest.permission.POST_NOTIFICATIONS)) {}
                }
            } else stopService(Intent(this@MainActivity, ListenService::class.java))
        } }
        @JavascriptInterface fun away(): Boolean = shown == null
        @JavascriptInterface fun screenOn(): Boolean = getSystemService(PowerManager::class.java).isInteractive
        @JavascriptInterface fun mood(s: String) { main.post { bubble.mood(s) } }

        /** 폰에 깔린 앱 목록. 이름과 식별 이름만 쓰고 밖으로 보내지 않는다 */
        @JavascriptInterface fun apps(): String {
            val out = JSONArray()
            packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
                .distinctBy { it.activityInfo.packageName }.filter { it.activityInfo.packageName != packageName }
                .forEach { out.put(JSONObject().put("name", it.loadLabel(packageManager).toString()).put("pkg", it.activityInfo.packageName)) }
            return out.toString()
        }
        @JavascriptInterface fun openApp(pkg: String): Boolean {
            if (!canOpen()) return false
            val i = packageManager.getLaunchIntentForPackage(pkg) ?: return false
            return try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); true } catch (e: Exception) { false }
        }

        @JavascriptInterface fun version(): Long = packageManager.getPackageInfo(packageName, 0).let { if (Build.VERSION.SDK_INT >= 28) it.longVersionCode else 1L }
        @JavascriptInterface fun openUpdate() { main.post {
            try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/skyjsl-cloud/-V1/releases/latest"))) } catch (_: android.content.ActivityNotFoundException) {}
        } }
        @JavascriptInterface fun appSettings() { main.post {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        } }
        @JavascriptInterface fun noteSettings() { main.post {
            val all = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            try {
                if (Build.VERSION.SDK_INT < 30) startActivity(all)
                else startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
                    Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                    ComponentName(this@MainActivity, NoteService::class.java).flattenToString()))
            } catch (e: android.content.ActivityNotFoundException) { startActivity(all) }
        } }
        @JavascriptInterface fun notes(): String = (NoteService.live?.active() ?: JSONArray()).toString()

        @JavascriptInterface fun canCall(): Boolean = packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
        @JavascriptInterface fun inCall(): Boolean = audio.mode != AudioManager.MODE_NORMAL

        @JavascriptInterface fun contacts(): String {
            val out = JSONArray()
            if (!has(Manifest.permission.READ_CONTACTS)) return "[]"
            contentResolver.query(Phone.CONTENT_URI, arrayOf(Phone.CONTACT_ID, Phone.DISPLAY_NAME, Phone.NUMBER, Phone.TYPE, Phone.IS_SUPER_PRIMARY, Phone.LABEL), null, null, null)?.use { c ->
                while (c.moveToNext()) {
                    val type = c.getInt(3)
                    out.put(JSONObject().put("id", c.getLong(0)).put("name", c.getString(1) ?: continue).put("num", c.getString(2) ?: continue)
                        .put("mobile", type == Phone.TYPE_MOBILE).put("main", c.getInt(4) != 0)
                        .put("label", Phone.getTypeLabel(resources, type, c.getString(5) ?: "").toString()))
                }
            }
            return out.toString()
        }

        /** ok: 바로 걺, dial: 번호만 입력된 전화 화면을 엶 */
        @JavascriptInterface fun call(num: String): String {
            val n = num.filter { it.isDigit() || it == '+' || it == '*' || it == '#' }
            if (n.isEmpty() || !canOpen()) return "err"
            val direct = has(Manifest.permission.CALL_PHONE) && n.length >= 7 && n.none { it == '*' || it == '#' }
            return try {
                startActivity(Intent(if (direct) Intent.ACTION_CALL else Intent.ACTION_DIAL, Uri.fromParts("tel", n, null)))
                if (direct) "ok" else "dial"
            } catch (e: Exception) { "err" }
        }
    }

    companion object {
        const val GOOGLE_TTS = "com.google.android.tts"
        const val HOST = "appassets.androidplatform.net"
        /** 화면에 보일 때만 값이 있다 */
        @Volatile var shown: MainActivity? = null
        /** 뒤에 있어도 살아 있는 화면 */
        @Volatile var current: MainActivity? = null
        private var asked = false
    }
}
