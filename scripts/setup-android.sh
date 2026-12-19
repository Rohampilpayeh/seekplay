#!/usr/bin/env bash
# Re-apply SeekPlay's Android port customisations after `tauri android init`.
#
#   node_modules/.bin/tauri android init
#   scripts/setup-android.sh
#
# `src-tauri/gen/` is generated and git-ignored, so this keeps the native project
# reproducible. Requires python3 and the patched dialog plugin already vendored
# under src-tauri/vendor (wired through [patch.crates-io] in Cargo.toml).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID="$ROOT/src-tauri/gen/android"
APP="$ANDROID/app"
RES="$APP/src/main/res"
MANIFEST="$APP/src/main/AndroidManifest.xml"
MAIN_ACTIVITY="$APP/src/main/java/app/seekplay/desktop/MainActivity.kt"

if [ ! -d "$ANDROID" ]; then
  echo "Android project not found at $ANDROID. Run 'tauri android init' first." >&2
  exit 1
fi

# 1. Launcher icons (SeekPlay film-reel mark, adaptive icon with dark backdrop).
for density in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  mkdir -p "$RES/mipmap-$density"
  cp "$ROOT/src-tauri/icons/android/mipmap-$density/"*.png "$RES/mipmap-$density/"
done
mkdir -p "$RES/mipmap-anydpi-v26" "$RES/values"
cp "$ROOT/src-tauri/icons/android/mipmap-anydpi-v26/"*.xml "$RES/mipmap-anydpi-v26/"
cp "$ROOT/src-tauri/icons/android/values/ic_launcher_background.xml" "$RES/values/"

# 2. Manifest permissions, cleartext LAN access and keyboard resize.
python3 - "$MANIFEST" <<'PY'
import sys
path = sys.argv[1]
s = open(path).read()
permissions = [
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.ACCESS_WIFI_STATE",
    "android.permission.CHANGE_WIFI_MULTICAST_STATE",
]
for permission in permissions:
    if permission not in s:
        anchor = '    <uses-permission android:name="android.permission.INTERNET" />'
        s = s.replace(anchor, anchor + f'\n    <uses-permission android:name="{permission}" />', 1)
if 'android:windowSoftInputMode' not in s:
    s = s.replace(
        'android:name=".MainActivity"',
        'android:name=".MainActivity"\n            android:windowSoftInputMode="adjustResize"',
        1,
    )
open(path, "w").write(s)
PY

# 3. MainActivity: edge-to-edge insets padding + mDNS multicast lock.
mkdir -p "$(dirname "$MAIN_ACTIVITY")"
cat > "$MAIN_ACTIVITY" <<'KOTLIN'
package app.seekplay.desktop

import android.content.Context
import android.graphics.Color
import android.net.wifi.WifiManager
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  private var multicastLock: WifiManager.MulticastLock? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    // Keep system bar icons light on a dark navy strip that matches SeekPlay's frame, regardless
    // of the device's day/night setting. The root padding below keeps the WebView clear of them.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    // Android 15+ draws the window edge-to-edge under the status bar, cutout, navigation bar and
    // keyboard. Pad the WebView container by the system insets so the app never sits under them.
    val root = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, windowInsets ->
      val insets = windowInsets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
      windowInsets
    }
    ViewCompat.requestApplyInsets(root)

    // mDNS discovery needs a multicast receiver lock on Android or packets are filtered out.
    try {
      val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
      multicastLock = wifi?.createMulticastLock("seekplay-mdns")?.apply {
        setReferenceCounted(false)
        acquire()
      }
    } catch (_: Exception) {
    }
  }

  override fun onDestroy() {
    try {
      multicastLock?.let { if (it.isHeld) it.release() }
    } catch (_: Exception) {
    }
    multicastLock = null
    super.onDestroy()
  }
}
KOTLIN

# 3b. Dark navy strip behind the system bars so status/navigation icons stay readable in both
#     the app's light and dark themes.
python3 - "$RES" "$APP/src/main/res/values-night" <<'PY'
import os
import sys

res, night = sys.argv[1], sys.argv[2]
colors = os.path.join(res, "values/colors.xml")
s = open(colors).read()
if "seekplay_system_bar" not in s:
    s = s.replace("</resources>", '    <color name="seekplay_system_bar">#FF0B1220</color>\n</resources>')
    open(colors, "w").write(s)

theme = """<resources xmlns:tools="http://schemas.android.com/tools">
    <!-- Base application theme. -->
    <style name="Theme.seekplay" parent="Theme.Material3.DayNight.NoActionBar">
        <!-- Dark strip behind the transparent system bars so light icons always stay readable. -->
        <item name="android:windowBackground">@color/seekplay_system_bar</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowLightNavigationBar">false</item>
    </style>
</resources>
"""
for folder in (os.path.join(res, "values"), night):
    os.makedirs(folder, exist_ok=True)
    open(os.path.join(folder, "themes.xml"), "w").write(theme)
PY

# 4. Gradle project tweaks: SDK 36, cleartext, release signing, mirrors, memory.
python3 - "$ANDROID" <<'PY'
import os
import re
import sys

root = sys.argv[1]
app_gradle = os.path.join(root, "app/build.gradle.kts")
s = open(app_gradle).read()

# Only SDK 36 is installed in the local toolchain; AGP 9 template targets 37 by default.
s = re.sub(r"compileSdk\s*=\s*\d+", "compileSdk = 36", s)
s = re.sub(r"targetSdk\s*=\s*\d+", "targetSdk = 36", s)
s = s.replace('manifestPlaceholders["usesCleartextTraffic"] = "false"',
              'manifestPlaceholders["usesCleartextTraffic"] = "true"')

if "keystorePropertiesFile" not in s:
    s = s.replace(
        'val tauriProperties = Properties().apply {',
        '''val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}

val tauriProperties = Properties().apply {''',
        1,
    )
    s = s.replace(
        '    buildTypes {',
        '''    signingConfigs {
        create("release") {
            if (keystorePropertiesFile.exists()) {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }
    buildTypes {''',
        1,
    )
    s = s.replace(
        '        getByName("release") {',
        '''        getByName("release") {
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }''',
        1,
    )
# Keep release builds reproducible without R8 full-mode optimisation; the APK is mostly native
# code and the frontend bundle, and skipping R8 keeps low-memory build machines responsive.
s = re.sub(
    r"optimization \{\s*enable = true\s*\}",
    "optimization {\n               enable = false\n            }",
    s,
)
open(app_gradle, "w").write(s)

mirror_block = '''        maven("https://maven.aliyun.com/repository/google")
        maven("https://maven.aliyun.com/repository/public")
'''
for rel in ("build.gradle.kts", "buildSrc/build.gradle.kts"):
    path = os.path.join(root, rel)
    s = open(path).read()
    if "maven.aliyun.com" not in s:
        s = re.sub(r"(repositories \{\n)", r"\1" + mirror_block, s)
        open(path, "w").write(s)

props_path = os.path.join(root, "gradle.properties")
s = open(props_path).read() if os.path.exists(props_path) else ""
s = re.sub(r"^org\.gradle\.jvmargs=.*$", "org.gradle.jvmargs=-Xmx1536m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8", s, flags=re.M)
for line in ("kotlin.daemon.jvmargs=-Xmx1024m", "org.gradle.workers.max=2"):
    key = line.split("=", 1)[0] + "="
    if key not in s:
        s += ("\n" if s and not s.endswith("\n") else "") + line + "\n"
open(props_path, "w").write(s)
PY

echo "Android project patched at $ANDROID"
