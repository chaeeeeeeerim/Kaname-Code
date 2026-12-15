package com.kaname.code;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * Kaname Code no Android: WebView em tela cheia com a versão web embutida
 * (assets/web, copiada de web/ pelo workflow de build).
 * Sem dependências externas: Activity pura do Android.
 */
public class MainActivity extends Activity {

    private static final int PEDIDO_ARQUIVO = 1001;
    private WebView webView;
    private ValueCallback<Uri[]> retornoArquivo;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(webView);

        WebSettings config = webView.getSettings();
        config.setJavaScriptEnabled(true);
        config.setDomStorageEnabled(true); // localStorage: token/modelo/extensões
        config.setAllowFileAccess(true);
        config.setAllowContentAccess(true);
        config.setLoadWithOverviewMode(true);
        config.setUseWideViewPort(true);
        config.setMediaPlaybackRequiresUserGesture(false);
        // Sem acesso a arquivos de outras origens a partir do file://
        config.setAllowFileAccessFromFileURLs(false);
        config.setAllowUniversalAccessFromFileURLs(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String esquema = url.getScheme();
                if ("file".equals(esquema) || "about".equals(esquema)
                        || "data".equals(esquema) || "blob".equals(esquema)) {
                    return false; // fica dentro do app
                }
                // Links externos (http/https e outros) abrem no navegador do aparelho.
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this,
                            "Nenhum app para abrir este link", Toast.LENGTH_SHORT).show();
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            // Seletor de arquivos para o botão + (imagem/arquivo) da página.
            @Override
            public boolean onShowFileChooser(WebView view,
                                             ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                if (retornoArquivo != null) {
                    retornoArquivo.onReceiveValue(null);
                }
                retornoArquivo = filePathCallback;
                Intent intencao = fileChooserParams.createIntent();
                intencao.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(intencao, PEDIDO_ARQUIVO);
                } catch (ActivityNotFoundException e) {
                    retornoArquivo = null;
                    Toast.makeText(MainActivity.this,
                            "Nenhum app para escolher arquivos", Toast.LENGTH_SHORT).show();
                    return false;
                }
                return true;
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl("file:///android_asset/web/index.html");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PEDIDO_ARQUIVO || retornoArquivo == null) {
            return;
        }
        Uri[] resultado = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int total = data.getClipData().getItemCount();
                resultado = new Uri[total];
                for (int i = 0; i < total; i++) {
                    resultado[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                resultado = new Uri[]{data.getData()};
            }
        }
        retornoArquivo.onReceiveValue(resultado);
        retornoArquivo = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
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
