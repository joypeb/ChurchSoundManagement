import base64
import json
import math
import os
import re
import tempfile
from pathlib import Path
from threading import Lock

PATH = Path(__file__).parent / 'data' / 'calibration.json'
LOCK = Lock()


def validate(entry):
    if not isinstance(entry, dict) or set(entry) != {'name', 'sensitivity', 'curve', 'offset'}:
        raise ValueError
    name, sensitivity, curve, offset = (entry[k] for k in ('name', 'sensitivity', 'curve', 'offset'))
    if not isinstance(name, str) or not name.lower().endswith('.txt') or len(name) > 255:
        raise ValueError('보정 파일은 .txt 형식이어야 합니다.')
    if type(sensitivity) not in (float, int) or not -60 <= sensitivity <= 60:
        raise ValueError('감도를 확인하세요.')
    if offset is not None and (type(offset) not in (float, int) or not 0 < offset < 200):
        raise ValueError('검증한 기준 오프셋을 확인하세요.')
    if not isinstance(curve, list) or len(curve) < 2:
        raise ValueError('주파수별 보정값이 두 행 이상 필요합니다.')
    last = 0
    for pair in curve:
        if not isinstance(pair, list) or len(pair) != 2 or any(type(x) not in (float, int) for x in pair):
            raise ValueError
        freq, value = pair
        if not last < freq < math.inf or not -60 <= value <= 60:
            raise ValueError('주파수 순서와 보정값을 확인하세요.')
        last = freq
    return entry


def parse(name, content):
    raw = base64.b64decode(content, validate=True)
    if len(raw) > 262144:
        raise ValueError('보정 파일 용량 초과 (256 KiB)')
    sensitivity = None
    curve = []
    for line in raw.decode('utf-8-sig').splitlines():
        line = line.strip()
        if re.match(r'^["*]?\s*Sens Factor\s*=', line, re.I):
            if sensitivity is not None:
                raise ValueError('감도 중복')
            body = line
            if body.startswith('"'):
                if not body.endswith('"') or '"' in body[1:-1]:
                    raise ValueError('감도를 확인하세요.')
                body = body[1:-1].strip()
            elif body.startswith('*'):
                body = body[1:].strip()
            token = re.fullmatch(
                r'Sens Factor\s*=\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:\s*db)?(?:\s*,\s*SERNO\s*[:=]?\s*[\w.-]+)?',
                body,
                re.I,
            )
            if not token:
                raise ValueError('감도를 확인하세요.')
            sensitivity = float(token[1])
        elif line and not line.startswith(('"', '*')):
            fields = line.split()
            if len(fields) not in (2, 3) or len(fields) == 3 and not math.isfinite(float(fields[2])):
                raise ValueError('보정 파일 행을 확인하세요.')
            curve.append(list(map(float, fields[:2])))
    return validate(dict(name=name, sensitivity=sensitivity, curve=curve, offset=None))


def load():
    try:
        data = json.loads(PATH.read_text('utf-8'))
        if not isinstance(data, dict):
            raise ValueError
        for key, entry in data.items():
            if not key.strip():
                raise ValueError
            validate(entry)
        return data
    except FileNotFoundError:
        return {}
    except (ValueError, RecursionError, OverflowError) as exc:
        raise OSError('보정 저장본 손상') from exc


def update(data):
    device, action = data.get('device'), data.get('action')
    if not isinstance(device, str) or not device.strip() or len(device) > 512:
        raise ValueError('UMIK-1을 선택하세요.')
    with LOCK:
        entries = load()
        if action == 'register':
            entries[device] = parse(data['name'], data['content'])
        elif action == 'remove':
            entries.pop(device, None)
        elif action == 'apply' and device in entries and data.get('offset') is not None:
            entries[device]['offset'] = data['offset']
            validate(entries[device])
        else:
            raise ValueError('보정 파일과 기준을 확인하세요.')
        PATH.parent.mkdir(exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=PATH.parent, delete=False, mode='w') as temp:
            try:
                json.dump(entries, temp, allow_nan=False)
                temp.close()
                os.replace(temp.name, PATH)
            finally:
                Path(temp.name).unlink(missing_ok=True)
        return entries.get(device)


def correction(curve, freq):
    from bisect import bisect_left
    i = bisect_left(curve, [freq])
    if not i or i == len(curve):
        return curve[0 if not i else -1][1]
    if curve[i][0] == freq:
        return curve[i][1]
    a, x = curve[i-1]
    b, y = curve[i]
    return x + (y-x) * (math.log(freq)-math.log(a)) / (math.log(b)-math.log(a))


def correct(data, entry):
    from dsp import CENTERS, db
    curve, offset = entry['curve'], entry['offset']
    ref = correction(curve, 1000)
    bands = [v + ref - correction(curve, f) if isinstance(v, (float, int)) else v
             for f, v in zip(CENTERS, data['bands'])]
    data['peaks'] = [0 < i < len(bands)-1 and raw != '−∞' and raw >= -60 and
                     all(v == '−∞' or bands[i]-v >= 6 for v in (bands[i-1], bands[i+1]))
                     for i, raw in enumerate(data['bands'])]
    data['bands'] = bands
    if data['rate'] not in (44100, 48000):
        return
    a = c = 0.
    for f, value in zip(CENTERS, bands):
        if value == '−∞':
            continue
        z = f*f
        rc = 12194**2*z / ((z + 20.6**2)*(z + 12194**2))
        ra = rc*z / math.sqrt((z + 107.7**2)*(z + 737.9**2))
        a += ra*ra * 10**((value + 2)/10)
        c += rc*rc * 10**((value + .06)/10)
    peak = data['readings'][0]['peak']
    data['spl'] = [db(a)+offset if a else '−∞', db(c)+offset if c else '−∞',
                   peak+offset if peak != '−∞' else peak]
