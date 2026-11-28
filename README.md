# SoloMiningNode Germany

Angepasste Oberfläche, Statistik und Zusätze für einen Bitcoin-Solo-Mining-Pool.
Basis ist [Public Pool](https://github.com/benjamin-wilson/public-pool) (GPL-3.0) auf einem Umbrel-Node.
Live: https://solominingnode.de

Dieses Repo ist eine Sammlung meiner Änderungen, keine fertige Installation.

## Inhalt
- `ui/thos-box.js`: Zusätze für die Weboberfläche (Charts, Kacheln, High Scores, Worker Count History, Server-Zeile u. a.), wird per `<script>` in die Seite eingebunden
- `ui/main.*.js`, `ui/index.html`: angepasste Oberfläche von Public Pool (Charts, Achsen)
- `server/`: geänderte Dateien des Pool-Servers (Zählung abgelehnter Shares, Best-Difficulty-Aufzeichnung, Pool-Kennung)
- `tools/collector.py`: Sammler (Port 8099) mit Statistik-Schnittstellen (`/total.json`, `/rejected.json`, `/wc5.json` u. a.)
- `tools/hw.py`, `visitors.py`, `ddns.py`: Hilfsdienste (Systemdaten und Ping, anonymer Besucherzähler, Cloudflare-DDNS)
- `scripts/`: Sicherung und Wiederherstellung
- `systemd/`: Vorlage für die Zusatzdienste

Hinweis: Änderungen in den Docker-Containern gehen bei einem Neustart der App verloren und müssen neu eingespielt werden (`scripts/restore.sh`).
Tokens, Datenbanken und IP-Adressen sind nicht enthalten.

## Lizenz
GPL-3.0, wie das Original.
