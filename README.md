# SoloMiningNode Germany
<img src="Screenshot%202026-12-07%20at%2017-27-25%20SoloMiningNode%20%E2%80%93%20Bitcoin%20Solo%20Mining%20Pool%20(100%20%25%20Auszahlung).png" width="700">
Angepasste Oberfläche, Statistik und Zusätze für einen Bitcoin-Solo-Mining-Pool.
Basis ist [Public Pool](https://github.com/benjamin-wilson/public-pool) (GPL-3.0) auf einem Umbrel-Node.
Live: https://solominingnode.de

Dieses Repo ist eine Sammlung meiner Änderungen, keine fertige Installation.

## Inhalt
- `ui/thos-box.js`: Zusätze für die Weboberfläche (Charts, Kacheln, High Scores, Worker Count History, Server-Zeile u. a.), wird per `<script>` in die Seite eingebunden
- `ui/main.*.js`, `ui/index.html`: angepasste Oberfläche von Public Pool (Charts, Achsen)
- `server/`: geänderte Dateien des Pool-Servers (Zählung abgelehnter Shares, Best-Difficulty-Aufzeichnung, Pool-Kennung)
- `tools/collector.py`: Sammler (Port 8099) mit Statistik-Schnittstellen (`/total.json`, `/rejected.json`, `/wc5.json` u. a.)
- `scripts/`: Sicherung und Wiederherstellung
- `systemd/`: Vorlage für die Zusatzdienste

## Lizenz
GPL-3.0

SoloMiningNode.de ist ein Bitcoin SOLO Mining Pool

Reward: 100%
Fee:     0 %

Verbindung für die Miner :

Server:
stratum+tcp://stratum.solominingnode.de:2018

Benutzername:
Bitcoin-Adresse.Workername

Passwort:
x



