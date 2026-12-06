package dev.adilhusain.spotcheck

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Base64
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleService
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// What the camera is doing, shared between the service (which does it) and the screen (which shows it).
object Hub {
    enum class State { OFF, CONNECTING, LIVE }
    var state = State.OFF
    var answered = 0
    var lastPhoto: Bitmap? = null
    var lastAt: Long = 0
    var payTo: String? = null // the account the server says it pays
    var problem: String? = null
    var note: String? = null // a one-off message for the screen, shown once
    var account: String? = null // the camera's own account, which the server holds the key for
    var reserve = 20_000_000L // kept for logging fees; the server sends the real values on connect
    var fee = 500_000L
    var withdrawing = false
    val preview: Preview = Preview.Builder().build()
    private val listeners = mutableSetOf<() -> Unit>()
    private val main = Handler(Looper.getMainLooper())
    fun listen(l: () -> Unit) { listeners += l }
    fun unlisten(l: () -> Unit) { listeners -= l }
    fun changed() = main.post { listeners.toList().forEach { it() } }
}

// A foreground service: the camera and the connection to the server live here, so the phone keeps
// answering with the screen off or another app open. Photos go over the internet, Wi-Fi or mobile data.
class CameraService : LifecycleService() {
    companion object {
        private const val SERVER = "wss://spotcheck-api.adilhusain.dev/ws/camera"
        fun start(context: Context) = ContextCompat.startForegroundService(context, Intent(context, CameraService::class.java))
        fun stop(context: Context) = context.stopService(Intent(context, CameraService::class.java))
        fun reconnect(context: Context) = context.startService(Intent(context, CameraService::class.java).setAction("reconnect"))
        // Sends one message to the server over the paired socket: retake the preview, or withdraw earnings.
        fun send(context: Context, json: String) = context.startService(Intent(context, CameraService::class.java).setAction("send").putExtra("json", json))
    }

    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var socket: WebSocket? = null
    private var running = false
    private var capture: ImageCapture? = null
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private val prefs by lazy { getSharedPreferences("camera", MODE_PRIVATE) }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        super.onStartCommand(intent, flags, startId)
        if (intent?.action == "reconnect") { socket?.close(1000, "settings changed"); return START_STICKY }
        if (intent?.action == "send") {
            val sent = socket?.send(intent.getStringExtra("json") ?: "{}") ?: false
            if (!sent) { Hub.withdrawing = false; Hub.note = "Start the camera first, then try again."; Hub.changed() }
            return START_STICKY
        }
        if (running) return START_STICKY
        running = true
        goForeground()
        holdLocks()
        openCamera()
        connect()
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        socket?.close(1000, "stopped")
        wake?.takeIf { it.isHeld }?.release()
        wifi?.takeIf { it.isHeld }?.release()
        Hub.state = Hub.State.OFF; Hub.changed()
        super.onDestroy()
    }

    private fun goForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("live", "Camera live", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(this, "live")
            .setSmallIcon(R.drawable.ic_tab_camera)
            .setContentTitle("Spotcheck camera is live")
            .setContentText("It takes a photo only when someone pays for an answer.")
            .setContentIntent(open).setOngoing(true).build()
        if (Build.VERSION.SDK_INT >= 30) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA) else startForeground(1, n)
    }

    private fun holdLocks() {
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "spotcheck:camera").apply { acquire() }
        @Suppress("DEPRECATION")
        wifi = (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager)
            .createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "spotcheck:camera").apply { acquire() }
    }

    private fun openCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = future.get()
            capture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY).build()
            provider.unbindAll()
            provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, Hub.preview, capture)
        }, ContextCompat.getMainExecutor(this))
    }

    private fun connect() {
        if (!running) return
        Hub.state = Hub.State.CONNECTING; Hub.changed()
        socket = http.newWebSocket(Request.Builder().url(SERVER).build(), object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                val hello = JSONObject().put("type", "hello").put("label", prefs.getString("label", "")).put("pair", prefs.getString("pair", ""))
                prefs.getString("payTo", "")?.takeIf { it.isNotEmpty() }?.let { hello.put("payTo", it) }
                ws.send(hello.toString())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                val msg = JSONObject(text)
                when (msg.optString("type")) {
                    "ready" -> {
                        Hub.state = Hub.State.LIVE; Hub.problem = null; Hub.payTo = msg.optString("payTo").ifEmpty { null }
                        Hub.account = msg.optString("account").ifEmpty { null }
                        msg.optString("reserve").toLongOrNull()?.let { Hub.reserve = it }
                        msg.optString("fee").toLongOrNull()?.let { Hub.fee = it }
                        Hub.changed()
                    }
                    "frame" -> main.post { sendPhoto(ws, msg.getString("id")) }
                    "preview" -> { Hub.note = if (msg.optBoolean("ok")) "Preview still updated. Agents now see the new view." else "Could not update the preview: ${msg.optString("error")}"; Hub.changed() }
                    "withdrawn" -> {
                        Hub.withdrawing = false
                        Hub.note = if (msg.optBoolean("ok")) "Sent %.4f HBAR to %s".format(msg.optString("tinybars").toLong() / 1e8, msg.optString("to"))
                            else msg.optString("error")
                        Hub.changed()
                    }
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                ws.close(code, null)
                if (code == 4001) {
                    Hub.problem = "Wrong camera name or pairing code."; Hub.changed()
                    main.post { stopSelf() }
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) { retry(0) }
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) { retry(5_000) }
        })
    }

    private fun retry(delay: Long) {
        main.post {
            if (!running) return@post
            Hub.state = Hub.State.CONNECTING; Hub.changed()
            main.postDelayed({ connect() }, delay)
        }
    }

    // One photo per paid question: taken now, scaled to 768 px, sent as a JPEG.
    private fun sendPhoto(ws: WebSocket, id: String) {
        val c = capture ?: return
        c.takePicture(work, object : ImageCapture.OnImageCapturedCallback() {
            override fun onCaptureSuccess(image: ImageProxy) {
                try {
                    val (jpeg, bitmap) = shrink(image)
                    ws.send(JSONObject().put("type", "frame").put("id", id).put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP)).toString())
                    Hub.answered++; Hub.lastPhoto = bitmap; Hub.lastAt = System.currentTimeMillis(); Hub.changed()
                } finally { image.close() }
            }
            override fun onError(e: ImageCaptureException) { Hub.problem = "Could not take a photo: ${e.message}"; Hub.changed() }
        })
    }

    private fun shrink(image: ImageProxy): Pair<ByteArray, Bitmap> {
        val buffer = image.planes[0].buffer
        val bytes = ByteArray(buffer.remaining()).also { buffer.get(it) }
        val full = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val scale = 768f / maxOf(full.width, full.height)
        val matrix = Matrix().apply { postScale(scale, scale); postRotate(image.imageInfo.rotationDegrees.toFloat()) }
        val small = Bitmap.createBitmap(full, 0, 0, full.width, full.height, matrix, true)
        return ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray() to small
    }
}
