package com.msggroup.driver;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintManager;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.location.LocationManagerCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int PERM_REQUEST = 7101;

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
        web.addJavascriptInterface(new NativeBridge(web), "MSGNative");
    }

    // tells the web app the user answered the permission pop-up
    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERM_REQUEST) {
            final WebView web = bridge.getWebView();
            web.post(() -> web.evaluateJavascript("window.__msgPerm && window.__msgPerm()", null));
        }
    }

    private boolean granted(String p) {
        return ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED;
    }

    /** Small bridge used by the web app: location permission, GPS state, settings shortcuts and printing. */
    private class NativeBridge {
        private final WebView web;
        NativeBridge(WebView web) { this.web = web; }

        @JavascriptInterface
        public String permState() {
            if (granted(Manifest.permission.ACCESS_FINE_LOCATION)) return "fine";
            if (granted(Manifest.permission.ACCESS_COARSE_LOCATION)) return "coarse";
            return "none";
        }

        // a per-app, per-phone ID (stays the same after reinstalling; changes after a factory reset)
        @JavascriptInterface
        public String deviceId() {
            return Settings.Secure.getString(getContentResolver(), Settings.Secure.ANDROID_ID);
        }

        @JavascriptInterface
        public String deviceModel() {
            String make = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER, model = Build.MODEL == null ? "" : Build.MODEL;
            if (model.toLowerCase().startsWith(make.toLowerCase())) return model;
            return (make.isEmpty() ? "" : Character.toUpperCase(make.charAt(0)) + make.substring(1) + " ") + model;
        }

        @JavascriptInterface
        public boolean gpsOn() {
            LocationManager lm = (LocationManager) getSystemService(LOCATION_SERVICE);
            return lm != null && LocationManagerCompat.isLocationEnabled(lm);
        }

        @JavascriptInterface
        public void requestPerms() {
            runOnUiThread(() -> {
                List<String> p = new ArrayList<>();
                p.add(Manifest.permission.ACCESS_FINE_LOCATION);
                p.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
                ActivityCompat.requestPermissions(MainActivity.this, p.toArray(new String[0]), PERM_REQUEST);
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            });
        }

        @JavascriptInterface
        public void openLocationSettings() {
            runOnUiThread(() -> {
                Intent i = new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            });
        }

        // lets the web app open Android's print dialog ("Save as PDF") for reports
        @JavascriptInterface
        public void print(final String name) {
            runOnUiThread(() -> {
                String n = (name == null || name.isEmpty()) ? "MSG report" : name;
                PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                pm.print(n, web.createPrintDocumentAdapter(n), null);
            });
        }
    }
}
