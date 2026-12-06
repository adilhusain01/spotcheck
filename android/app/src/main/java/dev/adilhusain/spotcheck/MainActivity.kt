package dev.adilhusain.spotcheck

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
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
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// A spare phone as a Spotcheck camera, in three tabs: Camera shows what the phone sees and sends,
// Earnings shows the Hedera account that gets paid and what has come in, Settings holds the pairing.
// Photos go to the server over a secure socket, one per paid question, on Wi-Fi or mobile data.
class MainActivity : ComponentActivity() {
    private val server = "wss://spotcheck-api.adilhusain.dev/ws/camera"
    private val mirror = "https://testnet.mirrornode.hedera.com/api/v1"
    private val hederaId = Regex("^0\\.0\\.\\d{1,10}$")
    private val router = "0.0.11753316" // the Spotcheck router on testnet, which pays cameras for answers

    private val paper = Color.parseColor("#EEF0EC")
    private val card = Color.parseColor("#E5E8E3")
    private val field = Color.parseColor("#F6F7F4")
    private val ink = Color.parseColor("#161B1E")
    private val soft = Color.parseColor("#444C51")
    private val faint = Color.parseColor("#5F686D")
    private val line = Color.parseColor("#C7CDC6")
    private val signal = Color.parseColor("#D4541C")
    private val ok = Color.parseColor("#2F7A4F")

    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private val clock = SimpleDateFormat("HH:mm:ss", Locale.getDefault())
    private var socket: WebSocket? = null
    private var running = false
    private var live = false
    private var answered = 0
    private var serverPayTo: String? = null
    private var imageCapture: ImageCapture? = null
    private val prefs by lazy { getPreferences(MODE_PRIVATE) }
    private val dp by lazy { resources.displayMetrics.density }
    private fun px(v: Int) = (v * dp).toInt()

    // Camera tab
    private lateinit var preview: PreviewView
    private lateinit var badge: TextView
    private lateinit var lastPhoto: ImageView
    private lateinit var activity: TextView
    private lateinit var startKey: Button
    // Earnings tab
    private lateinit var balance: TextView
    private lateinit var accountLine: TextView
    private lateinit var payToInput: EditText
    private lateinit var payments: LinearLayout
    // Settings tab
    private lateinit var labelInput: EditText
    private lateinit var pairInput: EditText

    private val tabs = mutableListOf<View>()
    private val tabKeys = mutableListOf<TextView>()

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) openCamera() else setActivity("Spotcheck needs the camera to answer questions.")
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(buildShell())
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = true; isAppearanceLightNavigationBars = true
        }
        val paired = !prefs.getString("label", "").isNullOrBlank() && !prefs.getString("pair", "").isNullOrBlank()
        show(if (paired) 0 else 2)
        if (paired) toggle() // a paired spare phone goes live on its own whenever the app opens
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) openCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
        refreshEarnings()
        main.postDelayed(object : Runnable { override fun run() { refreshEarnings(); main.postDelayed(this, 30_000) } }, 30_000)
    }

    override fun onDestroy() {
        running = false
        socket?.close(1000, "app closed")
        super.onDestroy()
    }

    // ---------- Layout ----------

    private fun buildShell(): View {
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setBackgroundColor(paper); fitsSystemWindows = true }
        val pages = FrameLayout(this)
        tabs += buildCameraTab(); tabs += buildEarningsTab(); tabs += buildSettingsTab()
        tabs.forEach { pages.addView(it, FrameLayout.LayoutParams(-1, -1)) }
        root.addView(pages, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(-1, px(1)))
        val bar = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(paper) }
        val icons = listOf(R.drawable.ic_tab_camera, R.drawable.ic_tab_wallet, R.drawable.ic_tab_settings)
        listOf("Camera", "Earnings", "Settings").forEachIndexed { i, name ->
            val key = TextView(this).apply {
                text = name; textSize = 12f; gravity = Gravity.CENTER; setPadding(0, px(10), 0, px(10))
                setCompoundDrawablesWithIntrinsicBounds(0, icons[i], 0, 0); compoundDrawablePadding = px(4)
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setOnClickListener { show(i) }
            }
            tabKeys += key
            bar.addView(key, LinearLayout.LayoutParams(0, -2, 1f))
        }
        root.addView(bar, LinearLayout.LayoutParams(-1, -2))
        return root
    }

    private fun show(i: Int) {
        tabs.forEachIndexed { n, v -> v.visibility = if (n == i) View.VISIBLE else View.GONE }
        tabKeys.forEachIndexed { n, k ->
            val on = n == i
            k.setTextColor(if (on) ink else faint)
            k.compoundDrawables[1]?.mutate()?.setTint(if (on) ink else faint)
            k.background = if (on) topLine() else null // a 3 dp orange line along the top of the selected tab
        }
        if (i == 1) refreshEarnings()
    }

    private fun topLine() = android.graphics.drawable.LayerDrawable(arrayOf(
        GradientDrawable().apply { setColor(paper) },
        GradientDrawable().apply { setColor(signal) },
    )).apply { setLayerHeight(1, px(3)); setLayerGravity(1, Gravity.TOP) }

    private fun rounded(color: Int, radius: Int = 10, stroke: Int? = null) = GradientDrawable().apply {
        cornerRadius = radius * dp; setColor(color); if (stroke != null) setStroke(px(1), stroke)
    }

    private fun heading(text: String) = TextView(this).apply {
        this.text = text; textSize = 26f; setTextColor(ink); letterSpacing = -0.02f
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
    }

    private fun small(text: String, color: Int = faint, top: Int = 0) = TextView(this).apply {
        this.text = text; textSize = 13f; setTextColor(color); setPadding(0, px(top), 0, 0)
    }

    private fun input(hint: String): EditText = EditText(this).apply {
        this.hint = hint; textSize = 16f; setTextColor(ink); setHintTextColor(Color.parseColor("#7F898F"))
        setPadding(px(12), px(11), px(12), px(11)); isSingleLine = true; typeface = Typeface.MONOSPACE
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        background = rounded(field, 8, line)
    }

    private fun key(text: String, solid: Boolean = true, onClick: () -> Unit) = Button(this).apply {
        this.text = text; isAllCaps = false; textSize = 15f; stateListAnimator = null
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        setTextColor(if (solid) paper else ink)
        background = if (solid) rounded(ink, 8) else GradientDrawable().apply { cornerRadius = 8 * dp; setStroke((1.5f * dp).toInt(), ink) }
        setOnClickListener { onClick() }
    }

    private fun page(build: LinearLayout.() -> Unit): View {
        val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(px(20), px(20), px(20), px(28)); build() }
        return ScrollView(this).apply { setBackgroundColor(paper); addView(column) }
    }

    // Camera: the picture fills the tab; what the phone is doing sits over it.
    private fun buildCameraTab(): View {
        val frame = FrameLayout(this).apply { setBackgroundColor(ink) }
        preview = PreviewView(this).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE // a TextureView: sits under overlays and shows in screenshots
        }
        frame.addView(preview, FrameLayout.LayoutParams(-1, -1))

        badge = TextView(this).apply {
            textSize = 13f; typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setPadding(px(10), px(6), px(12), px(6))
        }
        frame.addView(badge, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.START).apply { setMargins(px(16), px(16), 0, 0) })

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setPadding(px(14), px(14), px(14), px(14))
            background = rounded(Color.argb(235, 22, 27, 30), 12)
        }
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        lastPhoto = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP; clipToOutline = true; background = rounded(Color.parseColor("#2A3237"), 6)
        }
        row.addView(lastPhoto, LinearLayout.LayoutParams(px(64), px(64)))
        val words = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(px(12), 0, 0, 0) }
        words.addView(TextView(this).apply { text = "Last photo sent"; textSize = 12f; setTextColor(Color.parseColor("#A9B3B8")) })
        activity = TextView(this).apply { textSize = 15f; setTextColor(paper); setPadding(0, px(2), 0, 0) }
        words.addView(activity)
        row.addView(words, LinearLayout.LayoutParams(0, -2, 1f))
        panel.addView(row)
        startKey = Button(this).apply {
            isAllCaps = false; textSize = 15f; stateListAnimator = null
            typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setOnClickListener { toggle() }
        }
        panel.addView(startKey, LinearLayout.LayoutParams(-1, px(48)).apply { topMargin = px(12) })
        frame.addView(panel, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { setMargins(px(12), 0, px(12), px(12)) })
        renderCamera()
        setActivity("Nothing sent yet. Each paid question takes one photo.")
        return frame
    }

    private fun renderCamera() {
        val (text, dot, bg) = when {
            live -> Triple("Live · ${prefs.getString("label", "")}", Color.parseColor("#5FD38D"), Color.argb(220, 22, 27, 30))
            running -> Triple("Connecting", Color.parseColor("#F0B252"), Color.argb(220, 22, 27, 30))
            else -> Triple("Offline", Color.parseColor("#A9B3B8"), Color.argb(220, 22, 27, 30))
        }
        badge.text = "●  $text"
        badge.setTextColor(paper)
        badge.background = rounded(bg, 6)
        val span = android.text.SpannableString(badge.text)
        span.setSpan(android.text.style.ForegroundColorSpan(dot), 0, 1, 0)
        badge.text = span
        startKey.text = if (running) "Stop camera" else "Start camera"
        startKey.setTextColor(if (running) paper else ink)
        startKey.background = if (running) GradientDrawable().apply { cornerRadius = 8 * dp; setStroke((1.5f * dp).toInt(), paper) } else rounded(paper, 8)
    }

    // Earnings: where the money goes and what has come in, read from Hedera's public mirror node.
    private fun buildEarningsTab(): View = page {
        addView(heading("Earnings"))
        addView(small("Every paid answer from this camera is sent to this account on Hedera testnet.", soft, 6))
        val box = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL; setPadding(px(16), px(16), px(16), px(16)); background = rounded(card, 10, line)
        }
        box.addView(small("Balance"))
        balance = TextView(this@MainActivity).apply {
            text = "–"; textSize = 38f; setTextColor(ink); letterSpacing = -0.02f; typeface = Typeface.create("sans-serif", Typeface.BOLD)
        }
        box.addView(balance)
        accountLine = TextView(this@MainActivity).apply { textSize = 13f; setTextColor(soft); typeface = Typeface.MONOSPACE; setPadding(0, px(4), 0, 0) }
        box.addView(accountLine)
        addView(box, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(16) })

        addView(small("Your Hedera account", soft, 20))
        payToInput = input("0.0.1234567").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setText(prefs.getString("payTo", ""))
        }
        addView(payToInput, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(6) })
        addView(small("Leave it empty and payments go to the camera's own account. Get a testnet account at portal.hedera.com.", faint, 6))
        addView(key("Save account") { savePayTo() }, LinearLayout.LayoutParams(-1, px(48)).apply { topMargin = px(12) })

        addView(small("Payments received", soft, 24))
        payments = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        addView(payments)
    }

    // Settings: the pairing the operator gives, and where photos go.
    private fun buildSettingsTab(): View = page {
        addView(heading("Settings"))
        addView(small("The operator gives you a camera name and a pairing code.", soft, 6))
        addView(small("Camera name", soft, 20))
        labelInput = input("phone-1").apply { setText(prefs.getString("label", "")) }
        addView(labelInput, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(6) })
        addView(small("Pairing code", soft, 16))
        pairInput = input("8 letters and numbers").apply { setText(prefs.getString("pair", "")) }
        addView(pairInput, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(6) })
        addView(key("Save and go to camera") { savePairing() }, LinearLayout.LayoutParams(-1, px(48)).apply { topMargin = px(16) })

        addView(small("Server", soft, 28))
        addView(TextView(this@MainActivity).apply { text = server; textSize = 13f; setTextColor(ink); typeface = Typeface.MONOSPACE; setPadding(0, px(4), 0, 0) })
        addView(small("Photos travel over an encrypted connection the phone opens itself, on Wi-Fi or mobile data. No ports to open.", faint, 6))
        addView(small("Privacy", soft, 20))
        addView(small("The phone sends a photo only when someone pays for an answer. Answers count people and never describe them.", faint, 4))
        addView(small("Spotcheck Camera ${packageManager.getPackageInfo(packageName, 0).versionName}", faint, 28))
    }

    // ---------- Behaviour ----------

    private fun savePairing() {
        val l = labelInput.text.toString().trim(); val p = pairInput.text.toString().trim()
        if (l.isEmpty() || p.isEmpty()) return toast("Type the camera name and pairing code.")
        prefs.edit().putString("label", l).putString("pair", p).apply()
        hideKeyboard()
        show(0)
        if (running) reconnect() else toggle()
    }

    private fun savePayTo() {
        val id = payToInput.text.toString().trim()
        if (id.isNotEmpty() && !hederaId.matches(id)) return toast("A Hedera account looks like 0.0.1234567.")
        prefs.edit().putString("payTo", id).apply()
        hideKeyboard()
        toast(if (id.isEmpty()) "Payments go to the camera's own account." else "Saved. Payments go to $id.")
        if (running) reconnect()
        refreshEarnings()
    }

    private fun toggle() {
        if (running) {
            running = false; live = false
            socket?.close(1000, "stopped")
            renderCamera()
            return
        }
        if (prefs.getString("label", "").isNullOrBlank() || prefs.getString("pair", "").isNullOrBlank()) {
            toast("Pair the camera in Settings first."); show(2); return
        }
        running = true
        connect()
    }

    private fun reconnect() { live = false; socket?.close(1000, "settings changed") /* onClosed reconnects */ }

    private fun connect() {
        if (!running) return
        renderCamera()
        socket = http.newWebSocket(Request.Builder().url(server).build(), object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                val hello = JSONObject().put("type", "hello").put("label", prefs.getString("label", "")).put("pair", prefs.getString("pair", ""))
                prefs.getString("payTo", "")?.takeIf { it.isNotEmpty() }?.let { hello.put("payTo", it) }
                ws.send(hello.toString())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                val msg = JSONObject(text)
                when (msg.optString("type")) {
                    "ready" -> main.post { live = true; serverPayTo = msg.optString("payTo").ifEmpty { null }; renderCamera(); refreshEarnings() }
                    "frame" -> main.post { sendPhoto(ws, msg.getString("id")) }
                }
            }

            override fun onClosing(ws: WebSocket, code: Int, reason: String) {
                ws.close(code, null)
                if (code == 4001) main.post {
                    running = false; live = false; renderCamera()
                    toast("Wrong camera name or pairing code."); show(2)
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) = retry(0)
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) = retry(5_000)
        })
    }

    private fun retry(delay: Long) {
        main.post {
            live = false; renderCamera()
            if (running) main.postDelayed({ connect() }, delay)
        }
    }

    // One photo per paid question: taken now, scaled to 768 px, sent as a JPEG, and shown on the Camera tab.
    private fun sendPhoto(ws: WebSocket, id: String) {
        val capture = imageCapture ?: run { setActivity("The camera is not open."); return }
        capture.takePicture(work, object : ImageCapture.OnImageCapturedCallback() {
            override fun onCaptureSuccess(image: ImageProxy) {
                try {
                    val (jpeg, bitmap) = shrink(image)
                    ws.send(JSONObject().put("type", "frame").put("id", id).put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP)).toString())
                    answered++
                    main.post {
                        lastPhoto.setImageBitmap(bitmap)
                        setActivity("${clock.format(Date())} · $answered paid ${if (answered == 1) "question" else "questions"} answered")
                    }
                    main.postDelayed({ refreshEarnings() }, 8_000)
                } finally { image.close() }
            }
            override fun onError(e: ImageCaptureException) { setActivity("Could not take a photo: ${e.message}") }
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

    // The account that is actually paid: the one typed in, or the camera's own as the server reported it.
    private fun paidAccount(): String? = prefs.getString("payTo", "")?.takeIf { hederaId.matches(it) } ?: serverPayTo

    private fun refreshEarnings() {
        val id = paidAccount()
        if (id == null) {
            balance.text = "–"; accountLine.text = "Start the camera to see where payments go."; return
        }
        accountLine.text = if (id == prefs.getString("payTo", "")) id else "$id · the camera's own account"
        get("$mirror/balances?account.id=$id") { body ->
            val list = body.optJSONArray("balances") ?: return@get
            if (list.length() > 0) balance.text = "%.2f HBAR".format(list.getJSONObject(0).getLong("balance") / 1e8)
        }
        get("$mirror/transactions?account.id=$id&transactiontype=CRYPTOTRANSFER&result=success&order=desc&limit=25") { body ->
            val txs = body.optJSONArray("transactions") ?: return@get
            payments.removeAllViews()
            var shown = 0
            for (i in 0 until txs.length()) {
                val tx = txs.getJSONObject(i)
                val transfers = tx.getJSONArray("transfers")
                // The sender is whoever paid the most; a smaller debit is just the network fee.
                var amount = 0L; var from = ""; var sent = 0L
                for (j in 0 until transfers.length()) {
                    val t = transfers.getJSONObject(j)
                    val acct = t.getString("account"); val amt = t.getLong("amount")
                    if (acct == id) amount += amt
                    else if (amt < sent) { sent = amt; from = acct }
                }
                if (amount <= 0) continue
                payments.addView(paymentRow(amount, from, tx.getString("consensus_timestamp"), tx.getString("transaction_id")))
                if (++shown == 12) break
            }
            if (shown == 0) payments.addView(small("No payments yet.", faint, 8))
        }
    }

    private fun paymentRow(amount: Long, from: String, at: String, txId: String): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, px(12), 0, px(12))
            setOnClickListener { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://hashscan.io/testnet/transaction/$txId"))) }
        }
        val left = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        left.addView(TextView(this).apply { text = if (from == router) "Spotcheck router" else "from $from"; textSize = 14f; setTextColor(ink) })
        left.addView(small(SimpleDateFormat("d MMM, HH:mm", Locale.getDefault()).format(Date((at.substringBefore('.').toLong()) * 1000)), faint, 2))
        row.addView(left, LinearLayout.LayoutParams(0, -2, 1f))
        row.addView(TextView(this).apply {
            text = "+%.2f HBAR".format(amount / 1e8); textSize = 15f; setTextColor(ok); typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        })
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(View(this@MainActivity).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(-1, px(1)))
            addView(row)
        }
    }

    private fun get(url: String, then: (JSONObject) -> Unit) {
        http.newCall(Request.Builder().url(url).build()).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {}
            override fun onResponse(call: Call, response: Response) {
                val text = response.body?.string() ?: return
                runCatching { JSONObject(text) }.getOrNull()?.let { json -> main.post { then(json) } }
            }
        })
    }

    private fun setActivity(text: String) { main.post { activity.text = text } }
    private fun toast(text: String) = android.widget.Toast.makeText(this, text, android.widget.Toast.LENGTH_SHORT).show()
    private fun hideKeyboard() {
        (getSystemService(INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager)
            .hideSoftInputFromWindow(window.decorView.windowToken, 0)
    }
}
