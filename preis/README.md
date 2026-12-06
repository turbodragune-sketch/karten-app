# Preisanzeige (preis.js)

Modul der Karten App, das beim Scan einen Preis anzeigt. Der Nutzer stellt ein, ob der **Durchschnitt**, der **Höchstpreis** oder der **Tiefstpreis** gezeigt wird. Die Einstellung wird im Browser gespeichert (`localStorage["kartenapp.preismodus"]`, Standard: Durchschnitt).

## Dateien
- `preis.js`: das Modul (ES-Modul, ohne Build, läuft im Browser und in Node)
- `demo.html`: Testseite zum manuellen Eingeben einer Karte (über einen lokalen Webserver öffnen, z.B. `npx serve` im Ordner `karten-app`)
- `preis.test.mjs`: Tests mit simuliertem Netz (`node preis.test.mjs`)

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
| Magic | Scryfall API | kostenlos, ohne Key, Preise 1x täglich | Cardmarket (EUR), TCGplayer (USD) |
| Pokémon | TCGdex API | kostenlos, ohne Key | Cardmarket (Tief, Ø, Trend, Holo getrennt), TCGplayer (Tief, Markt, Hoch je Variante) |
| Yu-Gi-Oh! | YGOPRODeck API | kostenlos, ohne Key | Cardmarket, TCGplayer, eBay, CoolStuffInc, Preis je Druck |
| Andere (Lorcana, One Piece, Sport …) | noch keine direkte Quelle | – | Fallback: Websuche der Erkennung |

Nicht nutzbar: Die **Cardmarket-API** nimmt derzeit keine neuen Bewerbungen an, die **TCGplayer-API** ist für neue Entwickler geschlossen. Für weitere Spiele kämen kostenpflichtige Sammel-APIs mit Gratis-Kontingent in Frage (z.B. JustTCG, TCG API: 18 bzw. 50+ Spiele, Key nötig).

## Annahmen (bitte prüfen)
1. **Zustand**: Alle Preise gelten für Near Mint. Der gescannte Zustand wird noch nicht eingerechnet.
2. **Währung**: Anzeige in EUR. USD-Preise werden mit dem EZB-Tageskurs (frankfurter.dev) umgerechnet, ersatzweise 0,92.
3. **Höchstpreis ohne Ausreißer**: Ein Höchstangebot zählt nur, wenn es höchstens 3x so hoch ist wie der typische Preis derselben Quelle (`config.highOutlierFactor`). Sonst stünde z.B. 500 $ als Höchstpreis bei einer 8-$-Karte. Der Rohwert bleibt als `rawHigh` erhalten.
4. **Amazon** (YGOPRODeck) wird ignoriert, das sind meist Neuware-Händlerpreise.
5. **Durchschnitt** = Mittel der typischen Preise aller Quellen; **Tief** = kleinster, **Hoch** = größter Wert.
6. **Cache**: Ergebnisse werden 24 h im Browser gespeichert, weil die Quellen nur täglich aktualisieren.
7. Pokémon ohne Kartennummer ist oft nicht eindeutig (viele Drucke). Dann gibt es nur einen Preis, wenn genau eine Karte passt.
