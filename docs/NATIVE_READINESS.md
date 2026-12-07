# Native readiness (Prompt 5)

**No native build has been compiled and nothing has run on a device or simulator.**

- **Android:** the Android SDK and NDK downloads (`dl.google.com`) are blocked by this environment's network policy.
- **iOS:** builds need macOS and Xcode.

The checks below are the ones that were possible here.

## What was checked

| Check | Result | How |
| --- | --- | --- |
| Expo SDK dependency versions | Up to date (offline check, which Expo calls less reliable) | `EXPO_OFFLINE=1 npx expo install --check` |
| Native project generation | Passed for iOS and Android | `EXPO_OFFLINE=1 npx expo prebuild --no-install --clean` in a scratch copy (not committed) |
| Autolinked native modules | 38 Expo modules, including the three ML Kit modules with one shared `react-native-mlkit-core@5.0.0` | `npx expo-modules-autolinking resolve -p android --json` |
| JavaScript bundles | iOS and Android Hermes bundles build | `EXPO_OFFLINE=1 npm run export:check` |
| Android permissions in the generated manifest | Only CAMERA, INTERNET, MODIFY_AUDIO_SETTINGS (expo-audio playback) and VIBRATE (haptics). Location and RECORD_AUDIO are removed. SYSTEM_ALERT_WINDOW and legacy storage are now blocked too | Read `android/app/src/main/AndroidManifest.xml` after prebuild |
| iOS usage strings | Camera only. The Face ID string that expo-secure-store adds by default was removed (`faceIDPermission: false`), because VYNR does not use biometrics | Read `Info.plist` after prebuild |
| Secure storage | Token stored with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`. The expo-secure-store plugin adds Android backup rules that exclude its data | Code and generated `secure_store_backup_rules` |

## Configuration by area

- **Camera** (`expo-camera`): camera permission only. Microphone and barcode scanning are off. The camera is switched off when the scanner loses focus or the app leaves the foreground (UI test).
- **ML Kit** (`@infinitered/react-native-mlkit-*` 5.x, Expo modules):
  - Face detection runs in accurate mode with `minFaceSize` 0.02.
  - Text recognition uses the library's default recognizer.
  - Object detection runs in single-image mode with classification.
  - All three are loaded lazily; if one is missing, redaction is unavailable and nothing is uploaded.
- **SQLite** (`expo-sqlite`): app schema version 3 (claims and receipts). Migrations run inside transactions on start.
- **Haptics** (`expo-haptics`): respects the in-app setting; nothing on web.
- **Image processing** (`expo-image-manipulator`): resizes to 1024 px and re-encodes as JPEG at quality 0.7 before redaction; metadata is stripped twice.
- **Share capture** (`react-native-view-shot` 6.1.1): a community module, autolinked by React Native rather than Expo. It ships a codegen config (New Architecture support), but it is untested until a native build runs.
- **Dev client** (`expo-dev-client`): `eas.json` has `development` and `development-simulator` profiles.

## Risks to check first on a device

1. **ML Kit model download.** On Android, ML Kit can fetch models through Play services on first use; offline first runs may report detection unavailable, so nothing is uploaded. On iOS the models are bundled.
2. **`react-native-view-shot` on the New Architecture.** Check share capture early.
3. **Camera frames and `measureFrame` performance on mid-range Android phones.** The live loop's sampling rate may need tuning (`DEFAULT_LIVE_SCAN_CONFIG`).
4. **Android backup.** `allowBackup` is true, so Google backup includes the SQLite garage (sightings, no location). The owner may prefer `android.allowBackup: false`.

## Development builds (owner)

```bash
npx eas-cli@latest login
npx eas-cli@latest build --profile development --platform android   # installable APK with the dev client
npx eas-cli@latest build --profile development --platform ios       # needs an Apple Developer account
npx eas-cli@latest build --profile development-simulator --platform ios
```

Then run the device scripts in PROGRESS.md and docs/PROMPT5_REPORT.md.
