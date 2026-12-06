# Preisanzeige (preis.js)

Modul der Karten App, das beim Scan einen Preis anzeigt. Der Nutzer stellt ein, ob der **Durchschnitt**, der **Höchstpreis** oder der **Tiefstpreis** gezeigt wird. Die Einstellung wird im Browser gespeichert (`localStorage["kartenapp.preismodus"]`, Standard: Durchschnitt).

## Dateien
- `preis.js`: das Modul (ES-Modul, ohne Build, läuft im Browser und in Node)
- `demo.html`: Testseite zum manuellen Eingeben einer Karte (über einen lokalen Webserver öffnen, z.B. `npx serve` im Ordner `karten-app`)
- `preis.test.mjs`: Tests mit simuliertem Netz (`node preis.test.mjs`)
- `../tools/preise-sync.mjs` + Test: baut die täglichen Preisdateien

## Benutzung
```js
import Preis from "./preis/preis.js";
Preis.renderModeSwitch(document.querySelector("#preismodus"), () => zeigePreis());
const prices = await Preis.getPrices(card);          // einmal laden
const anzeige = Preis.pick(prices ?? card.webPrices); // bei Moduswechsel nur neu wählen
// anzeige.label -> "Durchschnitt: 12,30 €"
```
`card` kommt aus der Erkennung: `{ game, name, setCode, number, foil, language, ... }`.
`getPrices` liefert `{ currency: "EUR", low, avg, high, sources: [{source, url, price, low?, avg?, high?}], updatedAt }` oder `null`, wenn es für die Kartenart keine Quelle gibt (dann nimmt die App die geschätzten Preise aus der Websuche, `card.webPrices`).

## Preisquellen (Stand Dezember 2026)
| Kartenart | Quelle | Zugang | Was wir bekommen |
|---|---|---|---|
| Magic | Scryfall API | kostenlos, ohne Key, live aus dem Browser | Cardmarket (EUR), TCGplayer (USD) |
| Pokémon | TCGdex API | kostenlos, ohne Key, live | Cardmarket (Tief, Ø, Trend, Holo getrennt), TCGplayer (Tief, Markt, Hoch) |
| Yu-Gi-Oh! | YGOPRODeck API | kostenlos, ohne Key, live | Cardmarket, TCGplayer, eBay, CoolStuffInc, Preis je Druck |
| Lorcana, One Piece, Riftbound | Cardmarket-Preisliste + TCGCSV | kostenlos, tägliche Preisdatei | Cardmarket (Tief, Ø, Foil), TCGplayer (Tief, Markt, Hoch je Variante) |
| rund 30 weitere Spiele (Liste unten) | Cardmarket-Preisliste und/oder TCGCSV | kostenlos, tägliche Preisdatei | wie oben |
| Sportkarten und alles andere | keine freie Quelle gefunden | – | Schätzung der KI per Websuche (`card.webPrices`) |

**Cardmarket**: Die Cardmarket-API nimmt keine neuen Entwickler an, und die Webseite selbst lesen wir nicht automatisiert aus (das verbieten übliche Nutzungsbedingungen, und die Seite blockt Bots). Cardmarket stellt aber pro Spiel öffentlich eine täglich aktualisierte Preisliste als Datei bereit (`downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_<idSpiel>.json`). Die nutzen auch TCGdex und viele andere Projekte. Für Magic und Pokémon kommen die Cardmarket-Preise schon über Scryfall bzw. TCGdex.

**TCGCSV** (tcgcsv.com) spiegelt täglich die TCGplayer-Daten von rund 90 Spielen, ohne Anmeldung. Laut den Regeln dort darf man nicht direkt aus der App abfragen, sondern soll einmal am Tag synchronisieren.

### Tägliche Preisdateien
`tools/preise-sync.mjs` lädt beide Quellen und schreibt kompakte Dateien je Spiel (`<spiel>.json` + `index.json`). Die GitHub Action `.github/workflows/preise-sync.yml` läuft täglich um 21:30 UTC und legt sie in den Branch **`preisdaten`**, immer als einzelnen Commit ohne Verlauf (die Dateien sind zusammen ~100 MB und würden das Repo sonst täglich wachsen lassen). `preis.js` lädt sie über `raw.githubusercontent.com/turbodragune-sketch/karten-app/preisdaten/` (`config.dataBase`). Lokal: `PREISE_OUT=/tmp/preise node tools/preise-sync.mjs` (Node 18+). Manuell starten: Actions → „Preise aktualisieren“ → Run workflow; dabei werden auch die Cardmarket-Spiel-IDs aufgelistet.

Abgedeckt (Cardmarket + TCGplayer): Lorcana, One Piece, Riftbound, Flesh and Blood, Digimon, Star Wars Unlimited, Dragon Ball Super, Vanguard, Weiß Schwarz, Force of Will, Gundam, Sorcery, Final Fantasy, Cyberpunk, Battle Spirits Saga, Star Wars Destiny, WoW TCG, My Little Pony, Dragoborne. Nur TCGplayer: Dragon Ball Fusion World, Union Arena, Grand Archive, Shadowverse Evolve, MetaZoo, Pokémon Japan, hololive, Naruto, Godzilla, CookieRun, Palworld, Elestrals, Alpha Clash, WIXOSS. Nur Cardmarket: The Spoils.

## Annahmen (bitte prüfen)
1. **Zustand**: Alle Preise gelten für Near Mint. Der gescannte Zustand wird noch nicht eingerechnet.
2. **Währung**: Anzeige in EUR. USD-Preise werden mit dem EZB-Tageskurs (frankfurter.dev) umgerechnet, ersatzweise 0,92.
3. **Höchstpreis ohne Ausreißer**: Ein Höchstangebot zählt nur, wenn es höchstens 3x so hoch ist wie der typische Preis derselben Quelle (`config.highOutlierFactor`). Sonst stünde z.B. 500 $ als Höchstpreis bei einer 8-$-Karte. Der Rohwert bleibt als `rawHigh` erhalten.
4. **Amazon** (YGOPRODeck) wird ignoriert, das sind meist Neuware-Händlerpreise.
5. **Durchschnitt** = Mittel der typischen Preise aller Quellen; **Tief** = kleinster, **Hoch** = größter Wert.
6. **Cache**: Ergebnisse werden 24 h im Browser gespeichert, weil die Quellen nur täglich aktualisieren.
7. Bei Spielen aus den Preisdateien wird die Karte über den Namen gefunden und mit Nummer und Set eingegrenzt. Cardmarket kennt dort keine Kartennummer, daher werden mehrere Drucke gleichen Namens zusammengefasst: Tief = billigster Druck, Ø = Median der Drucke, damit teure Sonderversionen den Wert nicht verzerren. Je genauer die Erkennung Nummer und Set liefert, desto genauer der Preis.
8. Pokémon ohne Kartennummer ist oft nicht eindeutig (viele Drucke). Dann gibt es nur einen Preis, wenn genau eine Karte passt.
