#!/usr/bin/env python3
import os, json, time, glob, subprocess, threading
OUT = '/home/umbrel/pool-stats/hw.json'
WEB = 'public-pool_web_1'
SKIP = ('coretemp', 'k10temp', 'nvme', 'zenpower', 'cpu_thermal')

def ifaces():
    r = []
    for p in glob.glob('/sys/class/net/*'):
        n = os.path.basename(p)
        if n == 'lo' or n.startswith(('veth', 'docker', 'br-', 'virbr', 'tailscale', 'tun')):
            continue
        if not os.path.exists(p + '/device'):
            continue
        try:
            if open(p + '/operstate').read().strip() != 'up':
                continue
        except Exception:
            continue
        r.append(n)
    return r

def counters():
    rx = tx = 0
    for n in ifaces():
        try:
            rx += int(open('/sys/class/net/%s/statistics/rx_bytes' % n).read())
            tx += int(open('/sys/class/net/%s/statistics/tx_bytes' % n).read())
        except Exception:
            pass
    return rx, tx

def sensors():
    temps, fans, seen = [], [], set()
    for d in sorted(glob.glob('/sys/class/hwmon/hwmon*')):
        try:
            name = open(d + '/name').read().strip()
        except Exception:
            continue
        if name in SKIP:
            continue
        for f in sorted(glob.glob(d + '/fan*_input')):
            try:
                v = int(open(f).read())
                if v >= 0:
                    fans.append(v)
            except Exception:
                pass
        for f in sorted(glob.glob(d + '/temp*_input')):
            try:
                v = int(open(f).read()) / 1000
            except Exception:
                continue
            if 0 < v < 120 and name not in seen:
                seen.add(name)
                temps.append({'n': name, 'c': round(v)})
    return temps[:3], fans

def cpufreq():
    v = []
    for f in glob.glob('/sys/devices/system/cpu/cpu[0-9]*/cpufreq/scaling_cur_freq'):
        try:
            v.append(int(open(f).read()) / 1000.0)
        except Exception:
            pass
    if not v:
        try:
            for l in open('/proc/cpuinfo'):
                if l.startswith('cpu MHz'):
                    v.append(float(l.split(':')[1]))
        except Exception:
            pass
    return round(sum(v) / len(v)) if v else None

PING = {'v': None}

def pinger():
    while True:
        v = None
        for host in ('1.1.1.1', '8.8.8.8'):
            try:
                r = subprocess.run(['ping', '-c', '1', '-W', '1', host],
                                   capture_output=True, text=True, timeout=15)
                for l in r.stdout.splitlines():
                    if 'min/avg/max' in l:
                        v = round(float(l.split('=')[1].split('/')[1]), 1)
                if v is not None:
                    break
            except Exception:
                pass
        PING['v'] = v
        time.sleep(2)

threading.Thread(target=pinger, daemon=True).start()

last = None
while True:
    try:
        now = time.time()
        rx, tx = counters()
        if last and now > last[0]:
            dt = now - last[0]
            rate_rx = max(0, (rx - last[1]) * 8 / dt)
            rate_tx = max(0, (tx - last[2]) * 8 / dt)
            temps, fans = sensors()
            data = {'rx': round(rate_rx), 'tx': round(rate_tx), 'temps': temps,
                    'fan': max(fans) if fans else None, 'mhz': cpufreq(), 'ping': PING['v'], 't': int(now)}
            tmp = OUT + '.tmp'
            open(tmp, 'w').write(json.dumps(data))
            os.chmod(tmp, 0o644)
            os.replace(tmp, OUT)
            subprocess.run('docker cp %s %s:/var/www/html/assets/hw.json' % (OUT, WEB),
                           shell=True, capture_output=True, timeout=30)
        last = (now, rx, tx)
    except Exception as e:
        print('HW-Fehler', e, flush=True)
    time.sleep(3)
