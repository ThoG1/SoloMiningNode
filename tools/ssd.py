#!/usr/bin/env python3
import subprocess, json, re, time, glob, os
OUT = '/home/umbrel/pool-stats/ssd.json'
WEB = 'public-pool_web_1'
IMG = 'smartctl-local'

def sh(c, t=300):
    return subprocess.run(c, shell=True, capture_output=True, text=True, timeout=t)

def ensure_img():
    if sh('docker image inspect %s' % IMG).returncode == 0:
        return
    sh('docker rm -f smartctl-build')
    sh('docker run --name smartctl-build --entrypoint sh node:20-alpine -c "apk add --no-cache smartmontools >/dev/null 2>&1"')
    sh('docker commit smartctl-build %s; docker rm -f smartctl-build' % IMG)

def smart():
    ensure_img()
    t = sh('docker run --rm --privileged -v /dev:/dev --entrypoint smartctl %s -a /dev/nvme0' % IMG).stdout
    def g(p):
        m = re.search(p, t)
        return m.group(1).replace(',', '') if m else None
    used = g(r'Percentage Used:\s+(\d+)%')
    if used is None:
        return None
    du = g(r'Data Units Written:\s+([\d,]+)')
    return {
        'used': int(used),
        'health': 100 - int(used),
        'spare': int(g(r'Available Spare:\s+(\d+)%') or 0),
        'temp': int(g(r'Temperature:\s+(\d+) Celsius') or 0),
        'tb': round(int(du) * 512000 / 1e12, 2) if du else None,
        'poh': int(g(r'Power On Hours:\s+([\d,]+)') or 0),
        'unsafe': int(g(r'Unsafe Shutdowns:\s+([\d,]+)') or 0),
        'media': int(g(r'Media and Data Integrity Errors:\s+([\d,]+)') or 0),
    }

def live_temp():
    for f in glob.glob('/sys/class/nvme/nvme0/hwmon*/temp1_input'):
        try:
            return round(int(open(f).read().strip()) / 1000)
        except Exception:
            pass
    return None

data, last = None, 0
while True:
    try:
        if data is None or time.time() - last > 1800:
            d = smart()
            if d:
                data, last = d, time.time()
        if data:
            lt = live_temp()
            if lt:
                data['temp'] = lt
            data['t'] = int(time.time())
            tmp = OUT + '.tmp'
            open(tmp, 'w').write(json.dumps(data))
            os.chmod(tmp, 0o644)
            os.replace(tmp, OUT)
            sh('docker cp %s %s:/var/www/html/assets/ssd.json' % (OUT, WEB), 30)
    except Exception as e:
        print('SSD-Fehler', e, flush=True)
    time.sleep(10)
