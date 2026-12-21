// i18n.js (Cardmarket-Scanner) – Sprachen der App. Deutsch ist die Hauptsprache, Englisch die zweite.
// Neue Sprache: Objekt mit denselben Schlüsseln ergänzen und in LANGUAGES eintragen.

export const LANGUAGES = { de: 'Deutsch', en: 'English' };

const de = {
  'app.title': 'Cardmarket-Scanner',
  'cm.title': 'Cardmarket-Preise', 'cm.from': 'ab', 'cm.trend': 'Preis-Trend', 'cm.avg': 'Ø Verkaufspreis', 'cm.avg30': '30-Tage-Durchschnitt', 'cm.avg7': '7-Tage-Durchschnitt', 'cm.avg1': '1-Tages-Durchschnitt',
  'cm.normal': 'Normal', 'cm.versions': 'Versionen auf Cardmarket', 'cm.versionsHint': 'Cardmarket führt diese Karte mehrfach (z.B. normale und Sonderversion). Tippe auf die Version, die du in der Hand hältst.',
  'cm.open': 'Auf Cardmarket ansehen', 'cm.id': 'Cardmarket-Produkt-ID', 'cm.expansion': 'Erweiterung', 'cm.sheet': 'Datenblatt',
  'cm.noPrice': 'Für diese Karte hat Cardmarket gerade keinen Preis. Über den Knopf kannst du direkt auf Cardmarket nachsehen.',
  'cm.modeNote': 'Tiefstpreis = „ab“-Preis, Durchschnitt = Ø Verkaufspreis, Höchstpreis = höchster Cardmarket-Durchschnitt (Trend, 1, 7, 30 Tage).', 'cm.asOf': 'Stand {d}, Preise für Near Mint.',
  'cm.timing': 'Erkannt nach {s} ({m}) · Kartendaten {d} · Preis {p}', 'cm.method.bild': 'Bild', 'cm.method.text': 'Text', 'cm.method.textbild': 'Text + Bild', 'cm.method.foto': 'Foto',
  'cm.tTitle': 'Messungen der letzten Scans', 'cm.tHelp': 'So lange hat die App je Karte gebraucht: bis zur Erkennung und bis der Preis da war. Hilft beim Verbessern.',
  'cm.tCard': 'Karte', 'cm.tFound': 'Erkannt', 'cm.tPrice': 'Mit Preis', 'cm.tNone': 'Noch keine Messungen. Scanne ein paar Karten.', 'cm.tClear': 'Messungen löschen',
  'p.cardList': 'Kartenliste', 'p.cardDb': 'Kartendatenbank',
  'tab.scan': 'Scannen', 'tab.coll': 'Sammlung', 'tab.settings': 'Einstellungen',

  'ob.lang.title': 'Willkommen', 'ob.lang.text': 'Welche Sprache soll die App sprechen?',
  'ob.game.title': 'Welche Karten scannst du?', 'ob.game.text': 'Wenn du die Kartenart festlegst, erkennt die App schneller und genauer. Du kannst das jederzeit in den Einstellungen ändern.',
  'ob.game.auto': 'Automatisch erkennen', 'ob.game.autoSub': 'Die App bestimmt die Kartenart selbst', 'ob.game.more': 'Weitere Kartenspiele …',
  'ob.price.title': 'Welcher Preis soll beim Scan erscheinen?', 'ob.price.text': 'Der Preis wird direkt im Kamerabild an der Karte eingeblendet.',
  'ob.price.avg': 'Durchschnittlicher Verkaufspreis auf Cardmarket', 'ob.price.high': 'Höchster Cardmarket-Durchschnitt (Trend, 1, 7, 30 Tage)', 'ob.price.low': 'Günstigstes Angebot auf Cardmarket („ab“)',
  'ob.back': 'Zurück', 'ob.next': 'Weiter', 'ob.start': 'Scan starten', 'ob.later': 'Erst umsehen',
  'ob.step': 'Schritt {n} von {m}',

  'mode.avg': 'Durchschnitt', 'mode.high': 'Höchstpreis', 'mode.low': 'Tiefstpreis', 'mode.aria': 'Angezeigter Preis',

  'scan.title': 'Karte scannen',
  'scan.sub': 'Live-Scan starten und die Karte vor die Kamera halten. Die App erkennt Pokémon, Magic, Lorcana und One Piece und zeigt den Cardmarket-Preis, kostenlos.',
  'scan.placeholder': 'Karte flach hinlegen, gut ausleuchten, ohne Spiegelung',
  'scan.live': 'Live-Scan starten', 'scan.photo': 'Foto', 'scan.file': 'Bild wählen',
  'scan.gameNow': 'Kartenart: {g}', 'scan.autoLocked': '{g} (automatisch)',

  'live.hint': 'Karte in den Rahmen halten', 'live.reading': 'Lese …', 'live.found': 'Erkannt', 'live.searching': 'Suche Karte …',
  'live.close': 'Scan beenden', 'live.torch': 'Licht', 'live.shutter': 'Foto aufnehmen und genau lesen',
  'live.tapPrice': 'Tippe auf den Preis für alle Details', 'live.hold': 'Ruhig halten …', 'live.photo': 'Mache ein scharfes Foto …',
  'live.noCam': 'Diese Ansicht erlaubt keinen Kamerazugriff. Bitte „Foto“ nutzen.',
  'live.denied': 'Kamera nicht freigegeben. Bitte den Kamerazugriff im Browser erlauben.',
  'live.loadOcr': 'Lade Texterkennung (nur beim ersten Mal, ca. 10 MB) …',
  'sheet.close': 'Schließen', 'sheet.back': 'Zurück zum Scanner', 'sheet.again': 'Weiter scannen',
  'live.changeGame': 'Kartenart ändern', 'live.zoom': 'Zoom 1× / 2×', 'live.switch': 'Andere Kamera', 'live.pickGame': 'Welche Karten scannst du gerade?',
  'live.blurTip': 'Unscharf? Karte etwas weiter weg halten oder 2× tippen.', 'live.camNext': 'Kamera gewechselt',

  'rec.running': 'Erkenne Karte …', 'rec.subFree': 'Texterkennung auf deinem Gerät, dann Abgleich mit freien Kartendatenbanken.', 'rec.subAi': 'Die KI prüft das Bild.',
  'rec.status': 'Erkennung läuft …', 'rec.reading': 'Lese den Text auf der Karte … {p} %', 'rec.prepare': 'Bereite Texterkennung vor …',
  'rec.db': 'Gleiche mit der Kartendatenbank ab …',
  'rec.notSure': 'Karte nicht sicher erkannt', 'rec.pickBelow': 'Wähle unten die richtige Karte aus oder suche nach dem Namen.', 'rec.typeName': 'Gib den Kartennamen unten ein, dann suche ich in den Datenbanken.',
  'rec.failed': 'Erkennung fehlgeschlagen', 'rec.loadErr': 'Das Bild konnte nicht geladen werden.',
  'rec.found': 'Karte erkannt. Preise werden geladen …', 'rec.unknown': 'Unbekannte Karte',
  'step.read': 'Lese den Text auf der Karte …', 'step.game': 'Kartenart erkannt: {g}. Suche in der Kartendatenbank …', 'step.search': 'Suche in den Kartendatenbanken …',

  'price.none': 'kein Preis',
  'p.kind': 'Kartenart', 'p.type': 'Typ', 'p.set': 'Serie / Set', 'p.year': 'Jahr', 'p.number': 'Nummer', 'p.rarity': 'Seltenheit', 'p.variant': 'Variante',
  'p.lang': 'Sprache', 'p.artist': 'Illustrator', 'p.nameEn': 'Englischer Name', 'p.hit': 'Trefferquote {n} %', 'p.data': 'Daten: {s}', 'p.officialImg': 'Offizielles Kartenbild',
  'p.cond': 'Zustand', 'p.condNone': 'Nicht bewertet', 'p.condAi': '{n} (KI-Schätzung aus dem Foto)', 'p.condSelf': 'Wähle den Zustand selbst: Ecken, Kanten, Oberfläche und Zentrierung prüfen.',
  'p.prices': 'Preise im Netz', 'p.source': 'Quelle', 'p.price': 'Preis', 'p.asOf': 'Stand {d}. Referenzpreise meist für Near Mint.',
  'p.loading': 'Preise werden geladen …', 'p.noSource': 'Für diese Kartenart gibt es noch keine automatische Preisquelle. Hier kannst du direkt nachsehen:',
  'p.save': 'Zur Sammlung hinzufügen', 'p.saved': 'In der Sammlung gespeichert', 'p.refresh': 'Preise aktualisieren', 'p.remove': 'Aus Sammlung entfernen',
  'p.others': 'Andere mögliche Karten', 'p.hits': 'Mögliche Treffer', 'p.search': 'Karte suchen', 'p.wrong': 'Falsche Karte?',
  'p.notMatched': 'Ich konnte die Karte nicht eindeutig zuordnen.', 'p.ocr': 'Gelesener Text',
  'p.searchPh': 'Kartenname eingeben, z.B. Glurak oder Lightning Bolt', 'p.searchName': 'Kartenname', 'p.allGames': 'Alle Kartenarten', 'p.searchBtn': 'Suchen',
  'p.searching': 'Suche …', 'p.pickList': 'Wähle die richtige Karte aus der Liste.', 'p.nothing': 'Nichts gefunden. Bitte Schreibweise prüfen.',
  'p.refreshing': 'Preise werden aktualisiert …', 'p.full': 'Speicher des Browsers ist voll, Karte nicht gespeichert.',
  'p.cardLang': 'Sprache der Karte', 'p.langUnknown': 'nicht erkannt', 'p.langScan': 'vom Scan erkannt', 'p.langHand': 'von Hand gewählt', 'p.langData': 'aus den Kartendaten',
  'p.cmOffersLang': 'Cardmarket-Angebote auf {l}',
  'p.langNote': 'Die Cardmarket-Preise gelten für alle Sprachen zusammen (nur diese Zahlen sind kostenlos verfügbar). Was die Karte auf {l} kostet, zeigt die Angebotsliste.',
  'p.langNoteNone': 'Sprache nicht erkannt: Wähle sie oben, dann zeigt Cardmarket nur Angebote in dieser Sprache.',
  'p.ebay': 'eBay (verkaufte Angebote)', 'p.db': 'Kartendatenbank', 'p.foil': 'Foil',

  'coll.title': 'Meine Sammlung', 'coll.search': 'In der Sammlung suchen', 'coll.sum': '{n} Karten · Wert ({m}): {v}',
  'coll.noHits': 'Keine Treffer.', 'coll.empty': 'Noch keine Karten gespeichert. Gescannte Karten landen automatisch hier.',

  'set.title': 'Einstellungen', 'set.lang': 'Sprache', 'set.game': 'Kartenart beim Scannen',
  'set.engine': 'Erkennung', 'set.engFree': 'Kostenlos: Texterkennung auf dem Gerät (Standard)', 'set.engGemini': 'Google Gemini, Gratis-Kontingent (optional)', 'set.engClaude': 'Claude (kostenpflichtig, optional)',
  'set.engHelp': 'Die kostenlose Erkennung liest Name und Nummer der Karte direkt auf deinem Gerät und sucht sie in freien Datenbanken. Kein Konto, keine Kosten.',
  'set.gKey': 'Gemini-API-Schlüssel', 'set.gKeyHelp': 'Kostenlos unter aistudio.google.com („Get API key“). Gratis-Kontingent mit Tageslimit; Google darf Anfragen im Gratis-Tarif auswerten. Der Schlüssel bleibt in diesem Browser.',
  'set.gModel': 'Gemini-Modell', 'set.cKey': 'Claude-API-Schlüssel', 'set.cKeyHelp': 'Kostenpflichtig (console.anthropic.com), grob 1 bis 3 Cent pro Scan.', 'set.model': 'Modell',
  'set.mSonnet': 'Claude Sonnet 5.5', 'set.mHaiku': 'Claude Haiku 5.5 (günstiger)', 'set.mOpus': 'Claude Opus 5.5 (genauer)',
  'set.autoColl': 'Gescannte Karten automatisch in die Sammlung', 'set.autoCollHelp': 'Doppelte Karten erscheinen einmal mit Anzahl. Dieselbe Karte zählt erst wieder, wenn du sie aus dem Bild nimmst und neu hinlegst.',
  'coll.kinds': '{k} verschiedene', 'coll.qty': '{n}× in der Sammlung', 'coll.inColl': '✓ {n}× in Sammlung', 'coll.each': 'je Stück', 'coll.more': 'Eine mehr', 'coll.less': 'Eine weniger',
  'set.price': 'Angezeigter Preis beim Scan', 'set.save': 'Speichern', 'set.test': 'Schlüssel testen', 'set.saved': 'Gespeichert.', 'set.saveErr': 'Konnte nicht speichern (Browser-Speicher gesperrt).',
  'set.noKey': 'Die kostenlose Erkennung braucht keinen Schlüssel.', 'set.testing': 'Teste …', 'set.keyOk': 'Schlüssel funktioniert.', 'set.onboarding': 'Startmenü erneut zeigen',
  'set.about': 'Wie die App arbeitet',
  'set.a1': 'Standard ist komplett kostenlos: Texterkennung (Tesseract) und Bildabgleich laufen auf deinem Gerät, die Karte wird in freien Kartendatenbanken gesucht (Scryfall, TCGdex, Lorcast, One-Piece-Kartenliste).',
  'set.a2': 'Optional erkennt eine KI (Gemini gratis oder Claude) auch exotische Karten und schätzt den Zustand aus dem Foto.',
  'set.a3': 'Preise ausschließlich von Cardmarket: täglich aktualisierte Cardmarket-Preisliste (Magic, Lorcana, One Piece) und Cardmarket-Werte über TCGdex (Pokémon).',
  'set.a4': 'Preise in Euro für Near Mint. Die Sammlung liegt nur auf diesem Gerät, getrennt von der Haupt-App.',

  'err.noGemini': 'Kein Gemini-Schlüssel eingetragen (Einstellungen).', 'err.gemini429': 'Gemini-Tageslimit erreicht (429). Die kostenlose Texterkennung funktioniert weiterhin.',
  'err.geminiKey': 'Gemini-Schlüssel ungültig oder Modell nicht verfügbar: {m}', 'err.gemini': 'Gemini-Fehler {s}: {m}',
  'err.noClaude': 'Kein Claude-Schlüssel eingetragen (Einstellungen).', 'err.claude401': 'Claude-Schlüssel ungültig (401).', 'err.claude': 'Claude-Fehler {s}: {m}',
  'err.aiJson': 'Die Antwort der KI war nicht lesbar. Bitte erneut versuchen.', 'err.ocrLoad': 'Texterkennung konnte nicht geladen werden (keine Internetverbindung?)',

  'game.sports': 'Sportkarte', 'game.other': 'Sammelkarte',
  'lang.de': 'Deutsch', 'lang.en': 'Englisch', 'lang.fr': 'Französisch', 'lang.it': 'Italienisch', 'lang.es': 'Spanisch', 'lang.pt': 'Portugiesisch', 'lang.ja': 'Japanisch', 'lang.ko': 'Koreanisch', 'lang.zh': 'Chinesisch', 'lang.ru': 'Russisch',
  'ai.lang': 'Deutsch',
};

const en = {
  'app.title': 'Cardmarket Scanner',
  'cm.title': 'Cardmarket prices', 'cm.from': 'From', 'cm.trend': 'Price trend', 'cm.avg': 'Avg. sell price', 'cm.avg30': '30-day average', 'cm.avg7': '7-day average', 'cm.avg1': '1-day average',
  'cm.normal': 'Normal', 'cm.versions': 'Versions on Cardmarket', 'cm.versionsHint': 'Cardmarket lists this card more than once (e.g. regular and special version). Tap the version you are holding.',
  'cm.open': 'View on Cardmarket', 'cm.id': 'Cardmarket product ID', 'cm.expansion': 'Expansion', 'cm.sheet': 'Data sheet',
  'cm.noPrice': 'Cardmarket has no price for this card right now. Use the button to check Cardmarket directly.',
  'cm.modeNote': 'Lowest = "from" price, Average = avg. sell price, Highest = highest Cardmarket average (trend, 1, 7, 30 days).', 'cm.asOf': 'As of {d}, prices for Near Mint.',
  'cm.timing': 'Recognized after {s} ({m}) · card data {d} · price {p}', 'cm.method.bild': 'image', 'cm.method.text': 'text', 'cm.method.textbild': 'text + image', 'cm.method.foto': 'photo',
  'cm.tTitle': 'Timings of recent scans', 'cm.tHelp': 'How long the app took per card: until recognized and until the price was shown. Helps with improvements.',
  'cm.tCard': 'Card', 'cm.tFound': 'Recognized', 'cm.tPrice': 'With price', 'cm.tNone': 'No timings yet. Scan a few cards.', 'cm.tClear': 'Clear timings',
  'p.cardList': 'Card list', 'p.cardDb': 'Card database',
  'tab.scan': 'Scan', 'tab.coll': 'Collection', 'tab.settings': 'Settings',

  'ob.lang.title': 'Welcome', 'ob.lang.text': 'Which language should the app use?',
  'ob.game.title': 'Which cards do you scan?', 'ob.game.text': 'If you set the card game, recognition is faster and more accurate. You can change this any time in the settings.',
  'ob.game.auto': 'Detect automatically', 'ob.game.autoSub': 'The app figures out the card game itself', 'ob.game.more': 'More card games …',
  'ob.price.title': 'Which price should appear while scanning?', 'ob.price.text': 'The price is shown right next to the card in the camera view.',
  'ob.price.avg': 'Average sell price on Cardmarket', 'ob.price.high': 'Highest Cardmarket average (trend, 1, 7, 30 days)', 'ob.price.low': 'Cheapest Cardmarket offer ("from")',
  'ob.back': 'Back', 'ob.next': 'Next', 'ob.start': 'Start scanning', 'ob.later': 'Look around first',
  'ob.step': 'Step {n} of {m}',

  'mode.avg': 'Average', 'mode.high': 'Highest', 'mode.low': 'Lowest', 'mode.aria': 'Displayed price',

  'scan.title': 'Scan a card',
  'scan.sub': 'Start the live scan and hold the card in front of the camera. The app recognizes Pokémon, Magic, Lorcana and One Piece and shows the Cardmarket price, for free.',
  'scan.placeholder': 'Lay the card flat, light it well, avoid glare',
  'scan.live': 'Start live scan', 'scan.photo': 'Photo', 'scan.file': 'Choose image',
  'scan.gameNow': 'Card game: {g}', 'scan.autoLocked': '{g} (auto)',

  'live.hint': 'Hold the card inside the frame', 'live.reading': 'Reading …', 'live.found': 'Recognized', 'live.searching': 'Looking for card …',
  'live.close': 'End scan', 'live.torch': 'Light', 'live.shutter': 'Take a photo and read it precisely',
  'live.tapPrice': 'Tap the price for all details', 'live.hold': 'Hold still …', 'live.photo': 'Taking a sharp photo …',
  'live.noCam': 'This view does not allow camera access. Please use “Photo”.',
  'live.denied': 'Camera not allowed. Please allow camera access in the browser.',
  'live.loadOcr': 'Loading text recognition (first time only, about 10 MB) …',
  'sheet.close': 'Close', 'sheet.back': 'Back to scanner', 'sheet.again': 'Keep scanning',
  'live.changeGame': 'Change card game', 'live.zoom': 'Zoom 1× / 2×', 'live.switch': 'Other camera', 'live.pickGame': 'Which cards are you scanning now?',
  'live.blurTip': 'Blurry? Hold the card a bit further away or tap 2×.', 'live.camNext': 'Camera switched',

  'rec.running': 'Recognizing card …', 'rec.subFree': 'Text recognition on your device, then matching against free card databases.', 'rec.subAi': 'The AI is checking the image.',
  'rec.status': 'Recognition running …', 'rec.reading': 'Reading the text on the card … {p} %', 'rec.prepare': 'Preparing text recognition …',
  'rec.db': 'Matching with the card database …',
  'rec.notSure': 'Card not recognized with certainty', 'rec.pickBelow': 'Pick the right card below or search by name.', 'rec.typeName': 'Enter the card name below and I will search the databases.',
  'rec.failed': 'Recognition failed', 'rec.loadErr': 'The image could not be loaded.',
  'rec.found': 'Card recognized. Loading prices …', 'rec.unknown': 'Unknown card',
  'step.read': 'Reading the text on the card …', 'step.game': 'Card game detected: {g}. Searching the card database …', 'step.search': 'Searching the card databases …',

  'price.none': 'no price',
  'p.kind': 'Card game', 'p.type': 'Type', 'p.set': 'Series / set', 'p.year': 'Year', 'p.number': 'Number', 'p.rarity': 'Rarity', 'p.variant': 'Variant',
  'p.lang': 'Language', 'p.artist': 'Artist', 'p.nameEn': 'English name', 'p.hit': 'Match {n} %', 'p.data': 'Data: {s}', 'p.officialImg': 'Official card image',
  'p.cond': 'Condition', 'p.condNone': 'Not graded', 'p.condAi': '{n} (AI estimate from the photo)', 'p.condSelf': 'Choose the condition yourself: check corners, edges, surface and centering.',
  'p.prices': 'Prices online', 'p.source': 'Source', 'p.price': 'Price', 'p.asOf': 'As of {d}. Reference prices are mostly for Near Mint.',
  'p.loading': 'Loading prices …', 'p.noSource': 'There is no automatic price source for this card game yet. You can check here:',
  'p.save': 'Add to collection', 'p.saved': 'Saved in collection', 'p.refresh': 'Refresh prices', 'p.remove': 'Remove from collection',
  'p.others': 'Other possible cards', 'p.hits': 'Possible matches', 'p.search': 'Search card', 'p.wrong': 'Wrong card?',
  'p.notMatched': 'I could not match the card with certainty.', 'p.ocr': 'Text read',
  'p.searchPh': 'Enter card name, e.g. Charizard or Lightning Bolt', 'p.searchName': 'Card name', 'p.allGames': 'All card games', 'p.searchBtn': 'Search',
  'p.searching': 'Searching …', 'p.pickList': 'Pick the right card from the list.', 'p.nothing': 'Nothing found. Please check the spelling.',
  'p.refreshing': 'Refreshing prices …', 'p.full': 'Browser storage is full, card not saved.',
  'p.cardLang': 'Card language', 'p.langUnknown': 'not detected', 'p.langScan': 'detected by scan', 'p.langHand': 'chosen by hand', 'p.langData': 'from card data',
  'p.cmOffersLang': 'Cardmarket offers in {l}',
  'p.langNote': 'Cardmarket prices cover all languages together (only these are freely available). The offer list shows what the card costs in {l}.',
  'p.langNoteNone': 'Language not detected: pick it above and Cardmarket shows only offers in that language.',
  'p.ebay': 'eBay (sold listings)', 'p.db': 'Card database', 'p.foil': 'Foil',

  'coll.title': 'My collection', 'coll.search': 'Search the collection', 'coll.sum': '{n} cards · Value ({m}): {v}',
  'coll.noHits': 'No matches.', 'coll.empty': 'No cards saved yet. Scanned cards land here automatically.',

  'set.title': 'Settings', 'set.lang': 'Language', 'set.game': 'Card game when scanning',
  'set.engine': 'Recognition', 'set.engFree': 'Free: text recognition on the device (default)', 'set.engGemini': 'Google Gemini, free tier (optional)', 'set.engClaude': 'Claude (paid, optional)',
  'set.engHelp': 'Free recognition reads the card name and number on your device and looks it up in free databases. No account, no cost.',
  'set.gKey': 'Gemini API key', 'set.gKeyHelp': 'Free at aistudio.google.com (“Get API key”). Free tier with a daily limit; Google may use free-tier requests. The key stays in this browser.',
  'set.gModel': 'Gemini model', 'set.cKey': 'Claude API key', 'set.cKeyHelp': 'Paid (console.anthropic.com), roughly 1 to 3 cents per scan.', 'set.model': 'Model',
  'set.mSonnet': 'Claude Sonnet 5.5', 'set.mHaiku': 'Claude Haiku 5.5 (cheaper)', 'set.mOpus': 'Claude Opus 5.5 (more accurate)',
  'set.autoColl': 'Add scanned cards to the collection automatically', 'set.autoCollHelp': 'Duplicates appear once with a count. The same card counts again only after you take it out of view and put it back.',
  'coll.kinds': '{k} different', 'coll.qty': '{n}× in collection', 'coll.inColl': '✓ {n}× in collection', 'coll.each': 'each', 'coll.more': 'One more', 'coll.less': 'One less',
  'set.price': 'Price shown while scanning', 'set.save': 'Save', 'set.test': 'Test key', 'set.saved': 'Saved.', 'set.saveErr': 'Could not save (browser storage blocked).',
  'set.noKey': 'Free recognition does not need a key.', 'set.testing': 'Testing …', 'set.keyOk': 'Key works.', 'set.onboarding': 'Show start menu again',
  'set.about': 'How the app works',
  'set.a1': 'The default is completely free: text recognition (Tesseract) and image matching run on your device and the card is looked up in free card databases (Scryfall, TCGdex, Lorcast, One Piece card list).',
  'set.a2': 'Optionally an AI (Gemini free or Claude) also recognizes unusual cards and estimates the condition from the photo.',
  'set.a3': 'Prices only from Cardmarket: the daily Cardmarket price list (Magic, Lorcana, One Piece) and Cardmarket values via TCGdex (Pokémon).',
  'set.a4': 'Prices in euros for Near Mint. The collection stays on this device only, separate from the main app.',

  'err.noGemini': 'No Gemini key entered (settings).', 'err.gemini429': 'Gemini daily limit reached (429). Free text recognition still works.',
  'err.geminiKey': 'Gemini key invalid or model unavailable: {m}', 'err.gemini': 'Gemini error {s}: {m}',
  'err.noClaude': 'No Claude key entered (settings).', 'err.claude401': 'Claude key invalid (401).', 'err.claude': 'Claude error {s}: {m}',
  'err.aiJson': 'The AI answer could not be read. Please try again.', 'err.ocrLoad': 'Text recognition could not be loaded (no internet connection?)',

  'game.sports': 'Sports card', 'game.other': 'Trading card',
  'lang.de': 'German', 'lang.en': 'English', 'lang.fr': 'French', 'lang.it': 'Italian', 'lang.es': 'Spanish', 'lang.pt': 'Portuguese', 'lang.ja': 'Japanese', 'lang.ko': 'Korean', 'lang.zh': 'Chinese', 'lang.ru': 'Russian',
  'ai.lang': 'English',
};

const DICT = { de, en };
let lang = 'de';

export function detectLang() { return /^de\b/i.test(navigator.language || '') ? 'de' : (/^en\b/i.test(navigator.language || '') ? 'en' : 'de'); }
export function setLang(l) { lang = DICT[l] ? l : 'de'; document.documentElement.lang = lang; return lang; }
export function getLang() { return lang; }
export const locale = () => (lang === 'en' ? 'en-GB' : 'de-DE');

export function t(key, vars) {
  let s = DICT[lang][key] ?? de[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return s;
}

// Alle Elemente mit data-i18n (Text), data-i18n-ph (Platzhalter), data-i18n-aria, data-i18n-title übersetzen
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  document.title = t('app.title');
}
