package com.drakunal.nest;

import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NestBackupPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onResume() {
        super.onResume();
        matchBarIcons(getResources().getConfiguration());
    }

    // The theme can change while the app is open. The page follows by itself; the clock and battery icons need telling,
    // or they stay white on a light page and disappear.
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        matchBarIcons(newConfig);
    }

    private void matchBarIcons(Configuration config) {
        final boolean light = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) != Configuration.UI_MODE_NIGHT_YES;
        final View decor = getWindow().getDecorView();
        // Posted so it runs after anything else that reacts to the same change.
        decor.post(() -> {
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), decor);
            bars.setAppearanceLightStatusBars(light);
            bars.setAppearanceLightNavigationBars(light);
        });
    }
}
