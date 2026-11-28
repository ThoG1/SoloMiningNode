import ipaddress, json, os, re, sys, time, urllib.request

D = os.environ.get('DDNS_DIR', os.path.dirname(os.path.abspath(__file__)))
API = 'https://api.cloudflare.com/client/v4'


def conf():
    c = {}
    for l in open(os.path.join(D, 'ddns.conf')):
        if '=' in l and not l.lstrip().startswith('#'):
            k, v = l.strip().split('=', 1)
            c[k.strip()] = v.strip()
    return c


def http(method, url, token=None, data=None):
    h = {'User-Agent': 'thos-ddns/1.0'}
    if token:
        h['Authorization'] = 'Bearer ' + token
        h['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None, headers=h, method=method)
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode()


def public_ip():
    for u in ('https://api.ipify.org', 'https://ifconfig.me/ip', 'https://icanhazip.com'):
        try:
            ip = http('GET', u).strip()
            if re.fullmatch(r'\d{1,3}(\.\d{1,3}){3}', ip) and ipaddress.ip_address(ip).is_global:
                return ip
        except Exception:
            pass
    return None


def log(*a):
    print(time.strftime('%Y-%m-%d %H:%M:%S'), *a, flush=True)


def run():
    c = conf()
    token, zone, name = c['TOKEN'], c['ZONE_ID'], c['NAME']
    ip = public_ip()
    if not ip:
        log('Keine oeffentliche IPv4 ermittelbar (oder CGNAT) - nichts geaendert')
        return
    base = '%s/zones/%s/dns_records' % (API, zone)
    res = json.loads(http('GET', base + '?type=A&name=' + name, token))
    if not res.get('success'):
        log('Cloudflare-Fehler:', res.get('errors'))
        return
    recs = res['result']
    body = {'type': 'A', 'name': name, 'content': ip, 'ttl': 120, 'proxied': False}
    if not recs:
        r = json.loads(http('POST', base, token, body))
        log('Eintrag angelegt:', name, '->', ip, 'ok' if r.get('success') else r.get('errors'))
    elif recs[0]['content'] != ip or recs[0].get('proxied'):
        r = json.loads(http('PUT', base + '/' + recs[0]['id'], token, body))
        log('IP geaendert:', recs[0]['content'], '->', ip, 'ok' if r.get('success') else r.get('errors'))
    elif os.environ.get('DDNS_VERBOSE'):
        log('IP unveraendert:', ip)


if __name__ == '__main__':
    try:
        run()
    except Exception as e:
        log('Fehler:', repr(e)[:200])
