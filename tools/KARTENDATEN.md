# Gemeinsame Kartendatenbank (Branch `kartendaten`)

Eine Datenbank für beide Apps (Karten-Scanner und Cardmarket-Scanner) und alle späteren Kartenapps. Gebaut von `tools/karten-db.mjs`, täglich 23:45 UTC über die Action „Kartendatenbank aktualisieren“. Alle Quellen sind kostenlos und werden nur dort abgefragt, nicht von jedem Handy.

Abrufbar unter `https://raw.githubusercontent.com/turbodragune-sketch/karten-app/kartendaten/<datei>`.

| Datei | Inhalt |
|---|---|
| `index.json` | Übersicht: Spiele, Anzahl Karten und Sets |
| `<spiel>/index.json` | `sets: { code: [name, jahr, anzahl, datei] }`, `names: [[name, id], …]` für die Namenssuche |
| `<spiel>/<set>.json` | `set: {code, name, year, total}`, `cards: { id: Karte }` |

Karte: `n` Name (englisch), `nd` Name deutsch (Pokémon), `num` Nummer, `r` Seltenheit, `a` Illustrator, `img` Bild, `cm` Cardmarket-Produkt-ID, `v` Variante.

Die Karten-ID ist dieselbe wie im Bild-Index (`bilddaten`): Pokémon = TCGdex-ID (`sv05-111`), Magic = `set/nummer` (`neo/1`), Lorcana und One Piece = TCGplayer-Produkt-ID. Ein Bildtreffer führt so direkt zu allen Details, ohne weitere Abfrage.

| Spiel | Quelle |
|---|---|
| Pokémon | TCGdex (Sets en + de) |
| Magic | Scryfall `unique_artwork` (inkl. Cardmarket-ID) |
| Lorcana, One Piece | tägliche Preisdatei (`preisdaten`, TCGCSV-Kartenliste) |

Preise liegen getrennt: `preisdaten` (alle Quellen, Haupt-App) und `cmdaten` (nur Cardmarket, zweite App). Weitere Spiele: neue Quelle in `SOURCES` ergänzen.
