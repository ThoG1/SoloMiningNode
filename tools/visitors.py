#!/usr/bin/env python3
import subprocess, sqlite3, re, time, json, hashlib, os, ipaddress, calendar, secrets

DIR = '/home/umbrel/pool-stats'
DB = DIR + '/visitors.sqlite'
OUT = DIR + '/visitors.json'
PROXY = 'public-pool_proxy_1'
WEB = 'public-pool_web_1'
OWN = {'DEINE.OEFFENTLICHE.IP'}   # eigene IPs, werden nicht gezaehlt
MON = {m: i for i, m in enumerate(['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], 1)}
LINE = re.compile(r'\[(\d+)/(\w+)/(\d+):(\d+):(\d+):(\d+) \+0000\] "GET /assets/visitors\.json\?(\S*) [^"]*" \d+ \d+ "[^"]*" "([^"]*)" "([^"]*)"')
VID = re.compile(r'(?:^|&)vid=([A-Za-z0-9-]{8,64})(?:&|$)')
BOT = re.compile(r'bot|crawl|spider|curl|wget|python|monitor|uptime|scan', re.I)

def db():
    c = sqlite3.connect(DB)
    c.execute('create table if not exists v(h text primary key, first integer, last integer)')
    c.execute('create table if not exists meta(k text primary key, v text)')
    return c

def meta(c, k, d=None):
    r = c.execute('select v from meta where k=?', (k,)).fetchone()
    return r[0] if r else d

def setmeta(c, k, v):
    c.execute('insert or replace into meta values(?,?)', (k, str(v)))

def run():
    c = db()
    salt = meta(c, 'salt')
    if not salt:
        salt = secrets.token_hex(16)
        setmeta(c, 'salt', salt)
    last = int(meta(c, 'ts', '0'))
    cmd = ['docker', 'logs']
    if last:
        cmd += ['--since', str(last - 300)]
    cmd.append(PROXY)
    p = subprocess.run(cmd, capture_output=True, text=True, errors='replace')
    mx = last
    for ln in (p.stdout + '\n' + p.stderr).splitlines():
        m = LINE.search(ln)
        if not m:
            continue
        d, mo, y, H, M, S, qs, ua, xff = m.groups()
        v = VID.search(qs)
        if not v:
            continue
        ts = calendar.timegm((int(y), MON.get(mo, 1), int(d), int(H), int(M), int(S)))
        mx = max(mx, ts)
        ip = xff.split(',')[0].strip()
        if not ip or ip == '-' or ip in OWN or BOT.search(ua):
            continue
        try:
            a = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if a.is_private or a.is_loopback or a.is_link_local:
            continue
        h = hashlib.sha256((salt + v.group(1)).encode()).hexdigest()[:16]
        c.execute('insert into v values(?,?,?) on conflict(h) do update set first=min(first,excluded.first), last=max(last,excluded.last)', (h, ts, ts))
    if mx:
        setmeta(c, 'ts', mx)
    c.commit()
    now = int(time.time())
    h24 = c.execute('select count(*) from v where last>=?', (now - 86400,)).fetchone()[0]
    tot = c.execute('select count(*) from v').fetchone()[0]
    c.close()
    open(OUT, 'w').write(json.dumps({'h24': h24, 'total': tot, 't': now}))
    os.chmod(OUT, 0o644)
    subprocess.run(['docker', 'cp', OUT, WEB + ':/var/www/html/assets/visitors.json'], capture_output=True)
    subprocess.run(['docker', 'exec', WEB, 'chmod', '644', '/var/www/html/assets/visitors.json'], capture_output=True)

PEERS_OUT = DIR + '/peers.json'
PEERS_CMD = 'bitcoin-cli -rpcconnect=$BITCOIND_IP -rpcport=$RPC_PORT -rpcuser=$RPC_USER -rpcpassword=$RPC_PASS getnetworkinfo'

def peers():
    p = subprocess.run(['docker', 'exec', 'bitcoin_app_1', 'sh', '-c', PEERS_CMD], capture_output=True, text=True, timeout=20)
    j = json.loads(p.stdout)
    ver = re.search(r'Satoshi:([0-9.]+)', j.get('subversion', ''))
    out = {'c': j['connections'], 'in': j.get('connections_in'), 'out': j.get('connections_out'), 'ver': ver.group(1) if ver else '', 't': int(time.time())}
    try:
        global _tx, _txt
        bc = int(subprocess.run(['docker', 'exec', 'bitcoin_app_1', 'sh', '-c', PEERS_CMD.replace('getnetworkinfo', 'getblockcount')], capture_output=True, text=True, timeout=20).stdout.strip())
        out['last'] = bc
        out['h'] = bc + 1
        if '_tx' not in globals() or time.time() - _txt > 30 or _tx[0] != bc:
            t = subprocess.run(['docker', 'exec', 'bitcoin_app_1', 'sh', '-c', PEERS_CMD.replace('getnetworkinfo', 'getblocktemplate \'{"rules":["segwit"]}\'')], capture_output=True, text=True, timeout=60)
            _tx = (bc, len(json.loads(t.stdout).get('transactions', [])))
            _txt = time.time()
        out['tx'] = _tx[1]
    except Exception as e:
        print('Block-Fehler:', e, flush=True)
    open(PEERS_OUT, 'w').write(json.dumps(out))
    os.chmod(PEERS_OUT, 0o644)
    subprocess.run(['docker', 'cp', PEERS_OUT, WEB + ':/var/www/html/assets/peers.json'], capture_output=True)

SYS_OUT = '/home/umbrel/pool-stats/sysload.json'
_cpu_prev = None

def sysload():
    global _cpu_prev
    import glob, shutil
    v = [int(x) for x in open('/proc/stat').readline().split()[1:]]
    idle = v[3] + (v[4] if len(v) > 4 else 0)
    tot = sum(v)
    cpu = None
    if _cpu_prev and tot > _cpu_prev[0]:
        cpu = max(0.0, min(100.0, 100.0 * (1 - (idle - _cpu_prev[1]) / (tot - _cpu_prev[0]))))
    _cpu_prev = (tot, idle)
    mi = {}
    for l in open('/proc/meminfo'):
        k, _, r = l.partition(':')
        mi[k] = int(r.split()[0])
    mt, ma = mi.get('MemTotal', 0), mi.get('MemAvailable', 0)
    temp = None
    for f in glob.glob('/sys/class/thermal/thermal_zone*/temp'):
        try:
            t = int(open(f).read().strip()) / 1000.0
            if 0 < t < 130 and (temp is None or t > temp):
                temp = t
        except Exception:
            pass
    du = shutil.disk_usage('/')
    out = {
        'cpu': round(cpu, 1) if cpu is not None else None,
        'ram': round(100.0 * (mt - ma) / mt, 1) if mt else None,
        'ram_used': round((mt - ma) / 1048576.0, 1), 'ram_total': round(mt / 1048576.0, 1),
        'temp': round(temp, 1) if temp is not None else None,
        'disk': round(100.0 * du.used / du.total, 1), 'disk_free': round(du.free / 1e9, 0),
        'load': round(os.getloadavg()[0], 2), 't': int(time.time())
    }
    open(SYS_OUT, 'w').write(json.dumps(out))
    os.chmod(SYS_OUT, 0o644)
    subprocess.run(['docker', 'cp', SYS_OUT, WEB + ':/var/www/html/assets/sysload.json'], capture_output=True)

def sys_loop():
    while True:
        try:
            sysload()
        except Exception as e:
            print('Sys-Fehler:', e, flush=True)
        time.sleep(3)

import threading
threading.Thread(target=sys_loop, daemon=True).start()

n = 0
while True:
    try:
        peers()
    except Exception as e:
        print('Peers-Fehler:', e, flush=True)
    if n % 6 == 0:
        try:
            run()
        except Exception as e:
            print('Fehler:', e, flush=True)
    n += 1
    time.sleep(10)
