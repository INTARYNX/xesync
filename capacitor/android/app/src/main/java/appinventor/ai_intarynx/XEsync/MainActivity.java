package appinventor.ai_intarynx.XEsync;

import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

// Replaces AI2's Barstool extension (SetBarsColors + SetNavigationBarVisibility):
// this is a rowing console screen, status bar and nav bar should both stay
// hidden so nothing is tappable/visible mid-workout. Sticky immersive lets a
// swipe from the edge reveal them briefly without permanently exiting the mode.
public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    hideSystemBars();
    // The screen must not dim while the rower is on the boat. The console is
    // read from a few metres away, and a screen that goes dark in the middle
    // of a session ends the session's usefulness - and it stops the capture
    // pipeline from recording anything (dev/shoot.js).
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  }

  @Override
  public void onWindowFocusChanged(boolean hasFocus) {
    super.onWindowFocusChanged(hasFocus);
    if (hasFocus) hideSystemBars();
  }

  private void hideSystemBars() {
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    WindowInsetsControllerCompat controller =
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    controller.setSystemBarsBehavior(
        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    controller.hide(WindowInsetsCompat.Type.systemBars());
  }
}
