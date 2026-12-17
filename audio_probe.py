import json
import sys
from threading import Event
from time import monotonic


def probe(sd, kind, target, deadline):
    devices = {}
    for index, info in enumerate(sd.query_devices()):
        count = info['max_input_channels']
        if count:
            key = sd.query_hostapis(info['hostapi'])['name'] + ' · ' + info['name']
            devices[key] = None if key in devices else (index, count)
    if kind == 'devices':
        return {key: pair[1] for key, pair in devices.items() if pair}
    key = target.get('device')
    if not isinstance(key, str) or not devices.get(key):
        return '장치 없음'
    index, count = devices[key]
    inputs = [target.get('left'), target.get('right')] if kind == 'usb' else [1]
    if any(type(i) is not int or not 1 <= i <= count for i in inputs) or len(set(inputs)) != len(inputs):
        return '입력 오류'
    received = Event()

    def callback(data, frames, time, status):
        if monotonic() <= deadline and frames and not status.input_underflow and len(data) == frames * max(inputs) * 4:
            received.set()

    try:
        with sd.RawInputStream(device=index, channels=max(inputs), dtype='float32', callback=callback):
            return '수신 중' if received.wait(max(0, deadline - monotonic())) else '3초간 데이터 없음'
    except (sd.PortAudioError, OSError) as error:
        reason = str(error).lower()
        if isinstance(error, PermissionError) or any(s in reason for s in ('permission','denied','not permitted')):
            return '권한 거부'
        if any(s in reason for s in ('busy','in use','unavailable')):
            return '장치 점유'
        return '장치 열기 실패'


if __name__ == '__main__':
    import sounddevice
    print(json.dumps(probe(sounddevice, sys.argv[1], json.load(sys.stdin), float(sys.argv[2]))))
