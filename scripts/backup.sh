#!/bin/bash
set -u
B=~/pool-backup
S=$B/snap-$(date +%Y%m%d-%H%M)
mkdir -p "$S"
echo "Sichere nach $S ..."
sudo docker cp public-pool_server_1:/public-pool/dist "$S/server-dist" || { echo "FEHLER: Pool-Server-Container nicht erreichbar"; exit 1; }
sudo docker cp public-pool_web_1:/var/www/html "$S/web-html" || { echo "FEHLER: Web-Container nicht erreichbar"; exit 1; }
sudo docker cp public-pool_web_1:/entrypoint.sh "$S/entrypoint.sh" 2>/dev/null
sudo docker cp public-pool_web_1:/etc/caddy/Caddyfile "$S/Caddyfile" 2>/dev/null
sudo chown -R umbrel:umbrel "$S"
tar czf "$S/pool-stats.tgz" -C ~ pool-stats
sudo tar czf "$S/db-extra.tgz" -C /home/umbrel/umbrel/app-data/public-pool/data/database slot-best.jsonl slot-rejected.jsonl 2>/dev/null
sudo chown umbrel:umbrel "$S"/*.tgz 2>/dev/null
python3 - <<'PY' > "$S/pool-stats-run.sh"
import json, subprocess, shlex
j = json.loads(subprocess.check_output(['sudo', 'docker', 'inspect', 'pool-stats']))[0]
hc = j['HostConfig']
cfg = j['Config']
cmd = ['sudo', 'docker', 'run', '-d', '--name', 'pool-stats', '--restart', (hc.get('RestartPolicy') or {}).get('Name') or 'unless-stopped']
nm = hc.get('NetworkMode')
if nm and nm not in ('default', 'bridge'):
    cmd += ['--network', nm]
else:
    for port, binds in (hc.get('PortBindings') or {}).items():
        for b in binds or []:
            cmd += ['-p', '%s:%s' % (b['HostPort'], port.split('/')[0])]
for b in hc.get('Binds') or []:
    cmd += ['-v', b]
if cfg.get('Entrypoint'):
    cmd += ['--entrypoint', cfg['Entrypoint'][0]]
cmd.append(cfg['Image'])
cmd += (cfg.get('Entrypoint') or [])[1:]
cmd += cfg.get('Cmd') or []
print('#!/bin/bash')
print(' '.join(shlex.quote(x) for x in cmd))
PY
for c in public-pool_server_1 public-pool_web_1; do
  echo "$c $(sudo docker inspect -f '{{.Image}} {{.Config.Image}}' $c)"
done > "$S/versions.txt"
ln -sfn "$S" "$B/latest"
ls -1d "$B"/snap-* | head -n -5 | xargs -r rm -rf
echo "Fertig: $S"
du -sh "$S"
