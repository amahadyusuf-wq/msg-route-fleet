package com.msggroup.driver;

import android.os.Bundle;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final WebView web = bridge.getWebView();
        // keep the app below the phone's status bar and above the navigation bar (Android 15 draws edge to edge)
        View root = (View) web.getParent();
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        // lets the web app open Android's print dialog ("Save as PDF") for reports
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void print(final String name) {
                runOnUiThread(() -> {
                    String n = (name == null || name.isEmpty()) ? "MSG report" : name;
                    PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                    pm.print(n, web.createPrintDocumentAdapter(n), null);
                });
            }
        }, "MSGNative");
    }
}
