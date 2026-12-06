package dev.adilhusain.spotcheck

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// A spare phone as a Spotcheck camera. It keeps the camera open, joins the server with its camera
// name and pairing code, and sends one fresh photo each time someone pays for an answer. Payments go
// to the Hedera account typed in here; the balance shown is read from Hedera's public mirror node.
class MainActivity : ComponentActivity() {
    private val server = "wss://spotcheck-api.adilhusain.dev/ws/camera"
    private val mirror = "https://testnet.mirrornode.hedera.com/api/v1/balances?account.id="

    private val paper = Color.parseColor("#EEF0EC")
    private val ink = Color.parseColor("#161B1E")
    private val soft = Color.parseColor("#444C51")
    private val line = Color.parseColor("#C7CDC6")
    private val signal = Color.parseColor("#D4541C")
    private val ok = Color.parseColor("#2F7A4F")

    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var socket: WebSocket? = null
    private var running = false
    private var photosSent = 0
    private var imageCapture: ImageCapture? = null

    private lateinit var preview: PreviewView
    private lateinit var label: EditText
    private lateinit var pair: EditText
    private lateinit var payTo: EditText
    private lateinit var start: Button
    private lateinit var status: TextView
    private lateinit var earned: TextView

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) openCamera() else say("Spotcheck needs the camera to answer questions.", signal)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = paper
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        setContentView(buildScreen())
        val prefs = getPreferences(MODE_PRIVATE)
        label.setText(prefs.getString("label", ""))
        pair.setText(prefs.getString("pair", ""))
        payTo.setText(prefs.getString("payTo", ""))
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
        pollBalance()
    }

    override fun onDestroy() {
        running = false
        socket?.close(1000, "app closed")
        super.onDestroy()
    }

    private fun buildScreen(): View {
        val dp = resources.displayMetrics.density
        fun px(v: Int) = (v * dp).toInt()
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(px(20), px(20), px(20), px(28))
            setBackgroundColor(paper)
        }
        column.addView(TextView(this).apply {
            text = "Spotcheck Camera"
            textSize = 26f; setTextColor(ink); typeface = Typeface.create("sans-serif", Typeface.BOLD)
            letterSpacing = -0.02f
        })
        column.addView(TextView(this).apply {
            text = "Point this phone at a place. Agents pay to ask what it sees, and you get paid on Hedera."
            textSize = 15f; setTextColor(soft); setPadding(0, px(6), 0, px(16))
        })
        preview = PreviewView(this).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            clipToOutline = true
            background = GradientDrawable().apply { cornerRadius = 10 * dp; setColor(ink) }
        }
        column.addView(preview, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, px(260)))

        fun field(title: String, hint: String, numbers: Boolean = false): EditText {
            column.addView(TextView(this).apply {
                text = title; textSize = 13f; setTextColor(soft); setPadding(0, px(16), 0, px(6))
            })
            val input = EditText(this).apply {
                this.hint = hint; textSize = 16f; setTextColor(ink); setHintTextColor(Color.parseColor("#7F898F"))
                setPadding(px(12), px(10), px(12), px(10)); isSingleLine = true
                inputType = if (numbers) InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                typeface = Typeface.MONOSPACE
                background = GradientDrawable().apply { cornerRadius = 8 * dp; setColor(Color.parseColor("#F6F7F4")); setStroke(px(1), line) }
            }
            column.addView(input, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            return input
        }
        label = field("Camera name", "phone-1")
        pair = field("Pairing code", "from the operator")
        payTo = field("Hedera account that gets paid", "0.0.1234567", numbers = true)

        start = Button(this).apply {
            text = "Start camera"; isAllCaps = false; textSize = 16f; setTextColor(paper)
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL); stateListAnimator = null
            background = GradientDrawable().apply { cornerRadius = 8 * dp; setColor(ink) }
            setOnClickListener { toggle() }
        }
        column.addView(start, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, px(52)).apply { topMargin = px(20) })
        status = TextView(this).apply { textSize = 15f; setTextColor(soft); setPadding(0, px(14), 0, 0); text = "Not connected." }
        column.addView(status)
        earned = TextView(this).apply {
            textSize = 15f; setTextColor(ink); typeface = Typeface.MONOSPACE; setPadding(0, px(8), 0, 0); gravity = Gravity.START
        }
        column.addView(earned)
        return ScrollView(this).apply { setBackgroundColor(paper); fitsSystemWindows = true; addView(column) } // clear of the status bar
    }

    private fun openCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = future.get()
            val shown = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            imageCapture = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY).build()
            provider.unbindAll()
            provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, shown, imageCapture)
        }, ContextCompat.getMainExecutor(this))
    }

    private fun toggle() {
        if (running) {
            running = false
            socket?.close(1000, "stopped")
            start.text = "Start camera"
            say("Stopped.", soft)
            return
        }
        val id = payTo.text.toString().trim()
        if (label.text.isBlank() || pair.text.isBlank()) return say("Type the camera name and pairing code.", signal)
        if (id.isNotEmpty() && !Regex("^0\\.0\\.\\d{1,10}$").matches(id)) return say("A Hedera account looks like 0.0.1234567.", signal)
        getPreferences(MODE_PRIVATE).edit()
            .putString("label", label.text.toString().trim()).putString("pair", pair.text.toString().trim()).putString("payTo", id).apply()
        running = true
        start.text = "Stop camera"
        connect()
    }

    private fun connect() {
        if (!running) return
        say("Connecting...", soft)
        socket = http.newWebSocket(Request.Builder().url(server).build(), object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                val hello = JSONObject().put("type", "hello").put("label", label.text.toString().trim()).put("pair", pair.text.toString().trim())
                val id = payTo.text.toString().trim()
                if (id.isNotEmpty()) hello.put("payTo", id)
                ws.send(hello.toString())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                val msg = JSONObject(text)
                when (msg.optString("type")) {
                    "ready" -> say("Live. Payments go to ${msg.optString("payTo", "the camera's account")}.", ok)
                    "frame" -> main.post { sendPhoto(ws, msg.getString("id")) }
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                ws.close(code, null)
                if (code == 4001) {
                    running = false
                    main.post { start.text = "Start camera" }
                    say("Wrong camera name or pairing code.", signal)
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) = retry()
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) = retry()
        })
    }

    private fun retry() {
        if (!running) return
        say("Connection lost, trying again in 5 seconds.", signal)
        main.postDelayed({ connect() }, 5_000)
    }

    // One photo per paid question: taken now, scaled to 768 px wide, sent as a JPEG.
    private fun sendPhoto(ws: WebSocket, id: String) {
        val capture = imageCapture ?: return say("The camera is not open.", signal)
        capture.takePicture(work, object : ImageCapture.OnImageCapturedCallback() {
            override fun onCaptureSuccess(image: ImageProxy) {
                try {
                    val jpeg = shrink(image)
                    ws.send(JSONObject().put("type", "frame").put("id", id).put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP)).toString())
                    photosSent++
                    say("Live. Answered $photosSent paid ${if (photosSent == 1) "question" else "questions"}.", ok)
                    main.postDelayed({ pollBalanceOnce() }, 6_000)
                } finally { image.close() }
            }

            override fun onError(e: ImageCaptureException) = say("Could not take a photo: ${e.message}", signal)
        })
    }

    private fun shrink(image: ImageProxy): ByteArray {
        val buffer = image.planes[0].buffer
        val bytes = ByteArray(buffer.remaining()).also { buffer.get(it) }
        val full = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        val scale = 768f / maxOf(full.width, full.height)
        val matrix = Matrix().apply { postScale(scale, scale); postRotate(image.imageInfo.rotationDegrees.toFloat()) }
        val small = Bitmap.createBitmap(full, 0, 0, full.width, full.height, matrix, true)
        return ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
    }

    private fun pollBalance() {
        pollBalanceOnce()
        main.postDelayed({ pollBalance() }, 30_000)
    }

    private fun pollBalanceOnce() {
        val id = payTo.text.toString().trim()
        if (!Regex("^0\\.0\\.\\d{1,10}$").matches(id)) { earned.text = ""; return }
        http.newCall(Request.Builder().url(mirror + id).build()).enqueue(object : okhttp3.Callback {
            override fun onFailure(call: okhttp3.Call, e: java.io.IOException) {}
            override fun onResponse(call: okhttp3.Call, response: Response) {
                val body = response.body?.string() ?: return
                val balances = JSONObject(body).optJSONArray("balances") ?: return
                if (balances.length() == 0) return
                val hbar = balances.getJSONObject(0).getLong("balance") / 1e8
                main.post { earned.text = "Balance of $id: ${"%.2f".format(hbar)} HBAR" }
            }
        })
    }

    private fun say(text: String, color: Int) {
        main.post { status.text = text; status.setTextColor(color) }
    }
}
