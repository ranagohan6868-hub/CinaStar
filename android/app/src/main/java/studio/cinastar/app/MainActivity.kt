package studio.cinastar.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private lateinit var rootContainer: FrameLayout

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#09090B")
        window.navigationBarColor = Color.parseColor("#09090B")

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#09090B"))
        }

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#09090B"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.userAgentString = "${settings.userAgentString} CinaStarAndroid/1.0"
        }

        val primaryOrigin = getString(R.string.cinastar_server_url)

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                if (view != null) {
                    rootContainer.addView(
                        view,
                        FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT,
                            FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    )
                }
            }

            override fun onHideCustomView() {
                customView?.let { rootContainer.removeView(it) }
                customView = null
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val targetUri = request?.url ?: return false
                val scheme = targetUri.scheme?.lowercase() ?: ""
                if (scheme != "https" && scheme != "http") {
                    return true
                }
                val serverHost = Uri.parse(primaryOrigin).host ?: ""
                val targetHost = targetUri.host ?: ""
                if (serverHost.isNotEmpty() && (targetHost == serverHost || targetHost.endsWith(".$serverHost"))) {
                    return false
                }
                // External links (e.g. Google Image references or external partners) open safely in system browser
                startActivity(Intent(Intent.ACTION_VIEW, targetUri))
                return true
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                if (request?.isForMainFrame == true) {
                    val html = """
                        <html>
                        <body style="background:#09090B;color:#F4F4F5;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:90vh;padding:24px;text-align:center;">
                          <h2 style="color:#F5C518;margin-bottom:8px;">CinaStar Connection Unavailable</h2>
                          <p style="color:#A1A1AA;max-width:340px;">Unable to reach $primaryOrigin. Verify your internet connection and tap Retry.</p>
                          <a href="$primaryOrigin" style="margin-top:16px;padding:12px 24px;background:#F5C518;color:#09090B;text-decoration:none;border-radius:8px;font-weight:bold;">Retry Connection</a>
                        </body>
                        </html>
                    """.trimIndent()
                    view?.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
                }
            }
        }

        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (customView != null) {
                    webView.webChromeClient?.onHideCustomView()
                    return
                }
                if (webView.canGoBack()) {
                    webView.goBack()
                    return
                }
                finish()
            }
        })

        if (isOnline()) {
            webView.loadUrl(primaryOrigin)
        } else {
            val offlineHtml = """
                <html>
                <body style="background:#09090B;color:#F4F4F5;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:90vh;padding:24px;text-align:center;">
                  <h2 style="color:#F5C518;margin-bottom:8px;">You Are Offline</h2>
                  <p style="color:#A1A1AA;max-width:340px;">CinaStar requires an active network connection to sync the live movie library.</p>
                  <a href="$primaryOrigin" style="margin-top:16px;padding:12px 24px;background:#F5C518;color:#09090B;text-decoration:none;border-radius:8px;font-weight:bold;">Reconnect</a>
                </body>
                </html>
            """.trimIndent()
            webView.loadDataWithBaseURL(null, offlineHtml, "text/html", "UTF-8", null)
        }
    }

    private fun isOnline(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(network) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }
}
