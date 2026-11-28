#!/bin/bash
set -u
B=~/pool-backup
S="${1:-$B/latest}"
[ -e "$S" ] || { echo "Keine Sicherung gefunden: $S"; exit 1; }
S=$(readlink -f "$S")
echo "Stelle wieder her aus: $S"
for c in public-pool_server_1 public-pool_web_1; do
  sudo docker inspect "$c" >/dev/null 2>&1 || { echo "Container $c fehlt. Erst Public Pool in Umbrel installieren und starten."; exit 1; }
done
NOW=$(for c in public-pool_server_1 public-pool_web_1; do echo "$c $(sudo docker inspect -f '{{.Image}} {{.Config.Image}}' $c)"; done)
if [ "$NOW" != "$(cat "$S/versions.txt")" ]; then
  echo "WARNUNG: Die Pool-Version unterscheidet sich von der Sicherung."
  echo "Das Einspielen kann bei einer neuen Version Fehler verursachen."
  read -r -p "Trotzdem fortfahren? (ja/nein) " a
  [ "$a" = "ja" ] || { echo "Abgebrochen."; exit 1; }
fi
echo "1/4 Sammler-Dateien ..."
[ -f ~/pool-stats/collector.py ] || tar xzf "$S/pool-stats.tgz" -C ~
[ -f "$S/db-extra.tgz" ] && sudo tar xzf "$S/db-extra.tgz" -C /home/umbrel/umbrel/app-data/public-pool/data/database 2>/dev/null
echo "2/4 Oberflaeche ..."
sudo docker cp "$S/web-html/." public-pool_web_1:/var/www/html/
[ -f ~/pool-stats/thos-box.js ] && sudo docker cp ~/pool-stats/thos-box.js public-pool_web_1:/var/www/html/assets/thos-box.js
sudo docker exec public-pool_web_1 sh -c 'chmod -R a+rX /var/www/html'
echo "3/4 Pool-Server (Miner verbinden sich kurz neu) ..."
sudo docker cp "$S/server-dist/." public-pool_server_1:/public-pool/dist/
sudo docker restart public-pool_server_1
echo "4/4 Sammler ..."
if sudo docker ps -a --format '{{.Names}}' | grep -qx pool-stats; then
  sudo docker restart pool-stats
else
  bash "$S/pool-stats-run.sh"
fi
echo "FERTIG. Seite mit Strg+F5 neu laden."
