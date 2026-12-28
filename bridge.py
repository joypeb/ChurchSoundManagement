import calibration
import live
import ipaddress
import json
import math
import os
import re
import secrets
import socket
import ssl
import struct
import subprocess
import sys
import threading
import webbrowser
import http.server
from contextlib import ExitStack, suppress
from http.cookies import SimpleCookie, CookieError
from http.server import BaseHTTPRequestHandler
from launcher import proof, publish, SECRET
from network import adapters
from pathlib import Path
from time import monotonic

PORT = 10023
STORE_PATH = Path(__file__).parent / 'data' / 'store.json'
STORE_LOCK = threading.Lock()
ID_RE = re.compile(r'^[A-Za-z0-9-]+$')
FIXED_TYPES = {'main': (0.9, 1.0), 'monitor': (1.0, 0.75), 'sub': (1.2, 1.0), 'mic': (0.8, 0.8)}
ALL_TYPES = {'stage', 'seats', *FIXED_TYPES}
ROLES = {
    '미할당', '리드 보컬', '서브 보컬', '어쿠스틱 기타', '일렉 기타',
    '베이스', '피아노', '세컨 피아노', '드럼', '기타 입력',
}
SOUND_AXES = {
    'tone': ('따뜻하게', '균형', '선명하게'),
    'space': ('깔끔·건조', '자연스럽게', '넓고 풍성하게'),
    'balance': ('보컬 중심', '보컬·악기 조화', '밴드 에너지'),
    'dynamics': ('일정·안정적', '자연스럽게', '강약 살리기'),
}
SOUND_STYLES = {
    '예배 균형형': {'tone': '균형', 'space': '자연스럽게', 'balance': '보컬 중심', 'dynamics': '자연스럽게'},
    '따뜻하고 부드러운 소리': {'tone': '따뜻하게', 'space': '자연스럽게', 'balance': '보컬 중심', 'dynamics': '일정·안정적'},
    '선명하고 또렷한 소리': {'tone': '선명하게', 'space': '깔끔·건조', 'balance': '보컬 중심', 'dynamics': '일정·안정적'},
    '음원·라이브 워십형': {'tone': '균형', 'space': '넓고 풍성하게', 'balance': '보컬·악기 조화', 'dynamics': '일정·안정적'},
    '어쿠스틱·잔잔한 예배형': {'tone': '따뜻하게', 'space': '자연스럽게', 'balance': '보컬·악기 조화', 'dynamics': '강약 살리기'},
}
CUSTOM_SOUND_STYLE = '직접 설정'
SOUND_SYMPTOMS = (
    '큰 소리에서 무전기처럼 들림',
    '소리가 먹먹하고 답답함',
    '울림이 과해 가사가 뭉개짐',
    '소리가 건조하고 뻣뻣함',
    '고음이 날카롭고 귀가 피곤함',
    '보컬이 악기에 묻힘',
    '음량 편차가 커서 듣기 불편함',
)
SOUND_SYMPTOM_INDEX = {s: i for i, s in enumerate(SOUND_SYMPTOMS)}
STATIC_FILES = {
    '/': ('index.html', 'text/html; charset=utf-8'),
    '/index.html': ('index.html', 'text/html; charset=utf-8'),
    '/inputs.html': ('index.html', 'text/html; charset=utf-8'),
    '/app.css': ('app.css', 'text/css; charset=utf-8'),
    '/dist/qr.js': ('dist/qr.js', 'text/javascript; charset=utf-8'),
    '/dist/monitor.js': ('dist/monitor.js', 'text/javascript; charset=utf-8'),
    '/dist/app.js': ('dist/app.js', 'text/javascript; charset=utf-8'),
    '/dist/editor.js': ('dist/editor.js', 'text/javascript; charset=utf-8'),
    '/dist/inputs.js': ('dist/inputs.js', 'text/javascript; charset=utf-8'),
    '/dist/model.js': ('dist/model.js', 'text/javascript; charset=utf-8'),
    '/dist/sound.js': ('dist/sound.js', 'text/javascript; charset=utf-8'),
    '/dist/store.js': ('dist/store.js', 'text/javascript; charset=utf-8'),
}
EPS = 1e-10


class StoreCorruptError(Exception):
    pass


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _in_range(v, lo, hi):
    return _num(v) and lo <= v <= hi


def _edges(v):
    return [(v[i], v[(i + 1) % len(v)]) for i in range(len(v))]


def _cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _on_line(a, b, p):
    return (
        abs(_cross(a, b, p)) < EPS
        and (p[0] - a[0]) * (p[0] - b[0]) <= EPS
        and (p[1] - a[1]) * (p[1] - b[1]) <= EPS
    )


def _crosses(a, b, c, d):
    return _cross(a, b, c) * _cross(a, b, d) < 0 and _cross(c, d, a) * _cross(c, d, b) < 0


def _inside(v, p):
    hit = False
    for a, b in _edges(v):
        if _on_line(a, b, p):
            return True
        if (a[1] > p[1]) != (b[1] > p[1]) and _cross(a, b, p) * (b[1] - a[1]) > 0:
            hit = not hit
    return hit


def _corners(item):
    rad = math.radians(item['angle'])
    c, s = math.cos(rad), math.sin(rad)
    w, h, x, y = item['w'] / 2, item['h'] / 2, item['x'], item['y']
    return [
        [x + (i * w) * c - (j * h) * s, y + (i * w) * s + (j * h) * c]
        for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]


def _fits(v, item):
    box = _corners(item)
    if not _inside(v, [item['x'], item['y']]) or not all(_inside(v, pt) for pt in box):
        return False
    sides = _edges(box)
    for a, b in _edges(v):
        lo, hi = 0.0, 1.0
        cut = True
        for c, d in sides:
            start = _cross(c, d, a) - EPS
            end = _cross(c, d, b) - EPS
            if start <= 0 and end <= 0:
                cut = False
                break
            if start <= 0:
                lo = max(lo, start / (start - end))
            if end <= 0:
                hi = min(hi, start / (start - end))
        if cut and lo < hi:
            return False
    return True


def validate_room(r):
    if not isinstance(r, dict):
        raise ValueError('배치 형식이 올바르지 않습니다.')
    name = r.get('name')
    if not isinstance(name, str) or not name.strip() or len(name) > 60:
        raise ValueError('공간 이름은 1~60자로 입력하세요. 공백만 입력할 수 없습니다.')
    width, depth = r.get('width'), r.get('depth')
    if not (_in_range(width, 3, 100) and _in_range(depth, 3, 100)):
        raise ValueError('폭과 깊이는 3~100 m로 입력하세요.')
    points = r.get('points')
    if points is not None:
        if not isinstance(points, list):
            raise ValueError('공간 외곽 형식이 올바르지 않습니다.')
        v = points
    else:
        v = [[0, 0], [width, 0], [width, depth], [0, depth]]
    if len(v) < 3 or len(v) > 48 or not all(
        isinstance(p, list) and len(p) == 2 and _num(p[0]) and _num(p[1]) for p in v
    ):
        raise ValueError('공간 외곽은 3~48개의 유한한 꼭짓점으로 구성해야 합니다.')
    area_val = abs(sum(_cross([0, 0], a, b) for a, b in _edges(v)) / 2)
    wall_edges = _edges(v)
    if area_val <= 1:
        raise ValueError('공간 면적은 1 m²를 초과해야 합니다.')
    for i, (a, b) in enumerate(wall_edges):
        if math.hypot(a[0] - b[0], a[1] - b[1]) <= 0.15 + 1e-13:
            raise ValueError('각 벽 길이는 0.15 m를 초과해야 합니다.')
        for j, (c, d) in enumerate(wall_edges):
            if i != j and (_crosses(a, b, c, d) or (c is not a and c is not b and _on_line(a, b, c))):
                raise ValueError('공간 외곽에 교차나 중첩이 있습니다.')
    xs, ys = [p[0] for p in v], [p[1] for p in v]
    left, top = min(xs), min(ys)
    tol = 1e-7 + 1e-13
    if any(abs(val) > tol for val in (left, top, max(xs) - left - width, max(ys) - top - depth)):
        raise ValueError('공간 외곽의 원점 또는 치수가 일치하지 않습니다.')
    items = r.get('items')
    if not isinstance(items, list) or len(items) > 300:
        raise ValueError('항목 목록은 최대 300개입니다.')
    clean_items = []
    for p in items:
        if not isinstance(p, dict) or p.get('type') not in ALL_TYPES:
            raise ValueError('등록되지 않은 항목 종류입니다.')
        vals = [p.get(k) for k in ('x', 'y', 'w', 'h', 'angle')]
        if not all(_num(x) for x in vals) or not _in_range(vals[4], 0, 360) or vals[4] == 360:
            raise ValueError('항목 좌표, 크기와 각도를 확인하세요.')
        item = {'type': p['type'], 'x': vals[0], 'y': vals[1], 'w': vals[2], 'h': vals[3], 'angle': vals[4]}
        if not (_in_range(item['w'], 0.5, 100) and _in_range(item['h'], 0.5, 100)):
            raise ValueError('항목 크기가 허용 범위를 벗어났습니다.')
        if item['type'] in FIXED_TYPES and (item['w'], item['h']) != FIXED_TYPES[item['type']]:
            raise ValueError('고정 크기 항목의 크기가 일치하지 않습니다.')
        if not _fits(v, item):
            raise ValueError('항목 본체가 공간 외곽을 벗어났습니다.')
        clean_items.append(item)
    clean = {'name': name, 'width': width, 'depth': depth, 'items': clean_items}
    if points is not None:
        clean['points'] = [[p[0], p[1]] for p in points]
    return clean


def _valid_ip(ip):
    if not isinstance(ip, str):
        return False
    try:
        return str(ipaddress.IPv4Address(ip)) == ip
    except ValueError:
        return False


def validate_settings(s):
    if not isinstance(s, dict):
        raise ValueError('입력 설정 형식이 올바르지 않습니다.')
    x32, usb, mic, channels = s.get('x32'), s.get('usb'), s.get('mic'), s.get('channels')
    if not isinstance(x32, dict) or not _valid_ip(x32.get('ip')):
        raise ValueError('X32 IPv4 주소를 확인하세요.')
    if not isinstance(usb, dict):
        raise ValueError('USB 방송 입력을 확인하세요.')
    usb_dev, left, right = usb.get('device'), usb.get('left'), usb.get('right')
    if (
        not isinstance(usb_dev, str) or not usb_dev.strip()
        or not isinstance(left, int) or isinstance(left, bool) or left < 1
        or not isinstance(right, int) or isinstance(right, bool) or right < 1
        or left == right
    ):
        raise ValueError('USB 방송 입력과 좌우 입력 번호를 확인하세요.')
    if not isinstance(mic, dict) or not isinstance(mic.get('device'), str) or not mic['device'].strip():
        raise ValueError('UMIK-1 장치를 확인하세요.')
    if not isinstance(channels, list) or len(channels) != 32:
        raise ValueError('입력 채널 32개가 필요합니다.')
    clean_channels = []
    for i, ch in enumerate(channels):
        if not isinstance(ch, dict):
            raise ValueError(f'CH {i + 1} 형식이 올바르지 않습니다.')
        cname, role, custom = ch.get('name'), ch.get('role'), ch.get('custom')
        if not isinstance(cname, str) or len(cname) > 40 or role not in ROLES or not isinstance(custom, str):
            raise ValueError(f'CH {i + 1} 입력 이름 또는 역할을 확인하세요.')
        trimmed = custom.strip()
        if role == '기타 입력':
            if not trimmed or len(trimmed) > 40:
                raise ValueError(f'CH {i + 1} 직접 입력 역할명은 1~40자입니다.')
        elif custom != '':
            raise ValueError(f'CH {i + 1} 직접 입력 역할명을 비워야 합니다.')
        clean_channels.append({'name': cname, 'role': role, 'custom': trimmed if role == '기타 입력' else ''})
    # 연결 상태·확인 시각·미터 값은 영속 저장 내용에서 제외한다.
    return {
        'x32': {'ip': x32['ip']},
        'usb': {'device': usb_dev, 'left': left, 'right': right},
        'mic': {'device': mic['device']},
        'channels': clean_channels,
    }


def default_path_sound_goal():
    return {
        'style': '예배 균형형',
        'axes': dict(SOUND_STYLES['예배 균형형']),
        'symptoms': [],
        'memo': '',
    }


def default_sound_goal():
    return {'hall': default_path_sound_goal(), 'online': default_path_sound_goal()}


def validate_path_sound_goal(path_label, goal):
    if not isinstance(goal, dict):
        raise ValueError(f'{path_label} 소리 목표 형식이 올바르지 않습니다.')
    for key in ('style', 'axes', 'symptoms', 'memo'):
        if key not in goal:
            raise ValueError(f'{path_label} 소리 목표에 필수 항목({key})이 누락되었습니다.')
    style = goal['style']
    if not isinstance(style, str) or (style not in SOUND_STYLES and style != CUSTOM_SOUND_STYLE):
        raise ValueError(f'{path_label} 대표 사운드 형식이 올바르지 않습니다.')
    raw_axes = goal['axes']
    if not isinstance(raw_axes, dict):
        raise ValueError(f'{path_label} 세부 조절 축 형식이 올바르지 않습니다.')
    clean_axes = {}
    for axis_key, allowed in SOUND_AXES.items():
        if axis_key not in raw_axes or not isinstance(raw_axes[axis_key], str) or raw_axes[axis_key] not in allowed:
            raise ValueError(f'{path_label} 세부 조절 축({axis_key}) 값이 올바르지 않습니다.')
        clean_axes[axis_key] = raw_axes[axis_key]
    matched_style = next((name for name, preset in SOUND_STYLES.items() if preset == clean_axes), None)
    if style == CUSTOM_SOUND_STYLE:
        if matched_style is not None:
            raise ValueError(f'{path_label} 세부 조절 축이 대표 사운드 형식({matched_style})과 일치합니다.')
    elif SOUND_STYLES[style] != clean_axes:
        raise ValueError(f'{path_label} 대표 사운드 형식과 세부 조절 축이 일치하지 않습니다.')
    raw_symptoms = goal['symptoms']
    if not isinstance(raw_symptoms, list):
        raise ValueError(f'{path_label} 피하고 싶은 증상 형식이 올바르지 않습니다.')
    seen = set()
    for item in raw_symptoms:
        if not isinstance(item, str) or item not in SOUND_SYMPTOM_INDEX:
            raise ValueError(f'{path_label} 피하고 싶은 증상 항목이 올바르지 않습니다.')
        if item in seen:
            raise ValueError(f'{path_label} 피하고 싶은 증상에 중복 항목이 있습니다.')
        seen.add(item)
    clean_symptoms = sorted(raw_symptoms, key=SOUND_SYMPTOM_INDEX.__getitem__)
    raw_memo = goal['memo']
    if not isinstance(raw_memo, str):
        raise ValueError(f'{path_label} 자유 메모 형식이 올바르지 않습니다.')
    clean_memo = raw_memo.replace('\r\n', '\n').replace('\r', '\n').strip()
    if len(clean_memo) > 200:
        raise ValueError(f'{path_label} 자유 메모는 200자 이하로 입력하세요.')
    return {'style': style, 'axes': clean_axes, 'symptoms': clean_symptoms, 'memo': clean_memo}


def validate_sound_goal(sg):
    if not isinstance(sg, dict) or 'hall' not in sg or 'online' not in sg:
        raise ValueError('소리 목표에 현장과 온라인 설정이 모두 필요합니다.')
    return {
        'hall': validate_path_sound_goal('현장', sg['hall']),
        'online': validate_path_sound_goal('온라인', sg['online']),
    }


def validate_profile(entry_id, data, allow_missing_sound_goal=False):
    if not isinstance(data, dict):
        raise ValueError('예배 프로필 형식이 올바르지 않습니다.')
    raw_name = data.get('name')
    if not isinstance(raw_name, str):
        raise ValueError('예배 프로필 이름을 입력하세요.')
    name = raw_name.strip()
    if not name or len(name) > 60:
        raise ValueError('예배 프로필 이름은 1~60자입니다.')
    room_id = data.get('roomId')
    if room_id is not None:
        if not isinstance(room_id, str) or not ID_RE.fullmatch(room_id):
            raise ValueError('연결 공간 식별자가 올바르지 않습니다.')
    settings = validate_settings(data.get('settings'))
    if 'soundGoal' not in data:
        if allow_missing_sound_goal:
            sound_goal = default_sound_goal()
        else:
            raise ValueError('소리 목표를 입력하세요.')
    else:
        sound_goal = validate_sound_goal(data['soundGoal'])
    return {
        'id': entry_id,
        'name': name,
        'roomId': room_id,
        'settings': settings,
        'soundGoal': sound_goal,
    }


def _empty_store():
    return {'rooms': {}, 'profiles': {}, 'state': {'lastRoomId': None, 'lastProfileId': None}}


def load_store():
    try:
        if not STORE_PATH.exists():
            return _empty_store()
        raw = json.loads(STORE_PATH.read_text(encoding='utf-8'))
        if not isinstance(raw, dict):
            raise ValueError('최상위 객체가 아닙니다.')
        raw_rooms, raw_profiles, raw_state = raw.get('rooms'), raw.get('profiles'), raw.get('state')
        if not isinstance(raw_rooms, dict) or not isinstance(raw_profiles, dict) or not isinstance(raw_state, dict):
            raise ValueError('필수 항목이 누락되었습니다.')
        rooms = {}
        for rid in sorted(raw_rooms):
            if not isinstance(rid, str) or not ID_RE.fullmatch(rid):
                raise ValueError('잘못된 공간 식별자입니다.')
            entry = raw_rooms[rid]
            if not isinstance(entry, dict) or entry.get('id') != rid:
                raise ValueError('공간 항목 형식이 올바르지 않습니다.')
            rooms[rid] = {'id': rid, 'room': validate_room(entry.get('room'))}
        profiles = {}
        for pid in sorted(raw_profiles):
            if not isinstance(pid, str) or not ID_RE.fullmatch(pid):
                raise ValueError('잘못된 예배 프로필 식별자입니다.')
            entry = raw_profiles[pid]
            if not isinstance(entry, dict) or entry.get('id') != pid:
                raise ValueError('예배 프로필 항목 형식이 올바르지 않습니다.')
            profiles[pid] = validate_profile(pid, entry, allow_missing_sound_goal=True)
        last_room = raw_state.get('lastRoomId')
        last_profile = raw_state.get('lastProfileId')
        for val in (last_room, last_profile):
            if val is not None and (not isinstance(val, str) or not ID_RE.fullmatch(val)):
                raise ValueError('마지막 선택 기록이 올바르지 않습니다.')
        return {
            'rooms': rooms,
            'profiles': profiles,
            'state': {'lastRoomId': last_room, 'lastProfileId': last_profile},
        }
    except (OSError, ValueError, TypeError) as err:
        raise StoreCorruptError(f'내부 저장소를 읽을 수 없습니다: {err}') from err


def save_store(data):
    ordered = {
        'rooms': {k: data['rooms'][k] for k in sorted(data['rooms'])},
        'profiles': {k: data['profiles'][k] for k in sorted(data['profiles'])},
        'state': {
            'lastRoomId': data['state'].get('lastRoomId'),
            'lastProfileId': data['state'].get('lastProfileId'),
        },
    }
    STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = STORE_PATH.with_name(f'{STORE_PATH.name}.{secrets.token_hex(6)}.tmp')
    try:
        payload = json.dumps(ordered, ensure_ascii=False, indent=2).encode('utf-8')
        with open(tmp, 'wb') as f:
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, STORE_PATH)
    except OSError:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    return ordered


def osc(*fields):
    return b''.join(s.encode() + bytes(4 - len(s.encode()) % 4) for s in fields)


def identify(sock, ip, timeout=3):
    end = monotonic() + timeout
    sock.connect((ip, PORT))
    sock.send(osc('/xinfo'))
    prefix = osc('/xinfo', ',ssss')
    while monotonic() < end:
        sock.settimeout(min(.25, max(.001, end - monotonic())))
        try:
            packet = sock.recv(1024)
        except socket.timeout:
            continue
        except (TimeoutError, ConnectionRefusedError, ConnectionResetError):
            break
        if not packet.startswith(prefix):
            continue
        data = packet[len(prefix):]
        fields = []
        for _ in range(4):
            value, sep, rest = data.partition(b'\0')
            if not sep:
                break
            fields.append(value)
            data = rest[3 - len(value) % 4:]
        if len(fields) == 4 and fields[0] == ip.encode() and fields[2] in (b'X32', b'X32C', b'X32P', b'X32RACK', b'X32CORE'):
            return '연결됨'
    return '응답 없음'


def audio(kind, target):
    # 매번 새 프로세스에서 PortAudio 장치 목록을 갱신하고 열기 지연도 제한한다.
    try:
        result = subprocess.run([sys.executable, str(Path(__file__).with_name('audio_probe.py')), kind,
                                 str(monotonic() + 3)],
                                input=json.dumps(target).encode(), capture_output=True, timeout=3.5, check=True)
        return json.loads(result.stdout)
    except subprocess.TimeoutExpired:
        return '장치 조회 실패' if kind == 'devices' else '3초간 데이터 없음'
    except (subprocess.CalledProcessError, ValueError, OSError):
        return '장치 조회 실패' if kind == 'devices' else '장치 열기 실패'


class ThreadingHTTPServer(http.server.ThreadingHTTPServer):
    def __init__(self, *args):
        self.lock = threading.RLock()
        self.sessions = {}
        self.link = None
        self.pair = None
        self.last_pin = None
        self.streams = {}
        self.views = {}
        self.collectors = {}
        self.applied = {}
        self.calibration_names = None
        self.probing = set()
        self.stopping = False
        self.lock_peaks = []
        self.lock_oldest = None
        super().__init__(*args)

    def record_lock(self, wait_ms):
        now = monotonic()
        if self.lock_oldest is None:
            self.lock_oldest = now
        cutoff = now - 3600
        while self.lock_peaks and self.lock_peaks[0][0] < cutoff:
            self.lock_peaks.pop(0)
            self.lock_oldest = max(self.lock_oldest, cutoff)
        while self.lock_peaks and self.lock_peaks[-1][1] <= wait_ms:
            self.lock_peaks.pop()
        self.lock_peaks.append((now, wait_ms))
        if len(self.lock_peaks) > 7200:
            evicted = self.lock_peaks.pop(0)
            self.lock_oldest = max(self.lock_oldest, evicted[0])

    def issue_link(self):
        with self.lock:
            value = secrets.token_urlsafe(32)
            self.link = value, monotonic() + 120
            return value

    def role(self, sid):
        role, until = self.sessions.get(sid, (None, 0))
        return role if monotonic() < until else None

    def cleanup_views(self):
        now = monotonic()
        for key, (stamp, _, _) in list(self.views.items()):
            if self.stopping or now - stamp >= 2 or (key[0] and not self.role(key[0])):
                del self.views[key]
        for key, worker in list(self.collectors.items()):
            selections = {n for _, keys, n in self.views.values() if key in keys}
            if isinstance(worker, live.Desk):
                worker.monitor = bool(selections)
                worker.selected = selections
                if not self.stopping and any(w is worker for _,w,_ in self.streams.values()):
                    continue
            if not selections:
                worker.close()
                del self.collectors[key]
                self.applied.pop(key, None)
            elif isinstance(worker, live.Audio) and now - worker.last >= 3 and worker.process.poll() is None:
                worker.latest = {'status': '3초간 데이터 없음'}
                worker.close()
                self.applied.pop(key, None)

            if isinstance(worker, live.Audio):
                for view in list(worker.choices):
                    if view not in self.views or key not in self.views[view][1]:
                        worker.choose(view, None)

    def server_close(self):
        with self.lock:
            self.stopping = True
            self.cleanup_views()
        super().server_close()

    def service_actions(self):
        with self.lock:
            self.cleanup_views()
            for sid in list(self.sessions):
                if not self.role(sid):
                    del self.sessions[sid]
            for conn, (sid, _, stopped) in list(self.streams.items()):
                if self.stopping or (sid and not self.role(sid)):
                    with suppress(OSError):
                        conn.shutdown(socket.SHUT_RDWR)
                    stopped.set()
                    del self.streams[conn]

    def exchange(self, data, local):
        now = monotonic()
        if 'launch' in data:
            if not local or not self.link or now >= self.link[1] or data['launch'] != self.link[0]:
                return
            self.link = None
            role = 'local'
        else:
            if not self.pair or now >= self.until:
                return
            key = 'pin' if 'pin' in data else 'qr'
            value = data.get(key)
            if key == 'pin' and (not isinstance(value, str) or not re.fullmatch('[0-9]{6}', value)):
                return
            if value != self.pair[key]:
                self.failures += 1
                if self.failures >= 5:
                    self.pair = None
                return
            self.pair = None
            role = 'remote'
        sid = secrets.token_urlsafe(32)
        self.sessions[sid] = role, now + 43200
        return sid

    def pairing(self, renew, addresses):
        bound = self.server_address[0] if hasattr(self, 'https_host') else None
        if bound == '0.0.0.0':
            bound = None
        if not addresses or (bound and bound not in addresses):
            return dict(addresses=addresses, bound=bound)
        if renew or not self.pair or monotonic() >= self.until:
            pin = self.last_pin
            while pin == self.last_pin:
                pin = f'{secrets.randbelow(1000000):06}'
            self.last_pin = pin
            self.pair = dict(pin=pin, qr=secrets.token_urlsafe(24))
            self.until = monotonic() + 300
            self.failures = 0
        return dict(self.pair, addresses=addresses, bound=bound)


class Handler(BaseHTTPRequestHandler):
    timeout = 5
    protocol_version = 'HTTP/1.1'
    challenge = None

    def log_message(self, *args):
        pass

    @property
    def local(self):
        return self.client_address[0] in ('127.0.0.1', '::1', '::ffff:127.0.0.1') and self.dest == '127.0.0.1'

    def parse_request(self):
        if not super().parse_request():
            return False
        self.close_connection = self.command != 'PROVE'
        self.dest, port = self.connection.getsockname()[:2]
        self.secure = isinstance(self.connection, ssl.SSLSocket)
        hosts = [f'{self.dest}:{port}'] if self.dest == '127.0.0.1' or self.dest in adapters() else []
        if self.secure and hosts and self.dest == self.server.server_address[0] and hasattr(self.server, 'https_host'):
            hosts.append(f'{self.server.https_host}:{port}')
        host = self.headers.get('Host')
        origin = ('https://' if self.secure else 'http://') + str(host)
        origins = self.headers.get_all('Origin', [])
        required = self.command != 'GET' and ('Cookie' in self.headers or self.path == '/api/exchange')
        if (host not in hosts or self.headers.get_all('Host') != [host] or
                (origins != [origin] and (origins or required)) or
                'Transfer-Encoding' in self.headers or len(self.headers.get_all('Content-Length', [])) > 1):
            self.send_error(403)
            return False
        if self.server.stopping:
            self.send_error(503)
            return False
        cookie = SimpleCookie()
        with suppress(CookieError):
            cookie.load(self.headers.get('Cookie', ''))
        self.sid = cookie['sid'].value if 'sid' in cookie else ''
        wait_started = monotonic()
        with self.server.lock:
            self.server.record_lock((monotonic() - wait_started) * 1000)
            self.role = self.server.role(self.sid)
        if self.role == 'local' and not self.local:
            self.role = None
        return True

    def do_PROVE(self):
        if not self.local or self.path != '/' or self.headers.get('Content-Length') != '64':
            return self.send_error(403)
        value = self.rfile.read(64).decode('ascii', 'ignore')
        if not re.fullmatch('[0-9a-f]{64}', value):
            return self.send_error(400)
        s = self.server
        if not self.challenge:
            nonce = secrets.token_hex(32)
            self.challenge = proof(s.secret, 'launcher', value, nonce)
            return self._send_json(200, dict(nonce=nonce, proof=proof(s.secret, 'bridge', value, nonce)))
        expected, self.challenge = self.challenge, None
        if not secrets.compare_digest(expected, value):
            return self.send_error(403)
        self._send_json(200, dict(launch=s.issue_link()))

    def _session_request(self, kind):
        s = self.server
        if kind != 'exchange' and self.role != 'local':
            return self.send_error(403)
        try:
            data = self._read_json(4096)
        except ValueError:
            return self.send_error(400)
        addresses = adapters(names=True) if kind == 'pair' else None
        wait_started = monotonic()
        with s.lock:
            s.record_lock((monotonic() - wait_started) * 1000)
            if s.stopping:
                return self.send_error(503)
            if kind == 'exchange':
                sid = s.exchange(data, self.local)
                if not sid:
                    return self.send_error(401)
                return self._send_json(200, s.role(sid), sid)
            if s.role(self.sid) != 'local':
                return self.send_error(403)
            if kind == 'pair':
                return self._send_json(200, s.pairing(data.get('new'), addresses))
            if kind == 'revoke':
                s.sessions = {k:v for k,v in s.sessions.items() if v[0] == 'local'}
                s.service_actions()
                return self._send_json(200, {})
            s.stopping = True
            s.sessions.clear()
            s.link = s.pair = None
        with STORE_LOCK:
            try:
                self._send_json(200, {})
            finally:
                s.service_actions()
                threading.Thread(target=s.shutdown).start()

    def _authorized(self):
        if self.role:
            return True
        if 'Cookie' in self.headers:
            return False
        token = getattr(self.server, 'token', '')
        return bool(token) and secrets.compare_digest(
            self.headers.get('Authorization', '').encode(), b'Bearer ' + token.encode()
        )

    def _send_json(self, status, data, sid=None):
        payload = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        if sid:
            cookie = f'sid={sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200'
            self.send_header('Set-Cookie', cookie + ('; Secure' if self.secure else ''))
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _read_json(self, limit):
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if not 0 < n <= limit:
                raise ValueError('요청 본문 크기가 올바르지 않습니다.')
            data = json.loads(self.rfile.read(n))
            if not isinstance(data, dict):
                raise ValueError('요청 형식이 올바르지 않습니다.')
            return data
        except (ValueError, TypeError) as err:
            raise ValueError(str(err)) from err

    def do_GET(self):
        path, _, query = self.path.partition('?')
        if path == '/api/session':
            return self._send_json(200, self.role)
        if path.startswith('/api/'):
            if not self._authorized():
                return self.send_error(401)
            if path == '/api/calibration':
                if self.role != 'local':
                    return self.send_error(403)
                try:
                    with calibration.LOCK:
                        entries = calibration.load()
                    if query == 'detail=1':
                        return self._send_json(200, {k: {'name': v['name'], 'offset': v['offset']} for k, v in entries.items()})
                    return self._send_json(200, {k: v['name'] for k, v in entries.items()})
                except OSError:
                    return self._send_json(500, {'error': '보정 저장본을 읽을 수 없습니다.'})
            if path == '/api/metrics':
                if self.role != 'local':
                    return self.send_error(403)
                from urllib.parse import parse_qsl
                pairs = parse_qsl(query, keep_blank_values=True)
                params = {}
                allowed_keys = {'device', 'since', 'usbSeq', 'micSeq', 'sinceMonotonic'}
                for k, v in pairs:
                    if k not in allowed_keys or k in params:
                        return self._send_json(400, {'error': '입력 오류'})
                    params[k] = v
                try:
                    def parse_int(name):
                        if name not in params:
                            return 0
                        if not re.fullmatch(r'\d+', params[name]):
                            raise ValueError
                        return int(params[name])
                    if 'since' in params and 'device' not in params:
                        raise ValueError
                    if 'device' in params and (not params['device'].strip() or 'usbSeq' in params or 'micSeq' in params):
                        raise ValueError
                    since_map = {'usb': parse_int('usbSeq'), 'mic': parse_int('micSeq')}
                    device_filter = params.get('device')
                    device_since = parse_int('since') if 'since' in params else None
                    has_since_mono = 'sinceMonotonic' in params
                    since_mono = float(params['sinceMonotonic']) if has_since_mono else 0.0
                    if not math.isfinite(since_mono) or since_mono < 0:
                        raise ValueError
                except ValueError:
                    return self._send_json(400, {'error': '입력 오류'})
                wait_started = monotonic()
                with self.server.lock:
                    self.server.record_lock((monotonic() - wait_started) * 1000)
                    items = [(addr[1], worker) for addr, worker in self.server.collectors.items()
                             if isinstance(worker, live.Audio) and hasattr(worker, 'metrics')]
                    oldest = self.server.lock_oldest
                    lock_complete = not has_since_mono or oldest is None or since_mono >= oldest
                    max_wait = next((w for t, w in self.server.lock_peaks if t >= since_mono), 0.0) if lock_complete else None
                devices = {}
                by_kind = {}
                for device, worker in items:
                    if device_filter is not None and device != device_filter:
                        continue
                    since_val = device_since if device_filter is not None and device_since is not None else since_map.get(worker.kind, 0)
                    summary = worker.metrics(since_val)
                    summary['device'] = device
                    devices[device] = summary
                    by_kind.setdefault(worker.kind, []).append(summary)
                audio_metrics = {k: v[0] for k, v in by_kind.items() if len(v) == 1}
                return self._send_json(200, {
                    'serverMonotonic': monotonic(),
                    'audio': audio_metrics,
                    'devices': devices,
                    'lockWaitComplete': lock_complete,
                    'lockWaitMaxMs': round(max_wait, 2) if lock_complete else None,
                })
            if path == '/api/store':
                try:
                    with STORE_LOCK:
                        data = load_store()
                    return self._send_json(200, data)
                except StoreCorruptError as err:
                    return self._send_json(500, {'error': str(err)})
            return self.send_error(404)
        entry = STATIC_FILES.get(path)
        if not entry:
            return self.send_error(404)
        rel, mime = entry
        if not self.local and not self.role:
            if rel != 'index.html':
                return self.send_error(403)
            rel = 'pair.html'
        try:
            content = Path(__file__).parent.joinpath(rel).read_bytes()
        except FileNotFoundError:
            return self.send_error(404)
        except OSError:
            return self.send_error(500)
        self.send_response(200)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(content)))
        self.send_header('Content-Type', mime)
        self.end_headers()
        self.wfile.write(content)

    def do_PUT(self):
        if not self._authorized():
            return self.send_error(401)
        path = self.path.split('?', 1)[0]
        try:
            rename = re.fullmatch(r'/api/store/(rooms|profiles)/([^/]+)/name', path)
            if rename:
                collection, entry_id = rename.groups()
                if not ID_RE.fullmatch(entry_id):
                    raise ValueError('식별자가 올바르지 않습니다.')
                name = self._read_json(4096).get('name')
                if not isinstance(name, str) or not 1 <= len(name.strip()) <= 60:
                    raise ValueError('이름은 1~60자로 입력하세요.')
                with STORE_LOCK:
                    if self.server.stopping:
                        return self.send_error(503)
                    store = load_store()
                    entry = store[collection].get(entry_id)
                    if entry is None:
                        return self._send_json(404, {'error': '저장본을 찾을 수 없습니다.'})
                    target = entry['room'] if collection == 'rooms' else entry
                    target['name'] = name.strip()
                    return self._send_json(200, save_store(store))
            if path == '/api/store/state':
                body = self._read_json(4096)
                with STORE_LOCK:
                    if self.server.stopping:
                        return self.send_error(503)
                    store = load_store()
                    for key in ('lastRoomId', 'lastProfileId'):
                        if key in body:
                            val = body[key]
                            if val is not None and (not isinstance(val, str) or not ID_RE.fullmatch(val)):
                                raise ValueError('선택 식별자가 올바르지 않습니다.')
                            store['state'][key] = val
                    return self._send_json(200, save_store(store))
            if path.startswith('/api/store/rooms/'):
                rid = path.removeprefix('/api/store/rooms/')
                if not ID_RE.fullmatch(rid):
                    raise ValueError('공간 식별자가 올바르지 않습니다.')
                body = self._read_json(262144)
                clean_room = validate_room(body.get('room'))
                select = body.get('select', True)
                if not isinstance(select, bool):
                    raise ValueError('select 값이 올바르지 않습니다.')
                with STORE_LOCK:
                    if self.server.stopping:
                        return self.send_error(503)
                    store = load_store()
                    store['rooms'][rid] = {'id': rid, 'room': clean_room}
                    if select:
                        store['state']['lastRoomId'] = rid
                    return self._send_json(200, save_store(store))
            if path.startswith('/api/store/profiles/'):
                pid = path.removeprefix('/api/store/profiles/')
                if not ID_RE.fullmatch(pid):
                    raise ValueError('예배 프로필 식별자가 올바르지 않습니다.')
                body = self._read_json(65536)
                clean_profile = validate_profile(pid, body)
                select = body.get('select', True)
                if not isinstance(select, bool):
                    raise ValueError('select 값이 올바르지 않습니다.')
                with STORE_LOCK:
                    if self.server.stopping:
                        return self.send_error(503)
                    store = load_store()
                    store['profiles'][pid] = clean_profile
                    if select:
                        store['state']['lastProfileId'] = pid
                    return self._send_json(200, save_store(store))
            return self.send_error(404)
        except ValueError as err:
            return self._send_json(400, {'error': str(err)})
        except (StoreCorruptError, OSError) as err:
            return self._send_json(500, {'error': str(err)})

    def do_DELETE(self):
        if not self._authorized():
            return self.send_error(401)
        path = self.path.split('?', 1)[0]
        try:
            if path.startswith('/api/store/rooms/'):
                rid = path.removeprefix('/api/store/rooms/')
                if not ID_RE.fullmatch(rid):
                    raise ValueError('공간 식별자가 올바르지 않습니다.')
                with STORE_LOCK:
                    if self.server.stopping:
                        return self.send_error(503)
                    store = load_store()
                    if rid not in store['rooms']:
                        return self._send_json(404, {'error': '저장된 배치를 찾을 수 없습니다.'})
                    del store['rooms'][rid]
                    for profile in store['profiles'].values():
                        if profile.get('roomId') == rid:
                            profile['roomId'] = None
                    if store['state'].get('lastRoomId') == rid:
                        store['state']['lastRoomId'] = sorted(store['rooms'])[0] if store['rooms'] else None
                    return self._send_json(200, save_store(store))
            if path.startswith('/api/store/profiles/'):
                pid = path.removeprefix('/api/store/profiles/')
                if not ID_RE.fullmatch(pid):
                    raise ValueError('예배 프로필 식별자가 올바르지 않습니다.')
                with STORE_LOCK:
                    if self.server.stopping:
                        return self.send_error(503)
                    store = load_store()
                    if pid not in store['profiles']:
                        return self._send_json(404, {'error': '저장된 예배 프로필을 찾을 수 없습니다.'})
                    del store['profiles'][pid]
                    if store['state'].get('lastProfileId') == pid:
                        store['state']['lastProfileId'] = None
                    return self._send_json(200, save_store(store))
            return self.send_error(404)
        except ValueError as err:
            return self._send_json(400, {'error': str(err)})
        except (StoreCorruptError, OSError) as err:
            return self._send_json(500, {'error': str(err)})

    def monitor(self, data):
        view = data.get('view')
        if not isinstance(view, str) or not re.fullmatch('[a-zA-Z0-9-]{1,64}', view):
            raise ValueError
        key = (self.sid if self.role else None, view)
        server = self.server
        if set(data) == {'view', 'stop'} and data['stop'] is True:
            server.views.pop(key, None)
            server.cleanup_views()
            return {}
        if set(data) != {'view', 'ip', 'usb', 'mic', 'channel', 'retry'}:
            raise ValueError
        ip, number, retry = data['ip'], data['channel'], data['retry']
        if type(number) is not int or not 0 <= number <= 32 or type(retry) is not bool:
            raise ValueError
        if not isinstance(ip, str):
            raise ValueError
        targets = {}
        if _valid_ip(ip):
            targets['x32'] = ('x32', ip)
        for kind in ('usb', 'mic'):
            target = data[kind]
            if not isinstance(target, dict) or set(target) != ({'device', 'left', 'right'} if kind == 'usb' else {'device'}):
                raise ValueError
            device = target['device']
            if not isinstance(device, str) or len(device) > 512:
                raise ValueError
            if device.strip():
                targets[kind] = ('audio', device)
        result = {kind: {'status': '미설정'} for kind in ('x32', 'usb', 'mic')}
        if ip and 'x32' not in targets:
            result['x32'] = {'status': '입력 오류'}
        if key not in server.views and len(server.views) >= 32:
            raise ValueError
        server.views[key] = monotonic(), set(targets.values()), number
        server.cleanup_views()
        for kind, address in targets.items():
            worker = server.collectors.get(address)
            if kind == 'x32':
                if not worker or retry and worker.snapshot(number, data['usb'])['status'] in ('응답 없음','미터 응답 없음'):
                    if worker:
                        worker.close()
                    worker = server.collectors[address] = live.Desk(ip, osc, identify)
                    worker.selected = {number}
                result[kind] = worker.snapshot(number, data["usb"])
                continue
            target = data[kind]
            if kind == 'usb' and (any(type(target[k]) is not int or target[k] < 1 for k in ('left', 'right'))
                                  or target['left'] == target['right']):
                result[kind] = {'status': '입력 오류'}
                continue
            if address in server.probing:
                result[kind] = {'status': '연결 확인 중'}
                continue
            if worker and (worker.kind != kind or worker.target != target):
                result[kind] = {'status': '장치 점유'}
                continue
            if not worker or retry and worker.process.poll() is not None:
                server.applied.pop(address, None)
                try:
                    worker = server.collectors[address] = live.Audio(kind, target)
                except OSError:
                    result[kind] = {'status': '장치 열기 실패'}
                    continue
            if hasattr(worker, 'snapshot') and hasattr(worker, 'changed'):
                latest, seq, drops, last_stamp, worker_id = worker.snapshot()
            else:
                latest = dict(worker.latest)
                seq = getattr(worker, 'seq', 0)
                drops = getattr(worker, 'drops', 0)
                last_stamp = worker.last
                worker_id = getattr(worker, 'id', 0)
            result[kind] = dict(latest)
            result[kind]['seq'] = seq
            result[kind]['drops'] = drops
            if worker_id:
                result[kind]['workerId'] = worker_id
            if kind == 'usb':
                result[kind].pop('isolated', None)
                isolated = result['x32'].get('isolated') if 'X-USB' in target['device'].upper() else None
                item = worker.choose(key, isolated, snapshot=(latest, seq))
                if item:
                    result[kind]['input'] = item
            if monotonic() - last_stamp > 2 and result[kind]['status'] == '수신 중':
                result[kind] = {'status': '분석 지연', 'seq': seq, 'drops': drops, **({'workerId': worker_id} if worker_id else {})}
            if kind == 'mic':
                if server.calibration_names is None:
                    try:
                        with calibration.LOCK:
                            server.calibration_names = set(calibration.load())
                    except OSError:
                        result[kind]['calibration'] = '저장 오류'
                if address in server.applied and 'bands' in result[kind]:
                    calibration.correct(result[kind], server.applied[address])
                if server.calibration_names is not None:
                    result[kind].setdefault('calibration', '확인 필요' if address[1] in server.calibration_names else '미등록')
        return result

    def do_POST(self):
        if self.path in ('/api/exchange','/api/pair','/api/revoke','/api/shutdown'):
            return self._session_request(self.path[5:])
        if not self._authorized():
            return self.send_error(401)
        kind = self.path.removeprefix('/api/')
        if kind == 'calibration' and self.role != 'local':
            return self.send_error(403)
        if kind not in ('devices', 'usb', 'mic', 'x32', 'monitor', 'calibration'):
            return self.send_error(403)
        try:
            target = self._read_json(524288 if kind == 'calibration' else 4096)
            wait_started = monotonic()
            with self.server.lock:
                self.server.record_lock((monotonic() - wait_started) * 1000)
                expired = self.role and not self.server.role(self.sid)
                stopping = self.server.stopping
            if expired or stopping:
                return self.send_error(401 if expired else 503)
            if kind in ('monitor', 'calibration'):
                self.connection.settimeout(.2)
                wait_started = monotonic()
                with self.server.lock:
                    self.server.record_lock((monotonic() - wait_started) * 1000)
                    if self.server.stopping:
                        return self.send_error(503)
                    if self.role and not self.server.role(self.sid):
                        return self.send_error(401)
                    if kind == 'monitor':
                        result = self.monitor(target)
                    else:
                        address = ('audio', target.get('device'))
                        worker = self.server.collectors.get(address)
                        apply = target.get('action') == 'apply'
                        if apply and (not worker or worker.kind != 'mic' or worker.latest['status'] != '수신 중'):
                            raise ValueError('UMIK-1 수신을 먼저 확인하세요.')
                        try:
                            entry = calibration.update(target)
                            self.server.calibration_names = None
                        except OSError:
                            return self._send_json(500, {'error': '보정 저장본 손상 또는 쓰기 실패'})
                        if apply:
                            self.server.applied[address] = entry
                        else:
                            self.server.applied.pop(address, None)
                        result = {'name': entry and entry['name'], 'offset': entry and entry['offset']}
                    expired = self.role and not self.server.role(self.sid)
                if expired:
                    return self.send_error(401)
                return self._send_json(200, result)
            if kind == 'x32':
                ip = str(ipaddress.IPv4Address(target['ip']))
                if ip != target['ip'] or len(target) != 1:
                    raise ValueError
        except (ValueError, KeyError, TypeError, RecursionError) as exc:
            return self._send_json(400, {'error': str(exc) if kind == 'calibration' and isinstance(exc, ValueError) else '입력 오류'})
        self.connection.settimeout(.2)
        self.send_response(200)
        self.send_header('Connection', 'close')
        self.send_header('Content-Type', 'application/x-ndjson')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()

        def send(value):
            with self.server.lock:
                if self.server.stopping or (self.role and not self.server.role(self.sid)):
                    raise ConnectionAbortedError
            self.wfile.write(json.dumps(value).encode() + b'\n')

        try:
            if kind != 'x32':
                with self.server.lock:
                    device = target.get('device')
                    address = ('audio', device) if isinstance(device, str) and kind != 'devices' else None
                    worker = self.server.collectors.get(address)
                    if worker and worker.process.poll() is not None:
                        worker = None
                    busy = address in self.server.probing
                    if address and not worker and not busy:
                        self.server.probing.add(address)
                if busy:
                    return send('장치 점유')
                try:
                    result = worker.check(kind, target) if worker else audio(kind, target)
                finally:
                    if address and not worker:
                        with self.server.lock:
                            self.server.probing.discard(address)
                send(result)
                return
            with self.server.lock:
                address = ('x32', ip)
                worker = self.server.collectors.get(address)
                if not worker or worker.status == '응답 없음':
                    worker = self.server.collectors[address] = live.Desk(ip, osc, identify, monitor=False)
                stopped = threading.Event()
                self.server.streams[self.connection] = (self.sid if self.role else None, worker, stopped)
            worker.stream(send, stopped)
        except OSError:
            return
        finally:
            with self.server.lock:
                self.server.streams.pop(self.connection, None)
                self.server.cleanup_views()


def main(args, port=8000):
    with ExitStack() as stack:
        if not args:
            server = stack.enter_context(ThreadingHTTPServer(('0.0.0.0', port), Handler))
            server.secret = publish()
            try:
                server.serve_forever(.1)
            finally:
                if SECRET.exists() and SECRET.read_bytes() == server.secret:
                    SECRET.unlink()
            return

        host, cert, key = args
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)

        def listen(address, handler, server_type):
            listener = stack.enter_context(server_type(address, handler))
            listener.socket = context.wrap_socket(listener.socket, server_side=True, do_handshake_on_connect=False)
            return listener

        server = listen((host, port), Handler, ThreadingHTTPServer)
        server.https_host = host
        server.token = os.environ.get('BRIDGE_TOKEN', '')
        server.secret = secrets.token_bytes(32)
        # 사설 주소에만 바인딩한 경우에도 같은 세션 저장소로 루프백 요청을 처리한다.
        if server.server_address[0] not in ('127.0.0.1', '0.0.0.0'):
            local = listen(('127.0.0.1', server.server_port),
                           lambda conn, addr, _: Handler(conn, addr, server), http.server.ThreadingHTTPServer)
            threading.Thread(target=local.serve_forever, args=(.1,), daemon=True).start()
            stack.callback(local.shutdown)

        name = 'localhost' if host == 'localhost' else '127.0.0.1'
        url = f'https://{name}:{server.server_port}/#launch={server.issue_link()}'
        if not webbrowser.open(url):
            sys.exit('기본 브라우저 설정을 확인하고 HTTPS 연동 프로그램을 다시 실행하세요.')
        server.serve_forever(.1)


if __name__ == '__main__':
    main(sys.argv[1:])
