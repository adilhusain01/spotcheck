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
import android.os.Build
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
import android.widget.SeekBar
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

    private val http = OkHttpClient()
    private val main = Handler(Looper.getMainLooper())
    private val clock = SimpleDateFormat("HH:mm:ss", Locale.getDefault())
    private val render = { renderCamera() }
    // Shared with the camera service. The first build kept these in the activity's own file; carry them over once.
    private val prefs by lazy {
        getSharedPreferences("camera", MODE_PRIVATE).also { shared ->
            val old = getPreferences(MODE_PRIVATE)
            if (!shared.contains("label") && old.contains("label")) shared.edit()
                .putString("label", old.getString("label", "")).putString("pair", old.getString("pair", ""))
                .putString("payTo", old.getString("payTo", "")).apply()
        }
    }
    private val dp by lazy { resources.displayMetrics.density }
    private fun px(v: Int) = (v * dp).toInt()

    // Camera tab
    private lateinit var preview: PreviewView
    private lateinit var badge: TextView
    private lateinit var lastPhoto: ImageView
    private lateinit var activity: TextView
    private lateinit var startKey: Button
    private lateinit var retakeKey: Button
    private lateinit var withdrawInput: EditText
    private lateinit var amountText: TextView
    private lateinit var amountSlider: SeekBar
    private lateinit var calc: LinearLayout
    private lateinit var withdrawKey: Button
    private lateinit var withdrawHint: TextView
    private var camBalance = -1L // the camera's own account, in tinybars; -1 until read
    private var chosen = 0L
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

    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted[Manifest.permission.CAMERA] == true) startIfPaired() else setActivity("Spotcheck needs the camera to answer questions.")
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
        val wanted = listOfNotNull(Manifest.permission.CAMERA, if (Build.VERSION.SDK_INT >= 33) Manifest.permission.POST_NOTIFICATIONS else null)
        if (wanted.all { ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED }) startIfPaired()
        else askPermissions.launch(wanted.toTypedArray())
        refreshEarnings()
        main.postDelayed(object : Runnable { override fun run() { refreshEarnings(); main.postDelayed(this, 30_000) } }, 30_000)
    }

    // The camera keeps running in its service; the screen only shows it while visible.
    override fun onStart() {
        super.onStart()
        Hub.listen(render); Hub.preview.surfaceProvider = preview.surfaceProvider; renderCamera()
    }

    override fun onStop() {
        Hub.unlisten(render); Hub.preview.surfaceProvider = null
        super.onStop()
    }

    // A paired spare phone goes live on its own whenever the app opens.
    private fun startIfPaired() {
        if (!prefs.getString("label", "").isNullOrBlank() && !prefs.getString("pair", "").isNullOrBlank() && Hub.state == Hub.State.OFF) CameraService.start(this)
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
        retakeKey = Button(this).apply {
            text = "Update preview still"; isAllCaps = false; textSize = 14f; stateListAnimator = null; setTextColor(paper)
            background = GradientDrawable().apply { cornerRadius = 8 * dp; setStroke((1 * dp).toInt(), Color.parseColor("#55606A")) }
            setOnClickListener {
                CameraService.send(this@MainActivity, JSONObject().put("type", "retake").toString())
                toast("Taking a new preview still…")
            }
        }
        panel.addView(retakeKey, LinearLayout.LayoutParams(-1, px(44)).apply { topMargin = px(8) })
        frame.addView(panel, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { setMargins(px(12), 0, px(12), px(12)) })
        return frame
    }

    private fun renderCamera() {
        Hub.note?.let {
            toast(it)
            if (it.startsWith("Sent ")) { chosen = 0; amountSlider.progress = 0 }
            Hub.note = null
            refreshEarnings()
            main.postDelayed({ refreshEarnings() }, 6_000) // the mirror node takes a few seconds to show a new transfer
        }
        val running = Hub.state != Hub.State.OFF
        updateWithdraw()
        retakeKey.isEnabled = Hub.state == Hub.State.LIVE
        retakeKey.alpha = if (retakeKey.isEnabled) 1f else 0.45f
        val (text, dot, bg) = when (Hub.state) {
            Hub.State.LIVE -> Triple("Live · ${prefs.getString("label", "")}", Color.parseColor("#5FD38D"), Color.argb(220, 22, 27, 30))
            Hub.State.CONNECTING -> Triple("Connecting", Color.parseColor("#F0B252"), Color.argb(220, 22, 27, 30))
            Hub.State.OFF -> Triple("Off", Color.parseColor("#A9B3B8"), Color.argb(220, 22, 27, 30))
        }
        Hub.lastPhoto?.let { lastPhoto.setImageBitmap(it) }
        activity.text = Hub.problem ?: if (Hub.answered == 0) "Nothing sent yet. Each paid question takes one photo."
            else "${clock.format(Date(Hub.lastAt))} · ${Hub.answered} paid ${if (Hub.answered == 1) "question" else "questions"} answered"
        if (Hub.problem?.startsWith("Wrong") == true) show(2)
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

        addView(small("Withdraw", soft, 24))
        val wcard = LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.VERTICAL; setPadding(px(16), px(14), px(16), px(16)); background = rounded(card, 10, line)
        }
        wcard.addView(small("Recipient account"))
        withdrawInput = input("0.0.1234567").apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            addTextChangedListener(object : android.text.TextWatcher {
                override fun afterTextChanged(e: android.text.Editable?) = updateWithdraw()
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
            })
        }
        wcard.addView(withdrawInput, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(6) })
        wcard.addView(small("Amount", soft, 14))
        amountText = TextView(this@MainActivity).apply { textSize = 26f; setTextColor(ink); typeface = Typeface.create("sans-serif", Typeface.BOLD) }
        wcard.addView(amountText)
        amountSlider = SeekBar(this@MainActivity).apply {
            max = 1000
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(bar: SeekBar, p: Int, fromUser: Boolean) { if (fromUser) { if (available() > 0) pickShare(p) else bar.progress = 0 } }
                override fun onStartTrackingTouch(bar: SeekBar) {}
                override fun onStopTrackingTouch(bar: SeekBar) {}
            })
        }
        wcard.addView(amountSlider, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(6) })
        val chips = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.HORIZONTAL }
        for ((label, share) in listOf("25%" to 250, "50%" to 500, "75%" to 750, "Max" to 1000)) {
            chips.addView(TextView(this@MainActivity).apply {
                text = label; textSize = 13f; setTextColor(ink); gravity = Gravity.CENTER
                background = rounded(paper, 6, line); setPadding(0, px(8), 0, px(8))
                setOnClickListener { pickShare(share) }
            }, LinearLayout.LayoutParams(0, -2, 1f).apply { if (share != 250) marginStart = px(8) })
        }
        wcard.addView(chips, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(8) })
        calc = LinearLayout(this@MainActivity).apply { orientation = LinearLayout.VERTICAL }
        wcard.addView(calc, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(14) })
        withdrawKey = key("Withdraw") { withdraw() }
        wcard.addView(withdrawKey, LinearLayout.LayoutParams(-1, px(48)).apply { topMargin = px(14) })
        withdrawHint = small("", faint, 8)
        wcard.addView(withdrawHint)
        addView(wcard, LinearLayout.LayoutParams(-1, -2).apply { topMargin = px(6) })

        addView(small("History", soft, 24))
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

        addView(small("Running in the background", soft, 28))
        addView(small("The camera keeps answering with the screen off. Some phones still close it to save battery; this asks yours not to.", faint, 4))
        addView(key("Keep it running", solid = false) {
            startActivity(Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        }, LinearLayout.LayoutParams(-1, px(48)).apply { topMargin = px(10) })
        addView(small("Server", soft, 24))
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
        if (Hub.state != Hub.State.OFF) reconnect() else toggle()
    }

    private fun savePayTo() {
        val id = payToInput.text.toString().trim()
        if (id.isNotEmpty() && !hederaId.matches(id)) return toast("A Hedera account looks like 0.0.1234567.")
        prefs.edit().putString("payTo", id).apply()
        hideKeyboard()
        toast(if (id.isEmpty()) "Payments go to the camera's own account." else "Saved. Payments go to $id.")
        if (Hub.state != Hub.State.OFF) reconnect()
        refreshEarnings()
    }

    private fun toggle() {
        if (Hub.state != Hub.State.OFF) { CameraService.stop(this); return }
        if (prefs.getString("label", "").isNullOrBlank() || prefs.getString("pair", "").isNullOrBlank()) {
            toast("Pair the camera in Settings first."); show(2); return
        }
        Hub.problem = null
        CameraService.start(this)
    }

    private fun reconnect() = CameraService.reconnect(this)

    // What can leave the camera's account: its balance, less what it keeps for logging fees and this transfer's fee.
    private fun available() = if (camBalance < 0) 0L else maxOf(0L, camBalance - Hub.reserve - Hub.fee)

    private fun pickShare(share: Int) {
        val avail = available()
        if (avail <= 0 || Hub.withdrawing) { amountSlider.progress = 0; return updateWithdraw() }
        // Round down to 0.0001 HBAR so the amount never creeps over what is there; Max sends exactly all of it.
        chosen = if (share >= 1000) avail else (avail * share / 1000) / 10_000 * 10_000
        amountSlider.progress = share
        updateWithdraw()
    }

    private fun hb(t: Long) = "%.4f".format(t / 1e8)

    private fun calcRow(label: String, value: String, strong: Boolean = false) = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL; setPadding(0, px(3), 0, px(3))
        addView(TextView(this@MainActivity).apply { text = label; textSize = 13f; setTextColor(if (strong) ink else soft) }, LinearLayout.LayoutParams(0, -2, 1f))
        addView(TextView(this@MainActivity).apply {
            text = value; textSize = 13f; setTextColor(ink); typeface = if (strong) Typeface.create("sans-serif-medium", Typeface.NORMAL) else Typeface.MONOSPACE
        })
    }

    // Recomputes the calculator and decides whether the send button may be pressed, and if not, says why.
    private fun updateWithdraw() {
        if (!::withdrawKey.isInitialized) return
        val avail = available()
        if (chosen > avail) chosen = avail
        amountText.text = "${hb(chosen)} HBAR  ·  ${dollars(chosen)}"
        amountSlider.isEnabled = avail > 0 && !Hub.withdrawing
        if (avail <= 0 && amountSlider.progress != 0) amountSlider.progress = 0
        calc.removeAllViews()
        if (camBalance >= 0) {
            calc.addView(calcRow("Camera balance", "${hb(camBalance)} HBAR"))
            calc.addView(calcRow("Kept for logging fees", "−${hb(Hub.reserve)}"))
            calc.addView(calcRow("Network fee for this transfer", "−${hb(Hub.fee)}"))
            calc.addView(calcRow("Available to send", "${hb(avail)} HBAR · ${dollars(avail)}", true))
            calc.addView(calcRow("Camera keeps after", "${hb(camBalance - chosen)} HBAR"))
        }
        val to = withdrawInput.text.toString().trim()
        val reason = when {
            Hub.withdrawing -> "Sending… the balance updates when Hedera confirms."
            Hub.account == null -> "Start the camera to withdraw from its account."
            camBalance < 0 -> "Reading the balance…"
            avail <= 0 -> "Nothing to withdraw yet. The camera keeps ${hb(Hub.reserve)} HBAR for its logging fees."
            to.isEmpty() -> "Enter the account to send to."
            !hederaId.matches(to) -> "That is not a Hedera account. It looks like 0.0.1234567."
            to == Hub.account -> "That is the camera's own account. Send to a different one."
            chosen <= 0 -> "Move the slider or pick an amount."
            else -> null
        }
        withdrawKey.isEnabled = reason == null
        withdrawKey.alpha = if (reason == null) 1f else 0.4f
        withdrawKey.text = if (Hub.withdrawing) "Sending…" else if (chosen > 0) "Send ${hb(chosen)} HBAR (${dollars(chosen)})" else "Withdraw"
        withdrawHint.text = reason ?: "Goes to $to on Hedera testnet. Transfers can't be undone, so check the account."
    }

    private fun withdraw() {
        val to = withdrawInput.text.toString().trim()
        if (!hederaId.matches(to) || to == Hub.account || chosen <= 0 || chosen > available() || Hub.withdrawing) return updateWithdraw()
        hideKeyboard()
        Hub.withdrawing = true
        updateWithdraw()
        CameraService.send(this, JSONObject().put("type", "withdraw").put("to", to).put("amount", chosen.toString()).toString())
    }

    // The account that is actually paid: the one typed in, or the camera's own as the server reported it.
    private fun paidAccount(): String? = prefs.getString("payTo", "")?.takeIf { hederaId.matches(it) } ?: Hub.payTo

    private var usdPerHbar = 0.05 // replaced by the network's live rate
    private fun dollars(tinybars: Long): String {
        val u = Math.abs(tinybars) / 1e8 * usdPerHbar
        return "$" + if (u >= 1) "%.2f".format(u) else if (u >= 0.01) "%.3f".format(u) else "%.4f".format(u)
    }

    // History: every transaction on the account, in and out, newest first, each linked to HashScan.
    private fun refreshEarnings() {
        val id = paidAccount()
        if (id == null) {
            balance.text = "–"; accountLine.text = "Start the camera to see where payments go."; return
        }
        val whose = if (id == prefs.getString("payTo", "")) id else "$id · the camera's own account"
        Hub.account?.let { own ->
            get("$mirror/balances?account.id=$own") { b ->
                b.optJSONArray("balances")?.takeIf { it.length() > 0 }?.let { camBalance = it.getJSONObject(0).getLong("balance"); updateWithdraw() }
            }
        }
        get("$mirror/network/exchangerate") { body ->
            body.optJSONObject("current_rate")?.let { usdPerHbar = it.getDouble("cent_equivalent") / it.getDouble("hbar_equivalent") / 100 }
            get("$mirror/balances?account.id=$id") { b ->
                val list = b.optJSONArray("balances") ?: return@get
                if (list.length() > 0) {
                    val tiny = list.getJSONObject(0).getLong("balance")
                    balance.text = dollars(tiny)
                    accountLine.text = "%.4f HBAR · %s".format(tiny / 1e8, whose)
                }
            }
            get("$mirror/transactions?account.id=$id&result=success&order=desc&limit=40") { b -> showHistory(id, b) }
        }
    }

    private fun showHistory(id: String, body: JSONObject) {
        val txs = body.optJSONArray("transactions") ?: return
        payments.removeAllViews()
        var shown = 0
        for (i in 0 until txs.length()) {
            val tx = txs.getJSONObject(i)
            val transfers = tx.getJSONArray("transfers")
            var amount = 0L; var other = ""; var otherAmt = 0L
            for (j in 0 until transfers.length()) {
                val t = transfers.getJSONObject(j)
                val acct = t.getString("account"); val amt = t.getLong("amount")
                if (acct == id) amount += amt
                // The counterparty is whoever moved the most the other way; small entries are network fees.
                else if ((amount >= 0 && amt < otherAmt) || (amount < 0 && amt > otherAmt)) { otherAmt = amt; other = acct }
            }
            if (amount == 0L) continue
            val memo = String(android.util.Base64.decode(tx.optString("memo_base64", ""), android.util.Base64.DEFAULT))
            val title = when {
                tx.getString("name") == "CONSENSUSSUBMITMESSAGE" -> "Logged a signed answer on Hedera"
                tx.getString("name") == "CRYPTOCREATEACCOUNT" -> "Camera account opened"
                memo.startsWith("Spotcheck withdrawal") -> "Withdrawn to $other"
                memo.startsWith("Spotcheck float") -> "Top-up for logging fees"
                memo.startsWith("Spotcheck bond") -> "Honesty bond posted"
                memo.startsWith("Spotcheck refund") -> "Bond refunded to askers"
                amount > 0 && other == router -> "Paid for an answer"
                amount > 0 -> "Received from $other"
                else -> "Sent to $other"
            }
            payments.addView(paymentRow(amount, title, tx.getString("consensus_timestamp"), tx.getString("transaction_id")))
            if (++shown == 30) break
        }
        if (shown == 0) payments.addView(small("Nothing yet. Each paid answer shows up here.", faint, 8))
    }

    private fun paymentRow(amount: Long, title: String, at: String, txId: String): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, px(12), 0, px(12))
            setOnClickListener { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://hashscan.io/testnet/transaction/$txId"))) }
        }
        val left = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        left.addView(TextView(this).apply { text = title; textSize = 14f; setTextColor(ink) })
        left.addView(small(SimpleDateFormat("d MMM, HH:mm", Locale.getDefault()).format(Date((at.substringBefore('.').toLong()) * 1000)), faint, 2))
        row.addView(left, LinearLayout.LayoutParams(0, -2, 1f))
        val right = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.END }
        right.addView(TextView(this).apply {
            text = (if (amount > 0) "+" else "−") + dollars(amount); textSize = 15f
            setTextColor(if (amount > 0) ok else ink); typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL); gravity = Gravity.END
        })
        right.addView(small("%s%.4f HBAR".format(if (amount > 0) "+" else "−", Math.abs(amount) / 1e8), faint, 2).apply { gravity = Gravity.END })
        row.addView(right)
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
