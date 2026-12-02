package com.msggroup.driver;

import android.os.Bundle;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final WebView web = bridge.getWebView();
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
