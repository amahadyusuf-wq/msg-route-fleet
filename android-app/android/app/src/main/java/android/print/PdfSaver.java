package android.print;

import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import java.io.File;

// Writes what the WebView would print straight to a PDF file (no print screen).
// Lives in the android.print package because the callback constructors are package-private.
public class PdfSaver {
    public interface Done { void ok(File f); void fail(String error); }

    public static void save(final PrintDocumentAdapter a, PrintAttributes attrs, final File out, final Done done) {
        a.onLayout(null, attrs, null, new PrintDocumentAdapter.LayoutResultCallback() {
            @Override public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                try {
                    final ParcelFileDescriptor fd = ParcelFileDescriptor.open(out,
                        ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_READ_WRITE);
                    a.onWrite(new PageRange[]{PageRange.ALL_PAGES}, fd, new CancellationSignal(), new PrintDocumentAdapter.WriteResultCallback() {
                        @Override public void onWriteFinished(PageRange[] pages) { try { fd.close(); } catch (Exception e) { } a.onFinish(); done.ok(out); }
                        @Override public void onWriteFailed(CharSequence error) { try { fd.close(); } catch (Exception e) { } done.fail(String.valueOf(error)); }
                        @Override public void onWriteCancelled() { done.fail("cancelled"); }
                    });
                } catch (Exception e) { done.fail(e.getMessage()); }
            }
            @Override public void onLayoutFailed(CharSequence error) { done.fail(String.valueOf(error)); }
        }, null);
    }
}
