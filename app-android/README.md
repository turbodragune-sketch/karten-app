# Cardmarket-Scanner als Android-App

Dieselbe App wie `cm/` (wird beim Bauen nach `www/` kopiert), verpackt mit Capacitor. In der App liest **Googles Texterkennung (ML Kit)** den Kartentext direkt auf dem Handy, kostenlos und in Sekundenbruchteilen, statt Tesseract im Browser. Bildabgleich, Kartendatenbank und Cardmarket-Preise sind dieselben wie in der Web-Version.

**Download:** https://github.com/turbodragune-sketch/karten-app/releases/tag/cm-android → `Cardmarket-Scanner.apk` auf dem Handy öffnen, „Installation aus dieser Quelle erlauben“. Updates: neue APK einfach drüber installieren.

Gebaut wird automatisch von `.github/workflows/android-cm.yml` bei jeder Änderung an `cm/` oder `app-android/` (Debug-signiert, nicht im Play Store).

Lokal (Node 24, JDK 21, Android SDK): `npm install && npm run add && cd android && ./gradlew assembleDebug`.
