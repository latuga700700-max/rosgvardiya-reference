package ru.rosgvardiya.reference;

import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.WebViewAssetLoader;

public class MainActivity extends Activity {
    private static final String APP_URL =
            "https://appassets.androidplatform.net/assets/www/index.html";
    private static final int PICK_NOTE_IMAGE = 1;

    private WebView webView;
    private ValueCallback<Uri[]> pendingImagePicker;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff101315);
        root.addView(webView);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            applyEdgeToEdgeInsets(root);
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::navigateBack
            );
        }

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        WebViewAssetLoader assetLoader =
                new WebViewAssetLoader.Builder()
                        .addPathHandler(
                                "/assets/",
                                new WebViewAssetLoader.AssetsPathHandler(this)
                        )
                        .build();

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    android.webkit.WebResourceRequest request
            ) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view, ValueCallback<Uri[]> callback, FileChooserParams params
            ) {
                if (!APP_URL.equals(view.getUrl())
                        || params.getMode() != FileChooserParams.MODE_OPEN
                        || pendingImagePicker != null) {
                    callback.onReceiveValue(null);
                    return true;
                }

                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                pendingImagePicker = callback;
                try {
                    startActivityForResult(picker, PICK_NOTE_IMAGE);
                } catch (ActivityNotFoundException | SecurityException error) {
                    finishImagePicker(null);
                }
                return true;
            }
        });

        webView.loadUrl(APP_URL);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_NOTE_IMAGE && pendingImagePicker != null) {
            Uri selected = resultCode == RESULT_OK && data != null ? data.getData() : null;
            finishImagePicker(isImageDocument(selected) ? selected : null);
        }
    }

    private boolean isImageDocument(Uri uri) {
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) {
            return false;
        }
        try {
            String type = getContentResolver().getType(uri);
            return type != null && type.startsWith("image/");
        } catch (SecurityException error) {
            return false;
        }
    }

    private void finishImagePicker(Uri selected) {
        ValueCallback<Uri[]> callback = pendingImagePicker;
        pendingImagePicker = null;
        if (callback != null) {
            callback.onReceiveValue(selected == null ? null : new Uri[] {selected});
        }
    }

    @Override
    protected void onDestroy() {
        finishImagePicker(null);
        super.onDestroy();
    }

    @TargetApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
    private void applyEdgeToEdgeInsets(FrameLayout root) {
        WindowInsetsController controller = root.getWindowInsetsController();
        if (controller != null) {
            controller.setSystemBarsAppearance(
                    0,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            );
        }
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets safeArea = insets.getInsets(
                    WindowInsets.Type.systemBars()
                            | WindowInsets.Type.displayCutout()
                            | WindowInsets.Type.ime()
            );
            view.setPadding(safeArea.left, safeArea.top, safeArea.right, safeArea.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        navigateBack();
    }

    private void navigateBack() {
        webView.evaluateJavascript(
                "typeof handleAndroidBack === 'function' && handleAndroidBack()",
                handled -> {
                    if (!"true".equals(handled)) {
                        finish();
                    }
                }
        );
    }
}
