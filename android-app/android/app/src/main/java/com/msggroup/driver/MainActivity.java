package com.msggroup.driver;

import java.net.HttpURLConnection;
import java.net.URL;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.print.PdfSaver;
import android.print.PrintAttributes;
import android.provider.MediaStore;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.FileOutputStream;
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
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    // raise this number whenever the built-in (native) part changes; the app then offers its users an update
    static final int NATIVE_LEVEL = 3;

    private static final int PERM_REQUEST = 7101;

    // the app's own camera: visit, odometer and fuel-slip photos must be taken now, never picked from the gallery
    private ActivityResultLauncher<Uri> camLauncher;
    private File camFile;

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
        camLauncher = registerForActivityResult(new ActivityResultContracts.TakePicture(), ok -> new Thread(() -> deliverPhoto(Boolean.TRUE.equals(ok))).start());
    }

    // shrink, turn the right way up and hand the new photo to the web app
    private void deliverPhoto(boolean ok) {
        try {
            if (!ok || camFile == null || !camFile.exists() || camFile.length() == 0) { photoDone(false, "cancelled"); return; }
            String path = camFile.getAbsolutePath();
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeFile(path, o);
            int s = 1; while (Math.max(o.outWidth, o.outHeight) / (s * 2) >= 1400) s *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options(); o2.inSampleSize = s;
            Bitmap b = BitmapFactory.decodeFile(path, o2);
            if (b == null) { photoDone(false, "unreadable"); return; }
            int or = new ExifInterface(path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            int deg = or == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : or == ExifInterface.ORIENTATION_ROTATE_180 ? 180 : or == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
            if (deg != 0) { Matrix m = new Matrix(); m.postRotate(deg); b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true); }
            ByteArrayOutputStream out = new ByteArrayOutputStream(); b.compress(Bitmap.CompressFormat.JPEG, 82, out);
            camFile.delete();
            photoDone(true, "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
        } catch (Exception e) { photoDone(false, String.valueOf(e.getMessage())); }
    }

    private void photoDone(final boolean ok, final String data) {
        final WebView web = bridge.getWebView();
        web.post(() -> web.evaluateJavascript("window.__msgPhoto && window.__msgPhoto(" + ok + ", " + org.json.JSONObject.quote(data) + ")", null));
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

        // save the report straight to Downloads/MSG as a PDF and open it
        @JavascriptInterface
        public void savePdf(final String name) {
            runOnUiThread(() -> {
                final String n = ((name == null || name.isEmpty()) ? "MSG report" : name).replaceAll("[^A-Za-z0-9 _.-]", "_");
                final File tmp = new File(getCacheDir(), n + ".pdf");
                PrintAttributes attrs = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 300, 300)).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
                PdfSaver.save(web.createPrintDocumentAdapter(n), attrs, tmp, new PdfSaver.Done() {
                    @Override public void ok(File f) {
                        try {
                            Uri uri;
                            if (Build.VERSION.SDK_INT >= 29) {
                                ContentValues v = new ContentValues();
                                v.put(MediaStore.Downloads.DISPLAY_NAME, n + ".pdf");
                                v.put(MediaStore.Downloads.MIME_TYPE, "application/pdf");
                                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/MSG");
                                uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                                try (InputStream in = new FileInputStream(f); OutputStream o = getContentResolver().openOutputStream(uri)) { copy(in, o); }
                            } else {
                                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS); if (dir != null) dir.mkdirs();
                                File dst = new File(dir, n + ".pdf");
                                try (InputStream in = new FileInputStream(f); OutputStream o = new FileOutputStream(dst)) { copy(in, o); }
                                uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", dst);
                            }
                            done(true, "Downloads/MSG/" + n + ".pdf");
                            try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/pdf")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
                        } catch (Exception e) { done(false, String.valueOf(e.getMessage())); }
                    }
                    @Override public void fail(String error) { done(false, error); }
                });
            });
        }

        private void copy(InputStream in, OutputStream o) throws java.io.IOException { byte[] b = new byte[16384]; int r; while ((r = in.read(b)) > 0) o.write(b, 0, r); }

        private void done(final boolean ok, final String msg) {
            runOnUiThread(() -> web.evaluateJavascript("window.__msgPdf && window.__msgPdf(" + ok + ", " + org.json.JSONObject.quote(msg) + ")", null));
        }

        @JavascriptInterface
        public int nativeLevel() { return NATIVE_LEVEL; }

        // opens the phone's camera for a new photo (no gallery); the result comes back in window.__msgPhoto
        @JavascriptInterface
        public void takePhoto() {
            runOnUiThread(() -> {
                try {
                    File dir = new File(getCacheDir(), "cam"); dir.mkdirs();
                    camFile = new File(dir, "visit-" + System.currentTimeMillis() + ".jpg");
                    Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", camFile);
                    camLauncher.launch(u);
                } catch (Exception e) { photoDone(false, String.valueOf(e.getMessage())); }
            });
        }

        // download the newest app file and open Android's install screen
        @JavascriptInterface
        public void updateApp(final String url) {
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                runOnUiThread(() -> {
                    try { startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception e) { }
                });
                upd("perm", 0); return;
            }
            new Thread(() -> {
                try {
                    File f = new File(getExternalFilesDir(null), "msg-update.apk");
                    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                    c.setInstanceFollowRedirects(true);
                    for (int i = 0; i < 5 && c.getResponseCode() / 100 == 3; i++) {
                        String next = c.getHeaderField("Location"); c.disconnect();
                        c = (HttpURLConnection) new URL(new URL(url), next).openConnection(); c.setInstanceFollowRedirects(true);
                    }
                    if (c.getResponseCode() != 200) throw new java.io.IOException("download failed (" + c.getResponseCode() + ")");
                    long len = c.getContentLengthLong(), got = 0; int last = -1;
                    try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(f)) {
                        byte[] b = new byte[65536]; int r;
                        while ((r = in.read(b)) > 0) { o.write(b, 0, r); got += r;
                            int pct = len > 0 ? (int) (got * 100 / len) : 0; if (pct / 5 != last) { last = pct / 5; upd("progress", pct); } }
                    }
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
                    runOnUiThread(() -> startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK)));
                    upd("ready", 100);
                } catch (Exception e) { upd("error: " + e.getMessage(), 0); }
            }).start();
        }

        private void upd(final String state, final int pct) {
            runOnUiThread(() -> web.evaluateJavascript("window.__msgUpd && window.__msgUpd(" + org.json.JSONObject.quote(state) + ", " + pct + ")", null));
        }

        // opens Android's print screen for reports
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
