package com.kaname.code;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ComponentName;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Kaname Code (versão do Space) em APK standalone.
 *
 * O bundle do cliente vai nos assets e é servido para o WebView como
 * https://appassets.androidplatform.net/assets/... com headers de
 * isolamento (COOP/COEP): é isso que libera SharedArrayBuffer para o
 * WASM multi-thread do Kaname Magically Mini 1 e o OPFS onde o modelo
 * local fica guardado. Sem servidor: os dados do app vivem no
 * IndexedDB do próprio WebView, no aparelho.
 */
public class MainActivity extends Activity {

    private static final String ASSET_HOST = "appassets.androidplatform.net";
    private static final String START_URL =
            "https://" + ASSET_HOST + "/assets/index.html";
    private static final int FILE_CHOOSER_REQUEST = 1001;

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setSupportMultipleWindows(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);

        webView.addJavascriptInterface(new AndroidBridge(), "KanameAndroid");
        webView.setWebViewClient(new AssetWebViewClient());
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(
                            Intent.createChooser(intent, "Escolher arquivo"),
                            FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url != null && (url.startsWith("http://") || url.startsWith("https://"))) {
                try {
                    DownloadManager.Request request =
                            new DownloadManager.Request(Uri.parse(url));
                    request.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    request.setDestinationInExternalPublicDir(
                            Environment.DIRECTORY_DOWNLOADS,
                            guessFileName(url, contentDisposition, mimeType));
                    DownloadManager manager =
                            (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (manager != null) manager.enqueue(request);
                } catch (Exception e) {
                    toast("Não consegui baixar: " + e.getMessage());
                }
            }
            // blob:/data: são tratados pela ponte KanameAndroid.saveBase64
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(START_URL);
        }
    }

    private String guessFileName(String url, String disposition, String mime) {
        String name = null;
        if (disposition != null) {
            int at = disposition.indexOf("filename=");
            if (at >= 0) {
                name = disposition.substring(at + 9).replace("\"", "").trim();
            }
        }
        if (name == null || name.isEmpty()) {
            String path = Uri.parse(url).getLastPathSegment();
            name = (path == null || path.isEmpty()) ? "kaname-download" : path;
        }
        return name;
    }

    private void toast(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    /**
     * Variantes do ícone (activity-alias), uma por cor pronta do App
     * Preferences. O slug vem do JS (lib/appPreferences.ts); cor
     * personalizada chega aqui já convertida para a pronta mais
     * próxima, porque o Android não gera ícone de launcher na hora.
     */
    private static final String[][] LAUNCHER_ICONS = {
            {"rosa", "com.kaname.code.MainActivityRosa"},
            {"violeta", "com.kaname.code.MainActivityVioleta"},
            {"azul", "com.kaname.code.MainActivityAzul"},
            {"ciano", "com.kaname.code.MainActivityCiano"},
            {"verde", "com.kaname.code.MainActivityVerde"},
            {"amarelo", "com.kaname.code.MainActivityAmarelo"},
            {"laranja", "com.kaname.code.MainActivityLaranja"},
            {"vermelho", "com.kaname.code.MainActivityVermelho"},
    };

    /** Ponte JS -> Android: salvar arquivo e trocar o ícone do app. */
    public class AndroidBridge {

        /**
         * Troca o ícone do app na tela inicial/gaveta para a variante
         * da cor escolhida: ativa o alias dela e desativa os outros,
         * com DONT_KILL_APP para o app não fechar na troca. Ativa a
         * nova antes de desativar as outras, então nunca fica zero
         * variante ativa (o app sempre abre pelo ícone).
         */
        @JavascriptInterface
        public void setLauncherIcon(String slug) {
            String chosen = null;
            for (String[] variant : LAUNCHER_ICONS) {
                if (variant[0].equals(slug)) chosen = variant[1];
            }
            if (chosen == null) return;
            PackageManager pm = getPackageManager();
            pm.setComponentEnabledSetting(
                    new ComponentName(MainActivity.this, chosen),
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                    PackageManager.DONT_KILL_APP);
            for (String[] variant : LAUNCHER_ICONS) {
                if (variant[1].equals(chosen)) continue;
                pm.setComponentEnabledSetting(
                        new ComponentName(MainActivity.this, variant[1]),
                        PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP);
            }
        }

        @JavascriptInterface
        public void saveBase64(String name, String base64) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String safeName = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(
                            MediaStore.Downloads.MIME_TYPE,
                            mimeFor(safeName));
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    Uri uri = getContentResolver().insert(
                            MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IOException("MediaStore recusou");
                    try (OutputStream out =
                                 getContentResolver().openOutputStream(uri)) {
                        if (out == null) throw new IOException("sem saída");
                        out.write(bytes);
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    getContentResolver().update(uri, values, null, null);
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) dir = getFilesDir();
                    try (OutputStream out =
                                 new FileOutputStream(new File(dir, safeName))) {
                        out.write(bytes);
                    }
                }
                toast("Salvo em Downloads: " + safeName);
            } catch (Exception e) {
                toast("Não consegui salvar o arquivo: " + e.getMessage());
            }
        }
    }

    private static String mimeFor(String name) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(name);
        String mime = ext == null
                ? null
                : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
        return mime == null ? "application/octet-stream" : mime;
    }

    /** Serve os assets do bundle com isolamento cross-origin. */
    private class AssetWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (ASSET_HOST.equals(uri.getHost())) return false;
            String scheme = uri.getScheme();
            if ("http".equals(scheme) || "https".equals(scheme)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    toast("Não consegui abrir o link.");
                }
                return true;
            }
            return false;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!ASSET_HOST.equals(uri.getHost())) return null;
            String path = uri.getPath();
            if (path == null || !path.startsWith("/assets/")) return null;
            String assetPath = path.substring("/assets/".length());
            if (assetPath.isEmpty()) assetPath = "index.html";
            try {
                InputStream input = getAssets().open("web/" + assetPath);
                Map<String, String> headers = new HashMap<>();
                headers.put("Cross-Origin-Opener-Policy", "same-origin");
                headers.put("Cross-Origin-Embedder-Policy", "require-corp");
                headers.put("Cross-Origin-Resource-Policy", "same-origin");
                headers.put("Cache-Control", "no-cache");
                return new WebResourceResponse(
                        mimeForAsset(assetPath), "utf-8", 200, "OK", headers, input);
            } catch (IOException e) {
                return new WebResourceResponse(
                        "text/plain", "utf-8", 404, "Not Found",
                        new HashMap<>(), null);
            }
        }
    }

    private static String mimeForAsset(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        return mimeFor(path);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) return;
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
