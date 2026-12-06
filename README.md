# Karten-Scanner (erste Version)

Web-App, die Sammelkarten per Foto erkennt, ein Kartenprofil erstellt und Online-Preise zeigt. Am Handy als App installierbar (PWA), sobald sie über HTTPS erreichbar ist.

## So funktioniert es
1. Foto aufnehmen oder Bild wählen.
2. Claude (Vision + Websuche) erkennt Kartenart, Karte, Set, Jahr, Nummer, Sprache, Variante und schätzt den Zustand.
3. Die erkannte Kartenart und der Kartenname stehen als Überschrift über dem Scanbild, das Preisschild liegt auf dem Bild.
4. Preise: Magic (Scryfall), Pokémon (TCGdex: Cardmarket + TCGplayer), Yu-Gi-Oh (YGOPRODeck) über `preis/preis.js`. Alle anderen Kartenarten: Preise aus der Claude-Websuche.
5. Umschalter Durchschnitt / Höchstpreis / Tiefstpreis, gilt für Scan, Profil und Sammlungswert.
6. Karten in der Sammlung speichern (nur im Browser).

## Starten auf dem PC
ES-Module laden nicht per Doppelklick (file://). Im Ordner einen kleinen Server starten:

    python -m http.server 8000

dann http://localhost:8000 öffnen. Unter Einstellungen den Claude-API-Schlüssel eintragen (console.anthropic.com).

## Dateien
- `index.html`, `style.css`, `app.js`: App, Erkennung, Kartenprofil, Sammlung
- `preis/`: Preismodul (eigener Thread), mit README und Tests
- `manifest.webmanifest`, `icon.svg`, `sw.js`: Installierbarkeit/Offline-Hülle

## Annahmen
- Eigener Claude-API-Schlüssel, im Browser gespeichert. Kosten grob 2 bis 8 Cent pro Scan.
- Zustand ist eine Foto-Schätzung (Cardmarket-Skala), kein Grading.
- Preise in EUR, Referenz meist Near Mint.
