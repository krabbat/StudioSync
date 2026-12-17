# StudioSync – Verbindliche Entwicklungsrichtlinien

## 1. Allgemeine Arbeitsweise

- Kommunikation mit dem Auftraggeber auf Deutsch.
- Ausschließlich die ausdrücklich beauftragte Aufgabe bearbeiten.
- Keine eigenmächtigen Erweiterungen, Optimierungen oder Refactorings.
- Bestehende Funktionalität und Daten vollständig erhalten.
- Bei unklaren Anforderungen vor der Umsetzung nachfragen.
- Konzeptbesprechungen sind keine Implementierungsfreigabe.
- Produktivstart: 01.01.2027.
- Stabilität und Zuverlässigkeit haben Vorrang vor neuen Funktionen.

## 2. Entwicklungsumgebung

- Lokale Entwicklung: Windows, Visual Studio Code.
- Projektverzeichnis: C:\Daten\StudioSync
- Repository: krabbat/StudioSync
- Entwicklungsbranch: musart-development
- Frontend: Next.js, TypeScript, React.
- Backend: Django, Django REST Framework.
- Datenbank: PostgreSQL.
- Laufzeitumgebung: Docker Compose.
- Server: Proxmox VM 111, Debian.
- Serveradresse: 192.168.10.76
- Serververzeichnis: /opt/studiosync
- Produktivdomain: studiosync.musart.de

## 3. Git und Aktualisierung

- Vor Änderungen Git-Status und aktiven Branch prüfen.
- Ausschließlich im Branch musart-development arbeiten.
- Vorhandene lokale Änderungen nicht überschreiben.
- Keine Änderungen am main-Branch.
- Keine erzwungenen Pushs oder destruktiven Git-Befehle.
- Aktualisierungen grundsätzlich mit git pull --ff-only.
- Commit und Push nur nach ausdrücklicher Freigabe.
- Deployment ausschließlich nach ausdrücklicher Freigabe.
- Nur tatsächlich betroffene Docker-Dienste neu bauen.
- Erforderliche Migrationen berücksichtigen.
- Keine eigenmächtigen Änderungen an Serverkonfiguration,
  Reverse-Proxy, Datenbank oder externen Integrationen.

## 4. Designsystem

Verbindliche Referenzen:
- docs/development/studiosync-design-system.md
- docs/APPEARANCE_SYSTEM.md

- Bestehende zentrale Komponenten und Templates verwenden.
- Keine unnötigen individuellen Layoutlösungen.
- Farben, Abstände, Typografie, Feldhöhen, Buttonhöhen
  und Rundungen konsistent halten.
- Light Mode und Dark Mode berücksichtigen.
- Daten stehen im Vordergrund, Hilfswerkzeuge sind nachgeordnet.
- Zurück-Button links neben der Seitenüberschrift.
- Funktionsbuttons oben rechts konsistent gruppieren.
- Rubrikbezeichnungen einzeilig, linksbündig, mit Doppelpunkt.
- Listen und Tabellen ohne unnötige Zeilenumbrüche.
- Keine ausschließlich per Mouseover erreichbaren Funktionen.
- Touchbedienung auf dem iPad vollständig berücksichtigen.
- Admin-Frontend für PC und iPad im Querformat optimieren.
- Schüler-Frontend zusätzlich für Smartphones optimieren.
- Gemeinsame Komponenten zwischen Admin- und Schülerbereich
  wiederverwenden, soweit Berechtigungen dies erlauben.
- Keine eigenmächtigen Änderungen am globalen Designsystem.

## 5. Mehrsprachigkeit

- Deutsch und Englisch verbindlich unterstützen.
- Deutsch ist Standardsprache.
- Bestehende next-intl-Infrastruktur verwenden.
- frontend/messages/de.json und en.json synchron pflegen.
- Keine fest codierten übersetzbaren UI-Texte.
- Datumsformat, Zahlenformat und Währung lokalisieren.
- Deutsche Standarddarstellung: TT.MM.JJJJ und EUR.
- Bestehende Sprachwahl und deren Speicherung erhalten.

## 6. Sicherheit und Datenschutz

- Bestehende Authentifizierung und Berechtigungen erhalten.
- Admin-, Lehrer-, Schüler- und Familienrechte strikt trennen.
- Zugriffsbeschränkungen auch serverseitig durchsetzen.
- Keine Zugangsdaten, Tokens oder Passwörter veröffentlichen.
- Keine personenbezogenen Daten unnötig ausgeben.
- Keine produktiven Daten für automatisierte Tests verwenden.
- Keine Änderungen an produktiven Daten ohne Freigabe.
- Keine Sicherheitsmechanismen zur Fehlerbehebung umgehen.
- Bestehende Backup-Verfahren beachten.

Referenzen:
- docs/GDPR_COMPLIANCE.md
- docs/MUSart-secure-backup.md
- docs/CALENDAR_PRIVACY_GUIDE.md

## 7. Tests und Qualitätssicherung

- Aufgabenbezogene Tests durchführen.
- Relevante Regressionstests berücksichtigen.
- Bestehende Tests nicht zur Fehlerumgehung abschwächen.
- Bei Frontend-Änderungen TypeScript und Build berücksichtigen.
- Bei Backend-Änderungen relevante Django-Tests ausführen.
- Migrationen und Datenkompatibilität prüfen.
- Nicht ausgeführte Tests ausdrücklich benennen.
- Keine erfolgreiche Prüfung behaupten, die nicht stattfand.
- Bei wiederholten Fehlschlägen Rücksprache halten.

## 8. Kontingentsparende Arbeitsweise

- Nur aufgabenrelevante Dateien und Funktionen untersuchen.
- Keine vollständige Repository-Analyse ohne Notwendigkeit.
- Vorhandene Dokumentation gezielt verwenden.
- Keine wiederholten Abfragen unveränderter Informationen.
- Terminalausgaben auf relevante Ergebnisse beschränken.
- Unnötige Tool-Aufrufe vermeiden.
- Keine umfangreichen Berichte ohne Anforderung.
- Keine eigenmächtige Erweiterung des Arbeitsumfangs.
- Bei Hindernissen gezielt Rücksprache halten.

## 9. Projektdokumentation

Weitere Referenzen bei thematischem Bedarf:
- docs/architecture.md
- docs/api.md
- docs/database.md
- docs/BILLING.md
- docs/MESSAGING.md
- docs/ROADMAP.md
- docs/modules/

MemPalace und Obsidian dienen als ergänzende Quellen
für Projektentscheidungen und Arbeitsanweisungen.

Bei Widersprüchen zwischen Dokumentation und aktuellem
Projektstand Rücksprache mit dem Auftraggeber halten.

## 10. Abschluss eines Arbeitsauftrags

Kompakt berichten:
- Was wurde geändert?
- Welche Dateien wurden geändert?
- Welche Tests wurden durchgeführt?
- Welche Probleme sind noch offen?
- Sind Migrationen oder Deployment-Schritte erforderlich?

Keine weiteren Änderungen ohne Auftrag.

- MemPalace zur Recherche bisheriger Projektentscheidungen
  und zur Dokumentation abgeschlossener Arbeiten verwenden.
- In MemPalace relevante Änderungen, Entscheidungen,
  Testergebnisse und offene Aufgaben dokumentieren.
- Obsidian ausschließlich als Informationsquelle verwenden.
- Keine Dateien im Obsidian-Vault erstellen, ändern oder löschen.
- Keine redundanten Dokumentationseinträge erzeugen.