import routing
import itertools
import json
import math
import socket
import struct
import subprocess
import sys
import threading
from contextlib import suppress
from pathlib import Path
from time import monotonic

AUDIO_IDS = itertools.count(1)


class Audio:
    def __init__(self, kind, target):
        self.id = next(AUDIO_IDS)
        self.target = target
        self.kind = kind
        self.changed = threading.Condition()
        self.seq = 0
        self.drops = 0
        self.processing = []
        self.latest = {'status': '확인 중'}
        self.last = monotonic()
        self.process = subprocess.Popen([sys.executable, '-u', str(Path(__file__).with_name('audio_probe.py')), 'live'],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        try:
            self.process.stdin.write(json.dumps([kind, target]) + '\n')
            self.process.stdin.flush()
        except OSError:
            self.process.kill()
            self.process.wait()
            self.process.stdout.close()
            with suppress(OSError):
                self.process.stdin.close()
            raise
        self.choices = {}
        self.active = set()
        threading.Thread(target=self.read, daemon=True).start()

    def snapshot(self):
        with self.changed:
            return dict(self.latest), self.seq, self.drops, self.last, self.id

    def choose(self, key, number, snapshot=None):
        if snapshot is None:
            latest, seq = self.latest, self.seq
        else:
            latest, seq = snapshot
        if not number:
            self.choices.pop(key, None)
        elif key not in self.choices or self.choices[key][0] != number:
            self.choices[key] = (number, seq, None)
        active = {v[0] for v in self.choices.values()}
        if active != self.active and self.process.poll() is None:
            self.active = active
            with suppress(OSError, ValueError):
                self.process.stdin.write(json.dumps(sorted(active)) + '\n')
                self.process.stdin.flush()
        if not number:
            return None
        _, start, baseline = self.choices[key]
        item = latest.get('isolated', {}).get(str(number))
        if not item or seq <= start:
            return None
        reading = item['readings'][0]
        if baseline is None or baseline > reading['clips']:
            baseline = reading['clips']
            self.choices[key] = (number, start, baseline)
        return dict(item, readings=[dict(reading, clips=reading['clips']-baseline)])

    def read(self):
        try:
            with self.process.stdout as stream:
                for line in stream:
                    data = json.loads(line)
                    with self.changed:
                        self.latest = data
                        self.last = monotonic()
                        if data['status'] == '수신 중':
                            self.seq += 1
                            ms = data.get('processingMs')
                            if isinstance(ms, (int, float)) and math.isfinite(ms):
                                self.processing.append((self.seq, float(ms)))
                                if len(self.processing) > 7200:
                                    del self.processing[:len(self.processing) - 7200]
                        elif '누락' in data['status']:
                            self.drops += 1
                        self.changed.notify_all()
        finally:
            self.process.wait()
            with suppress(OSError):
                self.process.stdin.close()
            with self.changed:
                if self.latest['status'] in ('수신 중', '확인 중'):
                    self.latest = {'status': '장치 열기 실패'}
                self.changed.notify_all()

    def check(self, kind, target):
        if kind != self.kind or target != self.target:
            return '입력 오류'
        with self.changed:
            before = self.seq
            self.changed.wait_for(lambda: self.seq > before or self.process.poll() is not None, 3)
            if self.seq > before:
                return '수신 중'
            status = self.latest['status']
            return status if status not in ('수신 중','확인 중') else '3초간 데이터 없음'

    def metrics(self, since=0):
        with self.changed:
            window = [(seq, ms) for seq, ms in self.processing if since < seq <= since + 3600]
            status = self.latest.get('status', '')
            seq, drops, worker_id = self.seq, self.drops, getattr(self, 'id', 0)
        expected = list(range(since + 1, since + 1 + len(window)))
        contiguous = [s for s, _ in window] == expected
        ordered = sorted(ms for _, ms in window) if contiguous else []
        p95 = ordered[min(len(ordered) - 1, 3419 if len(ordered) >= 3600 else int((len(ordered) - 1) * .95))] if ordered else None
        return dict(kind=self.kind, workerId=worker_id, status=status, seq=seq, drops=drops,
                    count=len(window), contiguous=contiguous, complete=contiguous and len(window) == 3600,
                    p95Ms=p95, maxMs=ordered[-1] if ordered else None)

    def close(self):
        if self.process.poll() is None:
            self.process.kill()


def unpack_meter(packet, osc):
    for alias, count in (('/lm1', 96), ('/lm2', 49), ('/meters/1', 96)):
        prefix = osc(alias, ',b') + struct.pack('>I', 4 + count * 4) + struct.pack('<I', count)
        if packet.startswith(prefix) and len(packet) == len(prefix) + count * 4:
            return ('/lm1' if alias == '/meters/1' else alias), struct.unpack_from(f'<{count}f', packet, len(prefix))
    return None, ()


class Desk:
    def __init__(self, ip, osc, identify, monitor=True):
        self.monitor = monitor
        self.ready = threading.Event()
        self.sock = socket.socket(type=socket.SOCK_DGRAM)
        self.status = '확인 중'
        self.values = {}
        self.nodes = {}
        self.selected = set()
        self.rta = (-math.inf, [])
        self.rta_source = (-math.inf, None)
        self.lock = threading.Lock()
        self.started = monotonic()
        threading.Thread(target=self.run, args=(ip, osc, identify), daemon=True).start()

    def run(self, ip, osc, identify):
        try:
            self.status = identify(self.sock, ip)
            self.ready.set()
            if self.status != '연결됨':
                return
            self.sock.settimeout(.1)
            refresh = query = legacy = 0
            allowed = set()
            base_allowed = set()
            pending = []
            pending_set = set()
            urgent_set = set()
            last_selected = set()
            last_pair = []
            next_batch = 0

            def enqueue(paths, urgent=False):
                for p in paths:
                    if urgent:
                        urgent_set.add(p)
                    if p in pending_set:
                        if urgent:
                            pending.remove(p)
                            pending.append(p)
                    else:
                        pending_set.add(p)
                        pending.append(p)

            def select_nodes(numbers, nodes):
                out = []
                for number in sorted(numbers):
                    base = f'ch/{number:02}' if number else 'main/st'
                    out.extend(f'{base}/{s}' for s in ['mix', 'eq', 'insert', 'dyn'] + [f'eq/{i}' for i in range(1, 5 if number else 7)])
                    if number:
                        src = routing.source(nodes.get(f'{base}/config', ''))
                        physical = routing.card({'config/routing/CARD': nodes.get('config/routing/IN', '')}, src) if src else ''
                        if physical.startswith('AN') and 1 <= int(physical[2:]) <= 32:
                            out.append(f'headamp/{int(physical[2:])-1:03}')
                        out.append(f'{base}/preamp')
                        out.extend(f'{base}/mix/{i:02}' for i in range(1, 17))
                return out

            def pair_nodes(pair):
                out = [f'fxrtn/{i:02}/mix/{b:02}' for i in range(1, 9) for b in pair]
                for b in pair:
                    out.extend(f'bus/{b:02}/{s}' for s in ['dyn', 'eq'] + [f'eq/{n}' for n in range(1, 7)])
                return out

            while self.sock.fileno() >= 0:
                now = monotonic()
                if not self.monitor:
                    if now >= legacy:
                        self.sock.send(osc('/meters', ',s', '/meters/1'))
                        legacy = now + 8
                    refresh = query = 0
                    allowed = set()
                    base_allowed = set()
                    pending.clear()
                    pending_set.clear()
                    urgent_set.clear()
                    last_selected = set()
                    last_pair = []
                if self.monitor and now >= refresh:
                    self.sock.send(osc('/xremote'))
                    for n in (1, 2, 15):
                        alias = f'/lm{n}'
                        self.sock.send(osc('/renew', ',s', alias) if refresh else
                                       osc('/batchsubscribe', ',ssiii', alias, f'/meters/{n}') + bytes(12))
                    refresh = now + 8
                if self.monitor:
                    selected = set(self.selected)
                    if now >= query:
                        nodes = {p: v for p, (t, v) in self.nodes.items() if now - t < 3}
                        pair = routing.broadcast(nodes)
                        base_allowed = {f'ch/{i:02}/config' for i in range(1, 33)}
                        base_allowed.update(['config/routing/CARD', 'config/buslink', 'config/routing/IN', 'config/userrout/out'])
                        for i in range(1, 33):
                            base_allowed.add(f'ch/{i:02}/insert')
                        for i in range(1, 17):
                            base_allowed.add(f'outputs/main/{i:02}')
                            for suffix in ('config', 'mix', 'insert'):
                                base_allowed.add(f'bus/{i:02}/{suffix}')
                        for i in range(1, 9):
                            if i <= 4:
                                base_allowed.add(f'fx/{i}/source')
                            base_allowed.update([f'fx/{i}', f'fx/{i}/par', f'fxrtn/{i:02}/mix'])
                        base_allowed.update(pair_nodes(pair))
                        priority = select_nodes(selected | {0}, nodes)
                        allowed = base_allowed | set(priority)
                        carry = [p for p in pending if p in urgent_set and p in allowed]
                        self.sock.send(osc('/-stat/rtasource'))
                        pending.clear()
                        pending_set.clear()
                        urgent_set.clear()
                        enqueue(sorted(base_allowed - set(priority), reverse=True))
                        enqueue(sorted(set(priority), reverse=True))
                        enqueue(carry, urgent=True)
                        last_selected = selected
                        last_pair = pair
                        query = query + 1 if query and now - query < 1 else now + 1
                    elif selected != last_selected:
                        added = selected - last_selected
                        removed = last_selected - selected
                        last_selected = selected
                        nodes = {p: v for p, (t, v) in self.nodes.items() if now - t < 3}
                        if removed:
                            priority = select_nodes(selected | {0}, nodes)
                            allowed = base_allowed | set(priority)
                            pending[:] = [p for p in pending if p in allowed]
                            pending_set &= allowed
                            urgent_set &= allowed
                        if added:
                            keep = [p for p in pending if p in urgent_set]
                            added_nodes = select_nodes(added, nodes)
                            allowed.update(added_nodes)
                            enqueue(sorted(added_nodes, reverse=True), urgent=True)
                            enqueue(keep, urgent=True)
                # FW 4.06은 한꺼번에 보낸 노드 조회 중 일부만 응답한다.
                if pending and now >= next_batch:
                    for _ in range(min(8, len(pending))):
                        path = pending.pop()
                        pending_set.discard(path)
                        urgent_set.discard(path)
                        self.sock.send(osc('/node', ',s', path))
                    next_batch = now + .014
                cap = .004 if pending else .05
                if self.monitor:
                    due = min([query, refresh] + ([next_batch] if pending else []))
                    cap = max(.001, min(cap, due - now))
                self.sock.settimeout(cap)
                try:
                    packet = self.sock.recv(4096)
                except socket.timeout:
                    continue
                alias, values = unpack_meter(packet, osc)
                with self.lock:
                    for i, value in enumerate(values):
                        if math.isfinite(value) and value >= 0:
                            self.values[alias, i] = (now, round(20 * math.log10(value), 1) if value else '−∞')
                    rta = osc('/lm15', ',b') + struct.pack('>I', 204) + struct.pack('<I', 50)
                    rta_hit = packet.startswith(rta) and len(packet) == len(rta)+200
                    if rta_hit:
                        bins = struct.unpack_from('<100h', packet, len(rta))
                        if max(bins) <= 0:
                            self.rta = now, [v/256 for v in bins]
                    source = osc('/-stat/rtasource', ',i')
                    src_hit = packet.startswith(source) and len(packet)==len(source)+4
                    if src_hit:
                        self.rta_source = now, struct.unpack_from('>i',packet,len(source))[0]
                    prefix = osc('node', ',s')
                    node_hit = packet.startswith(prefix) and packet.endswith(b'\0')
                    if node_hit:
                        with suppress(UnicodeError):
                            path, _, content = packet[len(prefix):].rstrip(b'\0').decode().strip().partition(' ')
                            path = path.lstrip('/')
                            if path in allowed and content:
                                self.nodes[path] = now, content
                                if not last_pair and path.startswith(('bus/', 'outputs/main/')):
                                    nodes = {p: v for p, (t, v) in self.nodes.items() if now - t < 3}
                                    pair = routing.broadcast(nodes)
                                    if pair:
                                        last_pair = pair
                                        extra = [p for p in pair_nodes(pair) if p not in self.nodes or now - self.nodes[p][0] >= 3]
                                        base_allowed.update(pair_nodes(pair))
                                        allowed.update(pair_nodes(pair))
                                        enqueue(sorted(extra, reverse=True), urgent=True)
                    elif self.monitor and not values and not rta_hit and not src_hit and b'\0' in packet:
                        with suppress(UnicodeError):
                            addr = packet.split(b'\0', 1)[0].decode().lstrip('/')
                            target = addr if addr in allowed else addr.rsplit('/', 1)[0] if '/' in addr and addr.rsplit('/', 1)[0] in allowed else None
                            if target:
                                enqueue([target], urgent=True)
        except OSError:
            self.status = '응답 없음'
        finally:
            self.ready.set()
            self.close()

    def stream(self, send, stopped):
        self.ready.wait(3.2)
        if self.status != '연결됨':
            send('응답 없음')
            return
        send('연결됨')
        last = monotonic()
        while not stopped.wait(.1):
            now = monotonic()
            with self.lock:
                entries = [self.values.get(('/lm1', i), (-math.inf, None)) for i in range(32)]
            stamp = max(t for t, _ in entries)
            if stamp > last:
                last = stamp
                send([value if now-t < 3 else None for t,value in entries])
            elif now-last >= 3 or self.sock.fileno() < 0:
                return

    def snapshot(self, number, usb):
        now = monotonic()
        def level(alias, i):
            stamp, value = self.values.get((alias, i), (-math.inf, None))
            return value if now - stamp < 3 else None
        with self.lock:
            base = f'ch/{number:02}/' if number else 'main/st/'
            nodes = {p: v for p, (t, v) in self.nodes.items() if now - t < 3}
            channels = [level('/lm1', i) for i in range(32)]
            levels = [level('/lm2', i) for i in range(49)]
            gr = [level('/lm1', number-1+i) for i in (32,64)] if number else [levels[47]]
        pair = routing.broadcast(nodes)
        inputs = (usb['left'],usb['right'])
        valid = all(type(n) is int and 1 <= n <= 32 for n in inputs)
        matched = valid and routing.matches(nodes, pair, inputs)
        detail = {p[len(base):]:v for p,v in nodes.items() if p.startswith(base)}
        source = routing.source(detail.get('config',''))
        isolated = None
        if source:
            physical = routing.card({'config/routing/CARD': nodes.get('config/routing/IN','')},source)
            if physical.startswith('AN') and 1 <= int(physical[2:]) <= 32:
                headamp = f'headamp/{int(physical[2:])-1:03}'
                if headamp in nodes:
                    detail['headamp'] = nodes[headamp]
            candidates = [i for i in range(1,33) if i not in inputs and physical and
                          physical.startswith('AN') and routing.card(nodes,i) == physical]
            if len(candidates)==1 and valid:
                isolated = candidates[0]
        sends = []
        if number:
            for group in routing.groups(nodes):
                sends.append(' / '.join(f"Bus {n} "+('LR'[i]+' ' if len(group)>1 else '')+
                             detail.get(f'mix/{n:02}', '확인 불가') for i,n in enumerate(group)))
        buses = []
        for n in pair:
            prefix = f'bus/{n:02}/'
            buses.append(dict(number=n, level=levels[n-1], gr=[levels[n+24]],
                              detail={p[len(prefix):]:v for p,v in nodes.items() if p.startswith(prefix)}))
        status = self.status
        if status == '연결됨' and now-self.started>=3 and not any(v is not None for v in channels+levels):
            status = '미터 응답 없음'
        t, src = self.rta_source
        label = '출처 미확인'
        if now-t<3 and src is not None:
            n = src-98 if src>=98 else src
            if 0 <= n <= 72:
                label = f'Bus {n-47}' if 48<=n<=63 else f'소스 {src}'
                if pair and n-47 not in pair:
                    label += ' · 방송 버스와 불일치'
        return dict(status=status, rta=self.rta[1] if now-self.rta[0]<3 else [],
                    rtaSource=label, channels=channels, main=levels[22:24], gr=gr, detail=detail,
                    names=[routing.name(nodes.get(f'ch/{i:02}/config','')) for i in range(1,33)],
                    routing=routing.summary(nodes,pair,levels), sends=sends, buses=buses,
                    matched=matched, isolated=isolated)

    def close(self):
        self.sock.close()
