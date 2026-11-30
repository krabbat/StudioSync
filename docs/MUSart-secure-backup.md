# MUSart: verschlüsselte Datensicherung und Wiederherstellung

Die Sicherung ist ein TAR-Container mit fünf separat durch GnuPG AES-256
symmetrisch verschlüsselten Dateien. Nur Manifest, Datum, Git-Commit und
Prüfsummen sind unverschlüsselt. Passphrase mindestens 20 Zeichen, ideal
zufällige lange Passphrase; keine Übergabe über Kommandozeile/Chat. Separat
vom Backup außerhalb der VM sichern. Bei Verlust der Passphrase gibt es
keinen Wiederherstellungsweg. Die Passphrase ist NICHT der SECRET_KEY.

## Erstellen (root, Wartungsfenster)
`bash scripts/secure-backup.sh create`
Die laufenden App-Dienste werden kurz gestoppt, anschließend wieder gestartet.
Ergebnis in /root/studiosync-backups. Enthält PostgreSQL-Dump, globale Rollen
inkl. Passwortverifier, aktive pg_hba.conf, Medien + HA-Diagnosen,
.env (inkl. unverändertem SECRET_KEY), migration.env und Compose-Dateien.
Redis-Cache und statische Build-Dateien sind regenerierbar. Der genaue
Git-Commit ist im Manifest dokumentiert, Quellcode im GitHub-Repository.
Eine verschlüsselte Kopie außerhalb der VM ist erforderlich.

## Erstellen und sofort vollständig prüfen (empfohlen)
`bash scripts/secure-backup.sh create-verify`
Nach der doppelten Eingabe wird dieselbe Passphrase intern für die vollständige
Wiederherstellungsprobe verwendet. Keine dritte Eingabe. Die App-Dienste
laufen während der isolierten Prüfung wieder. Die anschließende unabhängige
Prüfung mit der offline aufbewahrten Passphrase bleibt vor dem Löschen alter
Sicherungen wichtig.

## Prüfen
`bash scripts/secure-backup.sh verify /root/studiosync-backups/studiosync-....tar`
Prüft Prüfsummen, GPG-Integrität und Konfigurationsarchiv; restauriert
Rollen und DB vollständig in eine neue isolierte PostgreSQL-16-Instanz
und extrahiert Medien in deren temporären Container. Keine produktiven
Volumes, keine externen Verbindungen. Die Instanz wird anschließend gelöscht.
Kein Test einer vollständigen VM mit laufender Anwendung; dieser muss
vor einem tatsächlichen Notfall zusätzlich durchgeführt werden.

## Alte Sicherungen
`bash scripts/secure-backup.sh archive-legacy` verschlüsselt und vergleicht
alte .dump-Dateien in /root/studiosync-security-backup. Einzeln wird erst
nach erfolgreichem Bytevergleich und ausdrücklichem "ja" die Klartextkopie
entfernt. Löschen ist keine sichere physische Löschung auf SSD, Snapshots
oder anderen Sicherungen. Frühere Kopien gesondert prüfen.

## Katastrophen-Wiederherstellung (nur auf neuer, isolierter VM)
1. GPG, Docker, PostgreSQL-16-Image bereitstellen; Repository exakt auf
   Manifest-Commit auschecken. Backup auf Integrität prüfen, Passphrase
   offline bereitstellen. Keine bestehende produktive Datenbank überschreiben.
2. Konfigurationsarchiv entschlüsseln und in ein rootgeschütztes Verzeichnis
   extrahieren; .env und migration.env mit Modus 0600 wiederherstellen.
   SECRET_KEY unverändert übernehmen. Compose-Overrides kontrollieren.
3. PostgreSQL mit temporärem Bootstrap-Superuser (nicht studio_user)
   und leerem Volume initialisieren; Rollen aus roles.gpg via psql
   mit ON_ERROR_STOP wiederherstellen. Datenbank aus database.gpg mit
   pg_restore --exit-on-error --create in postgres restaurieren.
4. Aktive HBA-Konfiguration aus pg_hba.gpg übernehmen; reload und
   lokale Admin-/App-/Migration-Logins prüfen. Keine Ports öffentlich
   freigeben. Vor Entfernen des Bootstrap-Kontos lokale Admin-Funktion testen.
5. Media- und HA-Volume aus media.gpg wiederherstellen, Rechte kontrollieren.
   Backend/Frontend aufbauen. Worker und externe E-Mail-/Zahlungs-/
   Kalenderaktionen während des Testlaufs deaktiviert halten.
6. App-Zugriff, Authy, Entschlüsselung, Schülerdaten, Rechnungen und Dateien
   prüfen; erst nach Freigabe externe Anbindungen und Worker einschalten.
   Bei Unsicherheit nicht an der produktiven VM experimentieren.

Keine Backup-Passphrase oder tatsächlichen Secrets im Repository speichern.
