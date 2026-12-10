# Manitu media gateway (deployment template, PHP 8.1+)

This package is not deployed automatically. The studio owner must verify the hosting
tariff, private filesystem access and streaming/PHP resource limits first.

- Create a dedicated restricted SFTP account and a private media folder outside
  all public web roots. Verify that the PHP account can read that same folder.
  Do not point the HTTPS document root at the media directory. Never use public
  static video URLs as a workaround for an unconfigured gateway.
- Create an HTTPS subdomain (for example media.musart.de) with only media.php
  in its document root. Place the private configuration file outside all web roots.
  Set its absolute filename in media.php and the physical media root in the config.
  Use a random 32-byte shared secret (64 hexadecimal characters, e.g. openssl rand -hex 32).
  Keep it out of Git and logs; enter the identical secret in StudioSync.
- Obtain and verify the SFTP server's SHA256 host-key fingerprint from the provider
  or a previously trusted connection. Do not blindly trust the first network response.
  Configure the actual SFTP host, port, user, private root as seen by SFTP and the HTTPS
  gateway URL in Settings > Media storage. The SFTP path may differ from the PHP path;
  use / only when the SFTP account is restricted to that private media directory.
- Test the saved SFTP connection. Upload only permitted videos via SFTP, then scan
  in Materials > Links > Import video. StudioSync signs short-lived playback URLs.
  Playback is direct from the web host, not through the home server.
- Test missing/invalid/expired tickets (403), direct static file access (denied),
  path traversal (denied), a valid signed GET and byte-range GET (206), and iPad seeking.
  PHP must support realpath, read access and sustained range responses. If these
  cannot be guaranteed on the hosting plan, do not enable the gateway in production.
- The configured quota is a planning limit, not a Manitu account quota. The app
  does not upload/delete files or enforce provider storage limits in this phase.
  Keep independent backups. Do not delete the existing Nextcloud until its data
  is secured and the new playback path is verified.

Tickets are bearer capabilities valid for one hour. Avoid query-string logging
where possible; HTTPS is mandatory. Revoking a ticket requires rotating the
shared secret on both sides. Do not publish URLs or forward them to students.
