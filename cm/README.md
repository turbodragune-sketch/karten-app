# Cardmarket-Scanner (zweite App)

Eigenständige zweite App neben dem Karten-Scanner. Funktioniert genauso (Live-Scan, Bildabgleich, Texterkennung, Sammlung, Preisumschalter), ist aber auf **Pokémon, Magic, Disney Lorcana und One Piece** zugeschnitten und zeigt **nur Cardmarket-Preise**.

Live: https://turbodragune-sketch.github.io/karten-app/cm/

## Preise (nur Cardmarket, kostenlos)
| Spiel | Weg |
|---|---|
| Magic | Scryfall liefert die Cardmarket-Produkt-ID, Preise aus dem Cardmarket-Preisguide (Branch `cmdaten`, `mtg/<id % 100>.json`) |
| Pokémon | Cardmarket-Werte, die TCGdex mit der Karte liefert (live, „Reverse Holo“ = Holo-Spalte) |
| Lorcana, One Piece | Cardmarket-Produktliste + Preisguide (Branch `cmdaten`), Zuordnung über Name, Kartencode und Erweiterung |

`tools/cm-sync.mjs` + Action „Cardmarket-Daten aktualisieren“ (täglich 22:15 UTC) bauen den Branch `cmdaten`.

Preisarten: Tiefstpreis = „ab“-Preis, Durchschnitt = Ø Verkaufspreis, Höchstpreis = höchster Cardmarket-Durchschnitt (Trend, 1, 7, 30 Tage). Foil/Holo-Karten nutzen die Foil-Werte.

## Datenblatt
Cardmarket-Preise (ab, Preis-Trend, Ø Verkaufspreis, 30/7/1-Tage-Durchschnitt, je Normal und Foil), Versionen der Karte auf Cardmarket zum Auswählen, Erweiterung, Nummer, Seltenheit, Sprache, Zustand nach Cardmarket-Skala (MT … PO), Cardmarket-Produkt-ID, Link zu Cardmarket.

## Annahmen
- Erkannt wird weiter über freie Kartendatenbanken (Scryfall, TCGdex, Lorcast, One-Piece-Kartenliste); Kartenbilder für One Piece/Lorcana kommen aus dieser Liste. Markt und Preise: nur Cardmarket.
- Hat Cardmarket eine Karte mehrfach (normal/Sonderversion), nimmt die App die günstigste, bei Enchanted/Parallel/Alt-Art die teuerste; im Datenblatt lässt sich die Version wählen.
- Einstellungen und Sammlung getrennt von der Haupt-App (`cmscan.*`).

Tests: `node cm/preis.test.mjs`, `node tools/cm-sync.test.mjs`
