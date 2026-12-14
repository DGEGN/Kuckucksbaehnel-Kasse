# Kassenapp · Kuckucks-Bähnel

Web-App für den Fahrkartenschalter, im selben Design und mit derselben
Firebase-Datenbank wie der Fahrgastzähler. Läuft ohne Build-Schritt direkt
im Browser (HTML/CSS/JS) und synchronisiert **live** zwischen allen
geöffneten Kassen. Kassenbuch, Ticketbestand, Verkaufsbericht und Preise
gelten jeweils **pro Standort** (Neustadt/Lambrecht/Elmstein) — jeder
Standort führt sein eigenes Kassenbuch. Die Fahrt selbst (Sitzplätze,
Fahrgastzahlen) kommt weiterhin aus der Fahrgastzählapp und ist dort
standortunabhängig, da eine Fahrt dort nur pro Fahrtag geführt wird (eine
Fahrt = ein Fahrtag, für den ganzen Zug).

Alle Zahlen lassen sich jederzeit auch komplett von Hand eintragen bzw.
korrigieren — praktisch, wenn im Dienst ein Kollege mitarbeitet, der die App
selbst nicht nutzen möchte: Kassenbuch-Einzahlungen/-Auszahlungen, die
Ticket-Anfangs-/Endstände, die Gruppen-Einnahme sowie Kartenzahlung und
Gutscheine im Verkaufsbericht sind reine Eingabefelder, die automatisch
erfassten Werte sind nur eine Erleichterung, keine Pflicht.

Eine ausführliche Bedienungsanleitung für Kassenpersonal liegt als
[`anleitung.html`](anleitung.html) bei und ist in der App selbst auf dem
Login- und dem Kasse-öffnen-Bildschirm verlinkt („📄 Bedienungsanleitung");
von dort führt ein „← Zurück zur Kassenapp"-Link wieder zurück.

## Funktionsweise

### Anmeldung
Beim Öffnen meldet man sich mit dem Bearbeiter-Konto (E-Mail/Passwort) aus
der Fahrgastzählapp an. Ist das Konto noch nicht von einem Admin
freigeschaltet, zeigt die App „Warte auf Freigabe" statt der Kasse. Über
„Abmelden" (oben rechts) kann jederzeit ein anderes Konto verwendet werden.

### Standort
Nach der Anmeldung wählt man einen Standort: **Neustadt**, **Lambrecht**
oder **Elmstein**. Jeder Standort hat sein eigenes Kassenbuch, einen
eigenen Ticketbestand (von-Nr./bis-Nr.), einen eigenen Verkaufsbericht und
eigene Ticketpreise — komplett unabhängig von den anderen beiden Standorten.
Die verknüpfte Fahrt (Sitzplätze/Fahrgastzählung) ist dagegen dieselbe für
alle drei Standorte, da sie aus der Fahrgastzählapp kommt und dort nicht
nach Standort unterschieden wird.

**Elmstein** hat zusätzlich drei eigene Ticketarten in Rückrichtung:
„Einfache Fahrt Elmstein-Neustadt" für Erwachsene, Kind und Familie, mit
eigenen Preisen (eigener Block im Preise-Tab, nur bei Standort Elmstein
sichtbar). An den anderen beiden Standorten erscheinen diese drei
Ticketarten nicht.

### Rolle
Nach der Fahrt-Auswahl wählt man eine Rolle:
- **Verkauf** — klassischer Kassenmodus, nur Barzahlung (wie bisher).
- **Verkauf & Karte** — für alleine Arbeitende: im Verkauf-Tab erscheint
  zusätzlich ein Bar/Karte-Umschalter. Bei „Karte" entfallen Gegeben/Rückgeld,
  stattdessen wird der Betrag direkt als Kartenzahlung gebucht.
- **Kartenzahlgerät** — für eine zweite Person, die nur das Kartenlesegerät
  bedient: derselbe Verkauf-Tab mit Ticketauswahl wie bei „Verkauf", nur fest
  auf Zahlweise Karte gestellt (kein Umschalter nötig, da es nur Karte gibt).

Die Rolle bestimmt u. a. die Zahlweise im Verkauf-Tab und wird pro Gerät
gemerkt.

### Verkauf
Ticketart(en) und Anzahl auswählen (− / + oder direkt die Zahl eintippen) —
die Summe (Ticketsumme) wird automatisch aus den hinterlegten Preisen
berechnet. Darunter lassen sich **Gruppenfahrkarten** erfassen (Anzahl und
freier Einzelpreis je Person, getrennt für Erwachsene und Kind) — anders als
die übrigen Ticketarten haben diese **keinen fortlaufenden Ticketbestand**
(keine von-/bis-Nr.) und tauchen im Verkaufsbericht nicht in der
Fahrkarten-Bestand-Tabelle auf, fließen aber in die Gesamteinnahme sowie die
automatische Fahrgastzählung (als Kategorie „Gruppe") ein. Darunter lassen
sich **Artikel** erfassen (z. B. Aufkleber/Postkarte) — fester Preis wie ein
normales Ticket (im Preise-Tab hinterlegt), aber **ohne fortlaufenden
Ticketbestand, ohne Fahrgastzählung und ohne Aufnahme in den
Verkaufsbericht**: der Umsatz landet stattdessen als eigene Zeile im
Kassenbuch (siehe unten). Darunter lassen
sich **eingelöste Gutscheine** erfassen (Anzahl
Familien- bzw. Einzelperson-Gutschein, gleicher Preis wie die jeweilige
Hin- Rückfahrt-Karte) — die App zieht deren Wert von Ticketsumme +
Gruppenfahrkarten + Artikeln ab und
zeigt den tatsächlich **zu zahlenden** Betrag. Bei der Rolle „Verkauf &
Karte" zuerst Bar oder Karte wählen; bei „Kartenzahlgerät" ist immer Karte
aktiv. Bei **Bar**: den vom
Kunden gegebenen Betrag über das große Feld eingeben (öffnet einen
Ziffernblock; Schnellwahl-Chips für 5/10/20/50/100 € oder „passend"), die
App zeigt sofort Rückgeld **und** die günstigste Stückelung — beides auf
Basis des Betrags nach Gutschein-Abzug. Bei **Karte**
entfällt das, der zu zahlende Betrag wird direkt als Kartenzahlung gebucht.
Ist der Gutschein-Wert genauso hoch wie oder höher als Ticketsumme +
Gruppenfahrkarten, ist
nichts mehr zu zahlen (0 €) — der Verkauf lässt sich trotzdem abschließen.
Mit „Kauf abschließen" wird der Verkauf gebucht:
- **Warnung bei vollem Zug**: Reicht die Sitzplatzzahl der Fahrt (aus der
  Fahrgastzählapp) nicht mehr für alle bisher gezählten **plus** diesen
  Verkauf, erscheint ein Warn-Dialog mit der aktuellen Belegung — Verkauf
  lässt sich trotzdem abschließen, wenn gewünscht.
- der zu zahlende Betrag (nach Gutschein-Abzug) wird als Einzahlung (Bar)
  bzw. Kartenzahlung im Kassenbuch dieser Kasse erfasst (auch bei 0 €, als
  Beleg für einen ggf. später nötigen Storno),
- der Verkauf wird (je Ticketart bzw. Gruppenfahrkarte, zum vollen Preis)
  für den Verkaufsbericht gespeichert, eingelöste Gutscheine werden separat
  für den automatischen Gutschein-Abzug im Verkaufsbericht erfasst,
- **die passende Anzahl Fahrgäste wird automatisch in der Fahrgastzählapp
  mitgezählt**: Erwachsene- und Kinder-Tickets als `einzelperson`,
  Familientickets als `familien` (4 Personen pro verkauftem Familienticket),
  Gruppenfahrkarten als `gruppen` (1 Person je Fahrkarte)
  — vorausgesetzt, für den Fahrtag existiert
  dort bereits eine Fahrt. Ist das (noch) nicht der Fall, wird der Verkauf
  trotzdem gebucht, die App weist aber darauf hin, dass die Fahrgastzahlen
  nicht aktualisiert wurden.

Kartenzahlungen (egal ob über „Verkauf & Karte" oder „Kartenzahlgerät")
landen als eigener Buchungstyp im gemeinsamen Kassenbuch, zählen **nicht**
zum Bar-Kassenbestand und sind dort zur Kontrolle separat sichtbar
(„davon Kartenzahlungen heute").

### Kassenbuch
Anfangsbestand einmal pro Fahrtag eintragen — entweder direkt als Betrag,
oder über „Stückeln": Anzahl der Scheine (100/50/20/10/5 €) und Münzen
(2/1 €, 50/20/10/5 Ct) eintragen, die App summiert automatisch. Am Ende des
Verkaufstages trägt man im Abschnitt „Kassenbestand nachher (gezählt)" auf
dieselbe Art die tatsächlich gezählten Scheine/Münzen ein — die App zeigt
sofort die Differenz zum berechneten „Kassenbestand (Soll)" an. Zusätzlich
„+ Einzahlung" / „− Auszahlung" mit Betrag und Grund erfassen (z. B.
Wechselgeld geholt, Trinkgeld, Materialkauf). Die App summiert automatisch:
**Anfangsbestand + Einnahmen − Auszahlungen = Kassenbestand (Soll)** — die
Einnahmen werden dabei zur Übersicht in zwei Zeilen aufgeteilt: „Einnahmen
Fahrkartenverkauf" (Tickets, Gruppenfahrkarten, Gutscheinabzug bereits
berücksichtigt) und „Einnahmen Aufkleber/Postkarte" (bar bezahlte Artikel
aus dem Verkauf-Tab) — beide zusammen ergeben weiterhin denselben
Gesamtbetrag wie zuvor. Alle Buchungen aller Kassen desselben Fahrtags
erscheinen live in der
gemeinsamen Liste — jeder abgeschlossene Verkauf erscheint hier automatisch
als Einzahlung.

**Stornieren**: Jede nicht bereits stornierte Buchung (Verkauf, manuelle
Ein-/Auszahlung, Kartenzahlung) lässt sich über „Stornieren" rückgängig
machen — nach Bestätigung. Bei einem Ticketverkauf werden dabei automatisch
mit rückgängig gemacht: die zugehörigen Verkaufs-/Gutschein-Einträge
(fließen dann nicht mehr in den Verkaufsbericht ein) sowie die automatisch
gezählten Fahrgäste in der Fahrgastzählapp (Gegenbuchung + Löschen der
Zählereignisse dort). Stornierte Buchungen bleiben durchgestrichen als
Beleg sichtbar, zählen aber in keiner Summe (Kassenbestand, Kartenzahlung,
Verkaufsbericht) mehr mit. Ist der zugehörige Fahrtag/die Fahrt inzwischen
archiviert, meldet die App das entsprechend.

### Verkaufsbericht
Für jede Ticketart trägt man **Anfangsbestand** und **Endstand** der
fortlaufenden Nummern auf den Fahrkarten ein (gilt gemeinsam für alle Kassen
an diesem Fahrtag — ein Fahrkartenblock pro Ticketart). Die App berechnet
daraus automatisch die verkaufte Anzahl (Endstand − Anfangsbestand), den
Umsatz je Ticketart und die Gesamteinnahme. Gruppenfahrkarten (verkauft im
Verkauf-Tab, ohne fortlaufenden Ticketbestand) erscheinen nicht in dieser
Tabelle, sondern in der Zeile „Gruppen in <Standort>" — dort zeigt „Auto: …"
die Summe der im Verkauf-Tab tatsächlich verkauften Gruppenfahrkarten und
übernimmt sie mit einem Klick; das Feld bleibt trotzdem frei editierbar,
z. B. für Gruppenverkäufe, die direkt in der Fahrgastzählapp gezählt wurden.
„Absatz durch Kartenzahlung" sowie
„Familien-" und „Einzelperson-Gutscheine" sind ebenfalls manuell editierbare
Felder —
daneben zeigt „Auto: …" jeweils, was die App selbst aus dem Verkauf-Tab
erfasst hat, und übernimmt diesen Wert mit einem Klick ins Feld. Das lässt
sich anschließend von Hand ergänzen, z. B. wenn ein Kollege im Dienst die
App nicht nutzt und seine Kartenzahlungen oder eingelösten Gutscheine sonst
nirgends erfasst würden. Ein Familien-Gutschein zählt fest zum Preis einer
Hin- Rückfahrt Familie, ein Einzelperson-Gutschein zum Preis einer
Hin- Rückfahrt Erwachsene (Preis kommt automatisch aus dem Preise-Tab, der
Betrag wird direkt daneben angezeigt). Die App addiert Kartenzahlung und
beide Gutschein-Beträge und
zieht sie von der Gesamteinnahme ab, das Ergebnis sind die erwarteten
**Bargeldeinnahmen**. Diese werden automatisch mit der Summe verglichen, die
über „Kauf abschließen" **bar** bezahlt und ins Kassenbuch gebucht wurde
(„Bar verkauft laut Kassenapp" — bereits nach Abzug eingelöster Gutscheine,
also der tatsächlich kassierte Betrag, nicht der Ticket-Bruttopreis).
Kartenzahlungen zählen hier bewusst nicht mit, da sie
schon oben abgezogen wurden. Die Differenz ist **negativ, wenn Geld fehlt**
(weniger Bargeld erfasst als laut Berechnung nötig) und positiv, wenn mehr
Bargeld vorhanden ist als erwartet. „Bericht speichern" sichert alles in
Firestore, „als Text kopieren" erzeugt eine fertige Zusammenfassung.

### Ansicht: Kompakt / Ausführlich
Oben rechts lässt sich jederzeit zwischen einer **kompakten** Ansicht und der
**ausführlichen** Ansicht (mehrspaltig, alle Details — ideal für Tablet/PC)
umschalten. Die Wahl wird im Browser gespeichert und bleibt beim nächsten
Öffnen erhalten. Die kompakte Ansicht ist gezielt für echte Handy-Bildschirme
gebaut: Zeilen (Tickets, Gutscheine, Gruppenfahrkarten, Artikel) stapeln sich
zweizeilig statt nebeneinander gequetscht zu werden, Tipp-Flächen (Stepper,
Ziffernblock, Umschalter) sind größer für Finger statt Mauszeiger, und breite
Tabellen (z. B. im Verkaufsbericht) scrollen bei Bedarf horizontal statt die
Seite zu sprengen.

### Google Sheets
Über „An Google Sheets senden" im Verkaufsbericht lässt sich der aktuelle
Bericht per Knopfdruck in ein Google Sheet übertragen: ein eigenes
Tabellenblatt je Fahrtag **und Standort** (z. B. „2026-09-01 Neustadt", im
Stil des Papier-„Verkaufsnachweis für Fahrkarten") sowie eine
Jahresübersicht mit einer Zeile je Fahrtag und Standort. Dafür
muss einmalig ein Google Apps Script eingerichtet werden — siehe
[`google-apps-script.gs`](google-apps-script.gs) und Abschnitt 3 unten.

### Preise
Preise für alle sechs Ticketarten (Einfache Fahrt / Hin- Rückfahrt ×
Erwachsene / Kind / Familie) sowie für „Aufkleber/Postkarte" — **eigene
Preise je Standort**, gelten sofort
für alle Kassen an diesem Standort und fließen in Verkauf und
Verkaufsbericht ein (Aufkleber/Postkarte fließt bewusst **nicht** in den
Verkaufsbericht ein, siehe Kassenbuch). Einmal pro Standort einrichten,
danach nur bei
Preisänderungen anpassen.

## 1. Anmeldung & Firebase-Projekt

Die Kassenapp verwendet **dieselben Bearbeiter-Konten** (E-Mail/Passwort,
`@eisenbahnmuseum-neustadt.de`) wie die Fahrgastzählapp — es gibt keine
eigene Registrierung in der Kassenapp. Neue Konten legt man wie gewohnt in
der Fahrgastzählapp an; ein Admin muss sie dort freischalten
(`freigegeben: true` in `benutzer/{uid}`), bevor sich das Konto in der
Kassenapp anmelden **und etwas buchen** kann. Ohne Freischaltung zeigt die
Kassenapp einen „Warte auf Freigabe"-Bildschirm.

**Ticketpreise sind admin-pflichtig**: Der Tab „Preise" lässt sich laut den
aktuellen Sicherheitsregeln nur mit einem **Admin**-Konto speichern (analog
zum Sitzplatz-Puffer der Fahrgastzählapp), nicht mit einem normalen
Bearbeiter-Konto. Ein Admin muss die Preise also einmalig eintragen; danach
können alle Bearbeiter damit verkaufen.

1. In [`app.js`](app.js) ganz oben dieselben `firebaseConfig`-Werte eintragen,
   die auch in der `app.js` der Fahrgastzählapp stehen.
2. **Sicherheitsregeln**: [`firestore.rules`](firestore.rules) enthält die
   vollständigen, bereits mit der Fahrgastzählapp zusammengeführten Regeln
   (Rollenmodell `istAdmin()`/`istBearbeiter()`, Archivierung, plus die vier
   neuen Kassenapp-Collections). Diese Datei komplett in der Firebase-Konsole
   unter *Firestore Database* → *Regeln* einfügen und veröffentlichen.
   **Falls sich die Regeln der Fahrgastzählapp seitdem nochmal geändert
   haben, bitte vorher kurz Bescheid geben** — sonst arbeitet diese Datei
   mit einem veralteten Stand.
3. Einmal in der App unter dem Tab **„Preise"** (mit einem Admin-Konto) die
   aktuellen Ticketpreise eintragen und speichern.

**Wichtig zur Fahrten-Zuordnung**: In der Fahrgastzählapp ist die
Dokument-ID einer Fahrt `Fahrtag_Zug` (z. B. `2026-09-01_sonderzug`), nicht
nur der Fahrtag. Die Kassenapp merkt sich beim Auswählen aus der Liste
automatisch die richtige, vollständige ID für die automatische
Fahrgastzählung. Nur im manuellen Modus (Fahrtag frei eingegeben, keine
Fahrt aus der Liste gewählt) kennt die Kassenapp diese ID nicht und kann
deshalb nicht automatisch mitzählen – das ist so beabsichtigt.

## 2. Auf GitHub veröffentlichen (GitHub Pages)

Am einfachsten als **eigenes Repository** neben der Fahrgastzählapp, z. B.
`kuckucksbaehnle-kasse`:

```bash
git init
git add .
git commit -m "Kassenapp Kuckucks-Bähnel"
git branch -M main
git remote add origin https://github.com/DEIN-NUTZERNAME/DEIN-REPO.git
git push -u origin main
```

Dann: *Settings* → *Pages* → *Source*: `Deploy from a branch` → Branch
`main`, Ordner `/ (root)` → *Save*. Nach ein bis zwei Minuten erreichbar
unter `https://DEIN-NUTZERNAME.github.io/DEIN-REPO/`.

Falls die App stattdessen im selben Repository wie die Fahrgastzählapp
liegen soll: diesen Ordnerinhalt in einen Unterordner (z. B. `/kasse`) legen
und dort mit `index.html` verlinken.

**Wichtig**: Die GitHub-Pages-Domain muss (falls noch nicht geschehen) unter
*Authentication* → *Settings* → *Authorized domains* in Firebase eingetragen
sein — ist sie bei der Fahrgastzählapp bereits eingetragen, gilt das auch
hier, sofern beide Apps dieselbe Domain nutzen.

## 3. Google Sheets einrichten (optional)

Nur nötig, wenn Berichte per Knopfdruck in ein Google Sheet übertragen werden
sollen ("An Google Sheets senden" im Verkaufsbericht-Tab).

1. Ein neues, leeres Google Sheet anlegen (beliebiger Name).
2. *Erweiterungen* → *Apps Script* öffnen, den kompletten Inhalt von
   [`google-apps-script.gs`](google-apps-script.gs) dort einfügen (ersetzt
   den vorgegebenen `Code.gs`-Inhalt) und speichern.
3. Oben rechts *Bereitstellen* → *Neue Bereitstellung* → Typ **Web-App**:
   - Ausführen als: **Ich**
   - Zugriff: **Jeder** (wichtig — die Kassenapp meldet sich nicht mit
     einem Google-Konto an, ohne „Jeder" würde jede Anfrage abgelehnt)
4. Bereitstellen, die nötigen Berechtigungen bestätigen. Die angezeigte
   Web-App-URL (endet auf `/exec`) kopieren.
5. Diese URL in `app.js` bei `GOOGLE_SHEETS_WEBHOOK_URL` eintragen.
6. Nach jeder späteren Änderung am Skript: erneut *Bereitstellen* →
   *Bereitstellungen verwalten* → Version erhöhen → *Bereitstellen* (die
   URL bleibt dabei unverändert, sonst müsste sie in `app.js` angepasst
   werden).

Das Skript legt automatisch ein Tabellenblatt je Fahrtag an (Name = Fahrtag,
z. B. `2026-09-01`) sowie ein Blatt „Jahresübersicht 2026" mit einer Zeile
je Fahrtag — beim erneuten Senden desselben Tages wird die vorhandene Zeile
aktualisiert statt eine zweite anzulegen. Die konkrete Vorlage in
`google-apps-script.gs` ist ein erster Entwurf zum Testen — Layout, Spalten
oder Formatierung gerne anpassen lassen, sobald ihr wisst, wie es aussehen
soll.

## Logo

Bitte `logo.png` (dieselbe Datei wie bei der Fahrgastzählapp) in den Ordner
`assets/` kopieren. Fehlt die Datei, blendet die App das Logo automatisch
aus, ohne Fehler anzuzeigen.

Dieselbe Datei wird auch als Icon verwendet, wenn man die Seite auf dem
Handy/Tablet **zum Startbildschirm hinzufügt** (Android „Zum Startbildschirm
hinzufügen" bzw. iOS „Zum Home-Bildschirm"), über `manifest.json` und den
Apple-Touch-Icon-Link in `index.html`. Für ein scharfes Ergebnis sollte
`logo.png` möglichst quadratisch und mindestens 512×512 Pixel groß sein —
kleinere oder nicht-quadratische Bilder werden zwar trotzdem angezeigt,
aber ggf. leicht unscharf hochskaliert.

## Datenmodell (Firestore, neu hinzugekommen)

```
kassenbuch/{fahrtag}_{standort}          z. B. kassenbuch/2026-09-01_neustadt
  fahrtag, standort
  anfangsbestand: 5000        (Cent, hier 50,00 €)
  anfangsbestandStueckelung: { "5000": 1, "1000": 0, ... }  (Cent-Wert -> Anzahl)
  endbestandStueckelung: { "5000": 3, "2000": 5, ... }
  endbestandGezaehlt: 51000   (Cent, Summe aus endbestandStueckelung)
  erstellt / aktualisiert: Timestamp

kassenbuch/{fahrtag}_{standort}/buchungen/{id}
  typ: "einzahlung" | "auszahlung" | "kartenzahlung"
  betrag: 500                 (Cent, hier 5,00 €; 0 bei komplett gutscheinfinanzierten Verkäufen)
  grund: "Verkauf: 2× Einfache Fahrt Erwachsene, 1× Hin- Rückfahrt Kind" | frei eingegeben
  kasse: "Schalter 1"
  storniert: false
  storniertVon / storniertZeit         (nur gesetzt, wenn storniert: true)
  verkaufDetails: {                    (nur bei Buchungen aus dem Verkauf-Tab)
    fahrtId, posten: [...], verkaufEintragIds: [...],
    gutscheine: [...], gutscheinEintragIds: [...],
    kategorieSummen: { einzelperson: 2 }, ereignisIds: [...]
  }
  zeit: Timestamp

verkaeufe/{fahrtag}_{standort}/eintraege/{id}
  ticket: "ea" | "ra" | "ek" | "rk" | "ef" | "rf"
          | "ena" | "enk" | "enf"   (nur Standort Elmstein)
          | "ge" | "gk"             (Gruppenfahrkarte Erwachsene/Kind, kein
                                     fortlaufender Ticketbestand, freier Preis)
          | "auf"                   (Artikel: Aufkleber/Postkarte, fester Preis
                                     wie ein Ticket, aber kein Ticket — siehe unten)
  anzahl: 2
  einzelpreis: 500             (Cent, Preis zum Verkaufszeitpunkt; bei "ge"/"gk"
                                der frei eingegebene Einzelpreis dieses Verkaufs)
  summe: 1000                  (Cent, voller Ticketpreis, unabhängig von eingelösten Gutscheinen)
  kasse: "Schalter 1"
  zahlweise: "bar" | "karte"
  zeit: Timestamp
  (Hinweis: "auf" zählt keine Fahrgäste und erscheint nicht im Verkaufsbericht —
  Kassenapp wertet dafür den bar bezahlten Umsatz für die Kassenbuch-Anzeige aus)

gutscheine/{fahrtag}_{standort}/eintraege/{id}
  typ: "familie" | "einzelperson"
  anzahl: 1
  wert: 4500                   (Cent, anzahl × aktuellem Preis Hin- Rückfahrt Familie/Erwachsene)
  kasse: "Schalter 1"
  zeit: Timestamp

berichte/{fahrtag}_{standort}
  fahrtag, standort, kasse
  ticketBestand: {
    ea: { anfang: 1200, ende: 1242 },   (fortlaufende Fahrkartennummern)
    ra: { anfang:  340, ende:  352 },
    ek: { anfang:  800, ende:  818 },
    rk: { anfang:  210, ende:  219 },
    ef: { anfang:   60, ende:   66 },
    rf: { anfang:   30, ende:   33 }
  }
  kartenzahlung: 4500        (Cent)
  gruppenEinnahme: 8000      (Cent, frei eingetragen – "Gruppen in <Standort>")
  gutscheinFamilieAnzahl: 3  (Stück, à aktuellem Preis Hin- Rückfahrt Familie)
  gutscheinEinzelAnzahl: 2   (Stück, à aktuellem Preis Hin- Rückfahrt Erwachsene)
  bemerkung: "..."
  aktualisiert: Timestamp

einstellungen/preise-neustadt     (je ein eigenes Dokument pro Standort)
einstellungen/preise-lambrecht
einstellungen/preise-elmstein
  ea: 500   (Cent) — Einfache Fahrt Erwachsene
  ra: 800   — Hin- Rückfahrt Erwachsene
  ek: 300   — Einfache Fahrt Kind
  rk: 450   — Hin- Rückfahrt Kind
  ef: 1500  — Einfache Fahrt Familie
  rf: 2000  — Hin- Rückfahrt Familie
  ena: ...  — nur bei preise-elmstein: Einfache Fahrt Elmstein-Neustadt Erwachsene
  enk: ...  — nur bei preise-elmstein: Einfache Fahrt Elmstein-Neustadt Kind
  enf: ...  — nur bei preise-elmstein: Einfache Fahrt Elmstein-Neustadt Familie
  auf: 150  — Aufkleber/Postkarte
  aktualisiert: Timestamp
```

Ein abgeschlossener Verkauf schreibt außerdem in die bestehende Collection
der Fahrgastzählapp: `fahrten/{fahrtag}` (Felder `einzelperson`/`familien`
werden per `increment()` um die verkaufte Anzahl erhöht) sowie — sofern die
Fahrgastzählapp das noch nutzt — je einen Eintrag in
`fahrten/{fahrtag}/ereignisse` (Felder `kategorie`, `anzahl`, `kasse`,
`zeit`), analog zur manuellen Zählung.

Alle Beträge werden intern in **ganzen Cent** gespeichert, um
Rundungsfehler bei Kommazahlen zu vermeiden.

## Neu: Sicherheit, Kassenschnitt, Nachtsprung, Alarm

- **Stornorechte:** Normale Nutzer stornieren nur eigene Buchungen (Feld `uid`), Admins (Dokument `admins/{uid}`) alle. Alte Buchungen ohne `uid` kann nur ein Admin stornieren.
- **Änderungsprotokoll** (`aenderungslog`): append-only (Regeln verbieten Ändern/Löschen). Admins können nach dem Nachtsprung Nachträge als Protokolleintrag erfassen, die Originaldaten bleiben unverändert.
- **Kassenschnitt** (`kassenschnitte/{Fahrtag_Standort}/schnitte`): speichert Buchungen + Kassenstand mit SHA-256-Prüfsumme und setzt `schnittBis` im Kassenbuch; Buchungen davor sind per Regel nicht mehr stornierbar.
- **Nachtsprung:** Kassenbuch, Buchungen, Bericht, Verkäufe und Gutscheine sind per Firestore-Regel ab 0 Uhr deutscher Zeit gesperrt (Sommer UTC+2, sonst UTC+1, Näherung an den Umstellungstagen). Die erste App, die nach Mitternacht geöffnet ist/wird, legt den unveränderlichen Tagesabschluss (`tagesabschluesse`, Schnappschuss + SHA-256) an. Ohne Cloud Functions (Blaze-Tarif) läuft das clientseitig, ist aber durch die Regeln abgesichert. Für echte Rechtssicherheit (GoBD) zusätzlich Tagesabschluss/Kassenbuch regelmäßig als PDF/Sheet archivieren und mit dem Steuerberater abstimmen.
- **Anfangsbestand:** wird automatisch aus dem gezählten Endbestand des letzten Fahrtags am selben Standort vorbelegt (änderbar).
- **Vollbesetzt-Alarm:** Popup mit Dauerton bis „OK“. Eigene Tondatei als `alarm.mp3` in den App-Ordner legen; fehlt sie, piept die App ersatzweise. Der Ton startet erst, nachdem einmal getippt wurde (Browser-Vorgabe).
- **Rules neu veröffentlichen!** (`firestore.rules`).

## Neu: Dienstplan (Tab „Dienstplan“)

- **Namen:** Jeder tippt einmal seinen Namen ein („Mein Name im Dienstplan“). Er wird in `mitarbeiter/{uid}` gespeichert; Admins wählen daraus beim Einplanen.
- **Kalender:** Der Dienstplan zeigt einen Monatskalender. Fahrten aus der Fahrgastzählapp (`fahrten`) erscheinen automatisch (🚂), dazu „eingeplant/Bedarf“ je Tag. Tippt man einen Tag an, erscheinen darunter Fahrt, Dienst und Verfügbarkeit.
- **Fahrt anlegen:** Admins können für einen Tag direkt eine Fahrt anlegen (Zug wählen). Sie wird als `fahrten/{Fahrtag_Zug}` mit einem Grundzug von **300 Sitzplätzen** angelegt, ohne Wagen, und erscheint sofort in der Fahrgastzählapp. Die Sitzplätze lassen sich im Dienstplan („Sitzplätze ändern“) oder in der Fahrgastzählapp (Wagen) nachträglich ändern.
- **Planen:** Admins planen Personen ein (optional mit Uhrzeit) und legen den Bedarf je Tag fest (Standard 2). Chip „x/y besetzt“ und Warnung bei Unterbesetzung.
- **Wünsche:** Alle melden je Tag „kann“ / „vielleicht“ / „kann nicht“ (optional mit Hinweis). Admins sehen das beim Einplanen.
- **Tausch:** Wer eingeplant ist, kann „Vertretung suchen“; andere Bearbeiter sehen das unter „Vertretung gesucht“ und können den Dienst übernehmen.
- **Rules neu veröffentlichen** (neue Collections `mitarbeiter`, `dienstplan`, `dienste`, `verfuegbarkeit`). Vergangene Tage sind wie beim Kassenbuch gesperrt.

## Lokal testen

```bash
python3 -m http.server 8000
# dann im Browser: http://localhost:8000
```

## Anpassen

- Andere Standardwerte für die Schnellwahl-Chips beim Rückgeld: in
  `index.html` im Block `#rgSchnellwahl` die `data-val`-Werte ändern.
- Weitere oder andere Ticketarten: in `app.js` das Array `TICKET_TYPES`
  ergänzen/ändern (Schlüssel, Bezeichnung, Zählkategorie) und in
  `index.html` (Preise-Tab) sowie `firestore.rules` entsprechend nachziehen.
  Der Verkaufsbericht übernimmt neue Ticketarten automatisch aus
  `TICKET_TYPES`.
