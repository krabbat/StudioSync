# StudioSync MUSart – Ausgangslage des Designsystems

Basis ist der lokal und auf GitHub geprüfte Stand `fedf52e4f8cb3ac43801f12bfc31738baffb5afe` auf `musart-development`. Der Ausgangsstand enthält die bereits abgestimmten Filter von „Unterricht und Planung“, die gleich hohen Dashboard-Kacheln und die kompakte Gestaltung der zuvor korrigierten Verwaltungsansichten.

| Quelle am Ausgangsstand | Tatsächliche Verwendung |
| --- | --- |
| `ThemeProvider`, `themes.ts`, `useSettings` | Im angemeldeten Dashboard. Schreibt Studio-HSL-Werte inline auf `html`. Inline-Werte für Seite, Text, Rahmen und Auswahl verdrängen gleichnamige Variablen aus `globals.css`, auch im Dunkelmodus. |
| `AppearanceContext`, `colors.ts` | Im Dashboard. Liest persönliche Präferenzen, schreibt die Klasse `dark`, Akzentvariablen, Schriftgröße und Kompaktklasse. Die alte Akzentwahl hat zusätzlich einen Browser-Speicherwert. Die Chat-Integration liest den Modus über den Kontext. |
| `ColorSchemeProvider` | Im selben Dashboard. Schreibt dieselben vier Akzentvariablen wie `AppearanceContext`, mit abweichenden Farben und Standardwerten. Welcher Satz sichtbar ist, hängt von den ausgelösten Effekten ab. |
| `StudioThemeContext`, `themes.ts` | Im öffentlichen Studio-Bereich `/[studio]`. Liefert den Studionamen und schreibt Studio-HSL-Werte auf `html`, die nach Navigation bestehen bleiben können. |
| `globals.css`, Tailwind | Semantische HSL-Variablen, separate Akzentvariablen, feste Earth-/Olive-Paletten und zahlreiche pauschale Dunkelmodus-Überschreibungen. Header, Sidebar und Mail-Layout haben zusätzliche Token. |
| `User.preferences.appearance` | Benutzerbezogene verschlüsselte Präferenzen mit vorhandenem PATCH-Endpunkt `/core/users/me/`. Auf oberster Ebene werden Präferenzbereiche zusammengeführt, innerhalb von `appearance` wird der Bereich ersetzt. |
| `Studio.settings.theme` | Bestehende Studio-Vorgabe in der Studio-Konfiguration. Die öffentliche Studiopräsentation soll ihre Vorgabe behalten. |

Die TSX-Inventur in `frontend/app` und `frontend/components` zählt am Ausgangsstand unter anderem 403 Vorkommen von `bg-white`, 339 von `text-gray-900` und 271 von `bg-gray-50`. Darunter sind auch bewusst feste Medienflächen, Druckfarben, Statuszustände und öffentliche Seiten. Die Umstellung muss den jeweiligen Verwendungszweck berücksichtigen.

## Geschützte iPad-WebApp-Struktur

- `app/layout.tsx` bildet die HTML-/Body-Struktur und den Viewport mit Gerätebreite, initialer und maximaler Skalierung 1 sowie deaktivierter Nutzerskalierung. Die bestehende PWA- und Safe-Area-Behandlung bleibt maßgeblich.
- `app/dashboard/layout.tsx` verwendet eine `100dvh` hohe Shell mit verborgenem Außenüberlauf. Die Inhaltsspalte enthält den Header, das Update-Banner und den intern vertikal scrollenden Hauptbereich. Mail verwendet den vorhandenen abweichenden Scrollcontainer.
- `DashboardHeader.tsx` verwendet `sticky top-0 z-40`, deckenden Hintergrund über `--dashboard-header-background` und die bestehenden inneren Abstände für beide Headerhöhen.
- `Sidebar.tsx` und `globals.css` bilden die fixierte 60‑px‑Leiste mit `z-index: 101` und 254‑px‑Overlay. Die Inhaltsbreite und Scrollposition ändern sich beim Ausklappen nicht.
- `AuthGuard.tsx` steuert den Ladebildschirm und die Sitzungsprüfung. `resources/useMaterialSurface.ts` und die bestehenden Viewer/Player verwalten Vollbild, Dokumentüberlauf und Safe-Area. Die Audioinstanz behält ihre eigene Lebensdauer.
- Der obere Überblendstreifen wurde auf dem realen iPad als sporadisch beobachtet. Der Nutzer prüft jeden Paketstand nach der Entwicklung in der installierten WebApp, einschließlich Neustart, Navigation, Scrollen und PDF-Vollbild.

## Paket 1

`AppearanceProvider` übernimmt beide bisherigen Dashboard-Farbquellen als einziger Dashboard-Provider. Die Studio-HSL-Werte, die bestehenden persönlichen Farben und der Browser-Fallback bleiben bis zum Standardtemplate-Paket bestehen. Die bislang doppelt registrierten Akzent-Schreibvorgänge entfallen. Die entfernten Provider lieferten jeweils nur ein React-Fragment. Die HTML-Elemente der Shell und ihre CSS-Regeln entsprechen der Ausgangsbasis.

## Verbindlicher Design-Eckpunkt: Listen ohne horizontale Trennlinien (07.12.2026)

Einträge einer Liste oder Tabelle innerhalb eines Inhaltskastens werden durch Zeilenabstände und Ausrichtung gegliedert, nicht durch horizontale Trennlinien. Tabellenköpfe, Rahmen, eigenständige Inhaltsbereiche und echte Raster (z. B. Wochenchronologie) bleiben optisch getrennt. Dies gilt templateübergreifend in Hell- und Dunkelmodus. Neue Listen verwenden die zentralen Workspace-Komponenten ohne zusätzliche `divide-y`-/Zeilenrahmen.

## Referenz Fachseite Notenlesen (08.12.2026)

Nur Notenlesen erhält zunächst den neuen Arbeitsbereich. Links und rechts bilden gleich hohe obere Boxen. Die komplette Themenliste samt Ergänzungsformular öffnet absolut positioniert über dem vollbreiten Schreibtool (kein Reflow); Rechts Statusbewertung und Planen, Hinweis/gespeicherte Bestätigung. Schreibtool ohne Überschrift, unveränderte Geometrie und Werkzeuge. Darunter ausschließlich Durchgeführte Übungen, bis acht Zeilen dynamisch, danach scrollbar. Unterrichtsplanung bleibt separat; keine Datenlöschung. Weitere Fachseiten erst nach Abnahme. Profilnavigation einzeilig, sofern alle Buttons in die tatsächlich verfügbare Breite passen, sonst Dropdown. Kalender-/Chronologieraster sind mit data-design-grid explizit von der Listenregel ausgenommen. Tabellenflächen und Tabellenkopf-Farben innerhalb Boxen verwenden die semantischen Template-Tokens; bestehende Statusfarben bleiben erhalten.

## Ergänzung 08.12.2026

Dashboard-Widgetauswahl und Reihenfolge separat je Auflösungsgruppe (unter 640 px eine Spalte, ab 640 px zwei, ab 1280 px drei); bisheriges Dashboard-Layout bleibt Ausgangspunkt für noch nicht gespeicherte Gruppen. Sichtbare Karten werden weiterhin vom Nutzer gewählt. Alle Kategorien des Unterrichtsboard-Schülerprofils verwenden den gemeinsamen standardmäßig geschlossenen Bereich Weitere Schülerdaten. Notenlesen: beide oberen Überschriften gleich groß und oben bündig; links beginnen die Themen unmittelbar darunter, vollständige Liste weiterhin als Overlay ohne Layout-Reflow. Hinweistext verwendet dieselbe Aktion „Planen“ wie der Button.

## Notenlesen – Interaktion und Listen (08.12.2026)

Durchgeführte Übungen auf sechs gemessene Zeilen begrenzen, andere Historien weiterhin acht. Eine einzige Themenliste mit identischen Zeilen in beiden Zuständen; geschlossene Sichtbarkeit anhand realer verfügbarer Höhe, Overlay ohne Reflow. Bewertungsaktionen rechts ohne dauerhaft ausgewählten Status; nur expliziter Klick erstellt Eintrag, Rückmeldung nach Speichern im reservierten Hinweisbereich. Schreibmodus in der eingebetteten Notenlesen-Ansicht standardmäßig inaktiv (normales Seitenscrollen), Doppeltipp oder sichtbarer Header-Umschalter aktiviert, Umschalter deaktiviert. Vollbild immer aktiv, Rückkehr zum eingebetteten Modus inaktiv. Andere Fachseiten unverändert.

## Schülerbezogene Notizen und Zeichnungen (08.12.2026)

Textnotizen sind eigenständige UTF-8-Markdown-Ressourcen im vorhandenen persönlichen Material-Unterordner Notizen (kein zweiter Inhaltsbestand). Editor unterstützt Überschriften, Fett, Kursiv, Unterstreichen als begrenztes <u>-Markup, Listen und interaktive Aufgabenlisten. Fremd-Markdown außerhalb des unterstützten Umfangs bleibt als Quelltext bearbeitbar; keine Ausführung eingebetteten HTMLs. Gemeinsame Historie und stabile Ressourcen-ID, Version schützt auch vor geänderten Dateiinhalten. Zeichnungen behalten ihre PNG-Ressourcen, Original-Themenkennungen und Rechte, die gemeinsame Galerie listet alle Zeichnungen des Schülers; alte JSON-Zeichnungen bleiben auswählbar und werden erst bei einer Bearbeitung regulär archiviert. Textnotizen in Übersicht nach Entwicklungsprofil, Chronologie nach Kalender, Repertoire ganz unten und Künftige Projekte vor Übungen, dort jeweils ohne Zeichentool. Beide Werkzeuge (Zeichnen, dann Text) nur in Notenlesen, Rhythmik, Harmonielehre, Technik, Gehörbildung, Improvisation und Komposition vor Übungen; Planung/Bausteine ohne beide. Bestehende Zeichenaktivierung/Vollbildgeometrie unverändert. Notenlesen: Die rechte Box bestimmt allein durch ihren natürlichen Inhalt die Zeilenhöhe des Rasters; kein künstlicher Mindesthöhen-Hinweisbereich. Die linke Box liegt absolut in der gestreckten Rasterzelle und trägt nicht zur Höhe bei. Einheitliche Template-Abstände auf allen Geräten, eine einzige Liste, sichtbare vollständige Zeilen anhand der tatsächlichen Clipping-Kante; beim Ausklappen Overlay ohne Reflow. Keine gerätespezifischen Höhen- oder Abstandsregeln. Letzte Bewertung nur aus tatsächlich erfassten Statusereignissen, keine Vorauswahl rechts.

## Notenlesen – verbindliche Innenabstände (08.12.2026)

Rechte Box mit natürlichen Inhalten und normalem Template-Abstand gap-3 zwischen Überschrift, Bewertungsreihe und Hinweis, ohne Mindesthöhe des Hinweisbereichs. Linke Themenzeilen ohne feste Mindesthöhe, mit natürlicher Textzeilenhöhe und gap-0.5; kleiner Abstand mt-1 nach der Überschrift. Keine Geräte-Sonderregeln, kein zusätzlicher Rahmen im Listenviewport, kein Einfluss der linken Box auf die gemeinsame Höhe. Mindestens Violinschlüssel, Bassschlüssel und Hilfslinien sollen in der normalen iPad-Querformat-Ansicht vollständig sichtbar sein, weitere vollständige Zeilen bei verfügbarem Platz. Beim Ausklappen unveränderte Listenpositionen und Zeilenabstände.

## Notenlesen – Abschluss der geschlossenen Themenliste (08.12.2026)

Bei verkürzter Themenliste den nach der letzten vollständig passenden Zeile verbleibenden Innenraum oberhalb der Liste anordnen (zusätzlicher dynamischer Abstand zur Überschrift), sodass unten nur der normale Box-Innenrand bleibt. Anzahl vollständiger Einträge ohne Einfluss des vorherigen Abstands berechnen. Identischer Abstand beim Öffnen, alle Auflösungen; bei vollständiger Liste kein Zusatzabstand. Rechte Box, gemeinsame Boxhöhe und Zeilenabstände unverändert.

## Schülerprofil, Unterrichtsboard und Zeichenvorlage (08.12.2026)

Schülerprofil bearbeiten: Menü und Formular in einem max-w-6xl-Container; fünf einzeilige, nicht schrumpfende Buttons bei verfügbarer Breite. Bei tatsächlichem Platzmangel ein Dropdown statt Umbruch. Nur diese Bearbeitungsansicht nutzt die neue einzeilige Variante; keine globale Änderung von Schrift oder Formularen. Unterrichtsboard-Hauptliste: feste proportionale Grid-Spalten mit minmax(0, ...), alle Zellen einzeilig, lange Titel innerhalb ihrer eigenen Zelle per Touch-Scroll oder Mausziehen verschiebbar, Ziehgesten dürfen keinen Detail-Link auslösen. Keine horizontalen Überläufe der Seite. Zeichentool: neue Zeichnungen beginnen mit Klaviersystem; bestehende Zeichnungen, Entwürfe mit Inhalt und deren Papiervorlagen bleiben erhalten.

## Auflösungsprofile und Dashboard-Gesamtstatistik (08.12.2026)

StudioSync wird für PC und iPad im Querformat optimiert, keine Hochformatoptimierung. Persönliche Layoutwerte (Schriftgröße, Dichte/Abstände, Rundungen, Schatten) werden pro Template und Bildschirmauflösung in studiosync_design.layout_profiles gespeichert; iPadOS Desktop-Safari anhand Plattform/Touch erkannt, Bildschirmauflösung statt momentaner Fensterbreite, Hoch-/Querformat erzeugt keinen weiteren Schlüssel. Ursprüngliches Template-Layout bleibt unveränderter Fallback für noch nicht konfigurierte Auflösungen. Farben/Template-Identität bleiben gemeinsam. Standardlayouts Hell/Dunkel/System erhalten eigene Profilwerte, ältere persönliche Einstellungen bleiben Fallback. Revisionsprüfung unter User-Lock schützt vor paralleler Überschreibung; ein veralteter offener Entwurf darf nicht auf neue Revision geschrieben werden. Aktivfilter der Schülerübersicht als persönliche Präferenz, keine Statusänderung. Dashboard zwei zusätzliche zunächst ausgeblendete, frei platzierbare Admin-Karten Gesamt-Schülerzahl und Erteilte Stunden (erfasste Unterrichtseinheiten, nicht 60-Minuten-Zeitstunden). Historische bestätigte Importzahlen und tatsächlich abgeschlossene Unterrichtstermine, Gruppentermine einmal, später entstandene exakte Dubletten abziehen, keine spekulativen Stunden. Bestehende Dashboard-Layouts unverändert.
