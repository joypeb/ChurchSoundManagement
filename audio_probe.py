import json
import sys
from threading import Event
from time import monotonic


def device_list(sd):
    devices = {}
    for index, info in enumerate(sd.query_devices()):
        count = info['max_input_channels']
        if count:
            key = sd.query_hostapis(info['hostapi'])['name'] + ' · ' + info['name']
            devices[key] = None if key in devices else (index, count)
    return devices


def probe(sd, kind, target, deadline):
    devices = device_list(sd)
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
        return audio_error(error)


def audio_error(error):
    reason = str(error).lower()
    if isinstance(error, PermissionError) or any(s in reason for s in ('permission','denied','not permitted')):
        return '권한 거부'
    if any(s in reason for s in ('busy','in use','unavailable')):
        return '장치 점유'
    return '장치 열기 실패'


def collect(sd, kind, target):
    from queue import Queue, Empty, Full
    from dsp import Analyzer
    device = device_list(sd).get(target['device'])
    if not device:
        return '장치 없음'
    index, count = device
    inputs = [target['left'], target['right']] if kind == 'usb' else [1]
    if any(type(i) is not int or not 1 <= i <= count for i in inputs) or len(set(inputs)) != len(inputs):
        return '입력 오류'
    from threading import Thread
    selection = []
    def select():
        for line in sys.stdin:
            selection[:] = json.loads(line)
    if kind == 'usb':
        Thread(target=select, daemon=True).start()
    isolated = {}
    width = min(count, max(32, *inputs)) if kind == 'usb' else 1
    rate = int(sd.query_devices(index)['default_samplerate'])
    frames = rate // 10
    pending = Queue(maxsize=5)
    lost = Event()

    def callback(data, n, time, status):
        if status or n != frames or len(data) != n * width * 4:
            lost.set()
            return
        try:
            pending.put_nowait((monotonic(), bytes(data)))
        except Full:
            lost.set()

    with sd.RawInputStream(device=index, channels=width, samplerate=rate, blocksize=frames,
                           dtype='float32', callback=callback):
        analyzer = Analyzer(rate, kind == 'usb')
        chunks = []
        while True:
            try:
                stamp, data = pending.get(timeout=3)
            except Empty:
                return '3초간 데이터 없음'
            if lost.is_set() or monotonic() - stamp > .5:
                lost.clear()
                analyzer = Analyzer(rate, kind == 'usb')
                isolated.clear()
                chunks.clear()
                while not pending.empty():
                    pending.get_nowait()
                print(json.dumps({'status': '분석 지연 · 표본 누락'}), flush=True)
                continue
            chunks.append(data)
            if len(chunks) == 5:
                started = monotonic()
                pcm = memoryview(b''.join(chunks)).cast('f')
                chunks.clear()
                result = analyzer.measure([pcm[i-1::width].tolist() for i in inputs])
                if kind == 'usb':
                    result['width'] = width
                    result['isolated'] = {}
                    selected = set(selection) if width == 32 else set()
                    for i in set(isolated)-selected:
                        del isolated[i]
                    for i in sorted(selected):
                        if i in inputs or not 1 <= i <= width:
                            continue
                        if pending.qsize() >= 4:
                            result['delayed'] = True
                            break
                        if i not in isolated:
                            isolated[i] = Analyzer(rate, False)
                        result['isolated'][i] = isolated[i].measure([pcm[i-1::width].tolist()])
                result['processingMs'] = round((monotonic()-started)*1000, 2)
                print(json.dumps(result, allow_nan=False), flush=True)


if __name__ == '__main__':
    import sounddevice
    if sys.argv[1] == 'live':
        try:
            status = collect(sounddevice, *json.loads(sys.stdin.readline()))
        except (sounddevice.PortAudioError, OSError) as error:
            status = audio_error(error)
        print(json.dumps({'status': status}))
    else:
        print(json.dumps(probe(sounddevice, sys.argv[1], json.load(sys.stdin), float(sys.argv[2]))))
