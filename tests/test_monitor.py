import base64
import json
import math
import struct
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import bridge
import calibration
import dsp
import live
import routing


def encoded(data):
    return base64.b64encode(data).decode()


class MonitorTest(unittest.TestCase):
    def test_calibration(self):
        """SPEC-007-AC48 SPEC-007-AC49 SPEC-007-AC50 SPEC-007-AC106 SPEC-007-AC107 SPEC-007-AC108 SPEC-007-AC109"""
        with tempfile.TemporaryDirectory() as folder, patch('calibration.PATH',Path(folder)/'cal.json'):
            raw = b'\xef\xbb\xbf"Sens Factor =-1.2dB"\r\n*note\r\n10 2 0\r\n1000 -2\r\n'
            data = dict(device='mic',name='a.txt',action='register',content=encoded(raw.ljust(262144)))
            curve = calibration.update(data)['curve']
            self.assertEqual(calibration.correction(curve,1),2)
            self.assertAlmostEqual(calibration.correction(curve,100),0)
            self.assertEqual(calibration.correction(curve,2000),-2)
            original = calibration.PATH.read_bytes()
            for bad in (raw.ljust(262145), raw+b'1000 0', raw+b'2000 61', raw+b'2000 nan', raw[30:], raw.replace(b'-1.2',b'-61')):
                with self.assertRaises(ValueError):
                    calibration.update(dict(data,content=encoded(bad)))
            with self.assertRaises(ValueError):
                calibration.update(dict(data,name='x.pdf'))
            with patch('calibration.os.replace',side_effect=OSError):
                with self.assertRaises(OSError):
                    calibration.update(dict(data,action='remove'))
            self.assertEqual(calibration.PATH.read_bytes(),original)
            calibration.PATH.write_text('broken')
            for operation in (calibration.load,lambda: calibration.update(data)):
                with self.assertRaises(OSError):
                    operation()
                self.assertEqual(calibration.PATH.read_text(),'broken')

    def test_pcm(self):
        """SPEC-007-AC30 SPEC-007-AC31 SPEC-007-AC34 SPEC-007-AC35 SPEC-007-AC36 SPEC-007-AC43 SPEC-007-AC44 SPEC-007-AC45 SPEC-007-AC96"""
        for rate in (44100,48000):
            tone = [.1*math.sin(2*math.pi*1000*i/rate) for i in range(rate//2)]
            stereo = dsp.Analyzer(rate, True)
            result = stereo.measure([tone,tone])
            self.assertAlmostEqual(result['lufs'],-20,delta=.1)
            self.assertAlmostEqual(result['readings'][0]['rms'],-23.01,delta=.1)
            self.assertAlmostEqual(result['readings'][0]['peak'],-20,delta=.1)
            self.assertEqual(dsp.CENTERS[result['bands'].index(max(result['bands']))],1000)
            mono = dsp.Analyzer(rate,False).measure([tone])
            self.assertNotIn('spl',mono)
            calibration.correct(mono,dict(curve=[[10,0],[20000,0]],offset=117.01))
            for value in mono['spl'][:2]:
                self.assertAlmostEqual(value,94,delta=1)
            self.assertAlmostEqual(mono['spl'][2],97.01,delta=.1)
            silence = [0.]*(rate//2)
            result = dsp.Analyzer(rate,True).measure([silence,silence])
            self.assertIsNone(result['lufs'])
            self.assertEqual(result['readings'][0]['rms'],'−∞')
        for bits in (16,24):
            analyzer = dsp.Analyzer(48000,False)
            analyzer.measure([[1-2**(1-bits)]*2+[0,-1]])
            analyzer.measure([[-1,0,0,0]])
            self.assertEqual(analyzer.clips[0],2)

    def test_desk(self):
        """SPEC-007-AC20 SPEC-007-AC71 SPEC-007-AC74 SPEC-007-AC78 SPEC-007-AC29"""
        desk = live.Desk.__new__(live.Desk)
        desk.lock = threading.Lock()
        desk.started = 0
        desk.rta = (0, [])
        desk.rta_source = (3, 48)
        desk.status = '연결됨'
        desk.nodes = {
            'ch/01/eq/1':(3,'PEQ 1k +3 1.0'),
            'ch/01/config':(3,'"Vocal" 1 YE 1'),
            'config/routing/IN':(3,'AN9-16 AN1-8 AN17-24 AN25-32'),
            'headamp/008':(3,'+18.0 ON'),
        }
        desk.values = {('/lm1',0):(0,-2),('/lm1',1):(3,-4),('/lm1',64):(3,-3),('/lm1',65):(3,-9),('/lm2',22):(3,-6)}
        with patch('live.monotonic',return_value=3):
            a,b = (desk.snapshot(i,dict(left=7,right=8)) for i in (1,2))
        self.assertEqual(a['channels'][:2],[None,-4])
        self.assertEqual(a['gr'][1],-3)
        self.assertEqual(b['gr'][1],-9)
        self.assertEqual(a['main'][0],-6)
        self.assertNotIn('eq/1',b['detail'])
        self.assertIn('eq/1',a['detail'])
        self.assertEqual(a['detail']['headamp'],'+18.0 ON')
        packet = bridge.osc('/lm1',',b')+struct.pack('>I',388)+struct.pack('<I96f',96,*([.5]*96))
        self.assertEqual(live.unpack_meter(packet,bridge.osc)[1][0],.5)
        self.assertFalse(live.unpack_meter(packet[:-1],bridge.osc)[1])

    def test_routes(self):
        """SPEC-007-AC56 SPEC-007-AC57 SPEC-007-AC58 SPEC-007-AC59 SPEC-007-AC60 SPEC-007-AC61 SPEC-007-AC100 SPEC-007-AC101 SPEC-007-AC102 SPEC-007-AC103 SPEC-007-AC104 SPEC-007-AC105"""
        nodes = {'config/routing/CARD':'UOUT1-8 AN9-16 AN17-24 AN25-32',
                 'config/userrout/out':'1 2 3 4 5 6 179 180',
                 'outputs/main/11':'14 PRE','outputs/main/12':'15 POST',
                 'outputs/main/15':'1 PRE','outputs/main/16':'2 POST',
                 'bus/11/config':'"PC-L"','bus/12/config':'"PC-R"',
                 'bus/01/config':'"Monitor-L"','bus/02/config':'"Monitor-R"','bus/03/config':'"Monitor 1"',
                 'outputs/main/01':'4 PRE','outputs/main/02':'5 PRE','outputs/main/03':'6 PRE',
                 'config/buslink':'ON OFF OFF OFF OFF ON OFF OFF',
                 'fx/1':'RPLT','fx/1/source':'MIX13 MIX13','fx/1/par':'34 1.18 17 4k47 0 0',
                 'bus/13/mix':'ON 0.0 OFF +0 OFF -oo','fx/2':'DLY','fx/2/source':'INS INS','main/st/insert':'ON PRE FX8L',
                 'ch/02/insert':'ON POST FX2L','fxrtn/01/mix':'ON -5 ON -100 OFF -oo','fxrtn/02/mix':'ON -5 ON +100 OFF -oo',
                 'fxrtn/01/mix/11':'ON -5','fxrtn/02/mix/12':'ON -5'}
        pair = routing.broadcast(nodes)
        self.assertEqual(pair,[11,12])
        self.assertTrue(routing.matches(nodes,pair,[7,8]))
        self.assertFalse(routing.matches(nodes,pair,[1,2]))
        self.assertIn([11,12],list(routing.groups(nodes)))
        def render():
            return '\n'.join(routing.summary(nodes,routing.broadcast(nodes),[-6]*49))
        text = render()
        for part in ('Out 15 · PRE','Out 16 · POST','현장·방송 공유','main/st ON PRE FX8L','ch/02 ON POST FX2L',' / BUS2 ','BUS3 ·'):
            self.assertIn(part,text)
        self.assertIn('잔향 1.18초 · Bus 13',text)
        nodes['bus/13/mix'] = 'OFF 0.0 OFF +0 OFF -oo'
        self.assertNotIn('현장·방송 공유',render())
        nodes['bus/13/mix'] = 'ON 0.0 OFF +0 OFF -oo'
        for invalid in ('OFF -5 ON','ON -inf ON','ON −∞ ON','ON -oo ON','ON -5 OFF'):
            nodes['fxrtn/01/mix'] = invalid
            self.assertNotIn('현장·방송 공유',render())
        nodes['fxrtn/01/mix'] = 'ON -5 ON'
        del nodes['bus/11/config']
        self.assertNotIn('현장·방송 공유',render())
        self.assertIn('방송 버스 미감지',render())

    def test_worker(self):
        """SPEC-007-AC68 SPEC-007-AC69 SPEC-007-AC79 SPEC-007-AC89 SPEC-007-AC92 SPEC-007-AC97"""
        import audio_probe
        from unittest.mock import MagicMock
        sd = MagicMock()
        sd.query_devices.side_effect = lambda *args: (dict(default_samplerate=48000) if args else
                                                     [dict(name='X-USB',hostapi=0,max_input_channels=32)])
        sd.query_hostapis.return_value = dict(name='PC')
        target = dict(device='PC · X-USB',left=7,right=8)
        for right in (0,7,33,False):
            self.assertEqual(audio_probe.collect(sd,'usb',dict(target,right=right)),'입력 오류')
        self.assertEqual(audio_probe.collect(sd,'usb',dict(target,device='다른 장치')),'장치 없음')
        sd.RawInputStream.assert_not_called()
        def stream(**kwargs):
            self.assertEqual(kwargs['channels'],32)
            frame = struct.pack('32f',*([0.]*6+[.5,.25]+[0.]*24))
            for _ in range(5):
                kwargs['callback'](frame*4800,4800,None,False)
            return MagicMock()
        sd.RawInputStream.side_effect = stream
        with patch('threading.Thread'), patch('builtins.print',side_effect=StopIteration) as output:
            with self.assertRaises(StopIteration):
                audio_probe.collect(sd,'usb',target)
            data = json.loads(output.call_args.args[0])
        self.assertEqual(len(data['bands']),31)
        self.assertEqual(len(data['wave'][0]),64)
        self.assertAlmostEqual(data['readings'][1]['rms'],-12.04,delta=.01)
        self.assertNotIn('pcm',data)

    def test_new_samples(self):
        """SPEC-007-AC93 SPEC-007-AC94 SPEC-007-AC95"""
        worker = live.Audio.__new__(live.Audio)
        worker.seq = 2
        worker.latest = {'status':'수신 중'}
        worker.kind,worker.target = 'mic',dict(device='UMIK')
        worker.process = Mock()
        worker.process.poll.return_value = None
        worker.changed = threading.Condition()
        with patch.object(worker.changed,'wait_for',return_value=False):
            self.assertEqual(worker.check('mic',worker.target),'3초간 데이터 없음')
        with patch.object(worker.changed,'wait_for',side_effect=lambda *_: setattr(worker,'seq',3)):
            self.assertEqual(worker.check('mic',worker.target),'수신 중')
        worker.choices,worker.active = {},set()
        worker.choose('one',22)
        worker.latest = {'isolated':{'22':{'readings':[{'clips':8}]}}}
        worker.seq += 1
        self.assertEqual(worker.choose('one',22)['readings'][0]['clips'],0)
        worker.latest['isolated']['22']['readings'][0]['clips'] += 2
        self.assertEqual(worker.choose('one',22)['readings'][0]['clips'],2)
        worker.choose('one',None)
        self.assertIsNone(worker.choose('one',22))
        worker.seq += 1
        self.assertEqual(worker.choose('one',22)['readings'][0]['clips'],0)
        # M5: snapshot으로 고정한 (latest, seq)를 choose에 넘기면 중간에 worker.latest가 바뀌어도 섞이지 않음
        worker.last, worker.drops, worker.id = 10.0, 0, 99
        snap = worker.snapshot()
        worker.seq += 1
        worker.latest = {'isolated':{'22':{'readings':[{'clips':99}]}}}
        self.assertEqual(worker.choose('one', 22, snapshot=(snap[0], snap[1]))['readings'][0]['clips'], 0)

    def test_resonance(self):
        """SPEC-007-AC47 SPEC-007-AC98"""
        raw = [-80.]*31
        raw[0],raw[5],raw[10],raw[-1] = -20.,-60.,-61.,-20.
        raw[4] = raw[6] = -66.
        data = dict(rate=48000,bands=raw,readings=[dict(peak=-10)])
        calibration.correct(data,dict(curve=[[10,0],[20000,0]],offset=110))
        self.assertEqual([i for i,p in enumerate(data['peaks']) if p],[5])

    def test_card(self):
        """SPEC-007-AC25 SPEC-007-AC26 SPEC-007-AC28"""
        nodes = {'config/routing/CARD':'UOUT1-8 AN9-16 AN17-24 AN25-32'}
        nodes['config/userrout/out'] = '1 2 3 4 5 6 179 180'
        for i in range(1,33):
            self.assertEqual(routing.card(nodes,i), {7:'OUT11',8:'OUT12'}.get(i,'AN'+str(i)))
        self.assertEqual(routing.card({},1),'')

    def test_long_gating(self):
        """SPEC-007-AC31 SPEC-007-AC81 12시간 분량의 100 ms 전력과 블록별 기준을 대조한다."""
        loudness = dsp.Loudness(48000)
        loudness.step = 1
        loudness.filters = [(list,list)]
        levels = [0.,.00001,.001,.01,.1,.25]*72000
        expected = [sum(x*x for x in levels[i:i+4])/4 for i in range(len(levels)-3)]
        expected = [x for x in expected if x>10**((-70+.691)/10)]
        gate = sum(expected)/len(expected)/10
        passed = [x for x in expected if x>gate]
        reference = 10*math.log10(sum(passed)/len(passed))-.691
        self.assertAlmostEqual(loudness.add([levels]),reference,delta=.1)
        self.assertLessEqual(len(loudness.hist),10001)

    def test_gap(self):
        """SPEC-007-AC42 SPEC-007-AC83 누락 직후의 무음은 앞 구간의 음량이나 클리핑을 물려받지 않는다."""
        import audio_probe
        from unittest.mock import MagicMock
        sd = MagicMock()
        sd.query_devices.return_value = dict(default_samplerate=48000)
        frame = struct.pack('2f',1.,-1.)*4800
        queue = Mock()
        queue.get.side_effect = [(1,frame)]*5+[(0,frame)]+[(1,bytes(len(frame)))]*5
        queue.empty.return_value = True
        with patch('audio_probe.device_list',return_value={'USB':(0,2)}), patch('threading.Thread'), \
             patch('queue.Queue',return_value=queue), patch('audio_probe.monotonic',return_value=1), \
             patch('builtins.print') as output:
            with self.assertRaises(StopIteration):
                audio_probe.collect(sd,'usb',dict(device='USB',left=1,right=2))
            before,gap,after = [json.loads(call.args[0]) for call in output.call_args_list]
        self.assertEqual(before['readings'][0]['clips'],1)
        self.assertIn('누락',gap['status'])
        self.assertIsNone(after['lufs'])
        self.assertEqual(after['readings'][0]['clips'],0)

    def test_node_refresh(self):
        """SPEC-007-AC74 SPEC-007-AC78 SPEC-008-AC8 변경 알림이 없어도 1초마다 두 화면의 노드를 재조회한다."""
        sock = Mock()
        sock.fileno.return_value = 1
        with patch('live.socket.socket',return_value=sock), patch('live.threading.Thread'), \
             patch('live.monotonic',return_value=0) as clock:
            desk = live.Desk('127.0.0.1',bridge.osc,bridge.identify)
            desk.selected = {1,22}
            desk.nodes.update({
                'ch/01/config':(0,'"Vocal" 1 YE 1'),
                'config/routing/IN':(0,'AN9-16 AN1-8 AN17-24 AN25-32'),
            })
            batches = {}
            sent_at = []
            def record(packet):
                if packet.startswith(bridge.osc('/node')):
                    batches[clock.return_value] = batches.get(clock.return_value,0)+1
                    sent_at.append((clock.return_value, packet))
            sock.send.side_effect = record
            def receive(size):
                t = clock.return_value
                if t >= 2:
                    sock.fileno.return_value = -1
                    raise TimeoutError
                clock.return_value = round(t + .004, 3)
                if t in (0,1):
                    return bridge.osc('node',',s',f'/ch/01/eq/1 PEQ 1k +{int(t)} 2')
                return bridge.osc('/lm1',',b')+struct.pack('>I',388)+struct.pack('<I96f',96,*([.5]*96))
            sock.recv.side_effect = receive
            desk.run('127.0.0.1',bridge.osc,Mock(return_value='연결됨'))
            self.assertLessEqual(max(batches.values()),8)
            self.assertGreater(len(batches),2)
            for n in ('01','22'):
                pkt = bridge.osc('/node',',s',f'ch/{n}/eq/1')
                self.assertEqual(len([t for t,p in sent_at if 0 <= t < 1 and p == pkt]),1)
                self.assertEqual(len([t for t,p in sent_at if 1 <= t < 2 and p == pkt]),1)
            ha = bridge.osc('/node',',s','headamp/008')
            self.assertEqual(len([t for t,p in sent_at if 0 <= t < 2 and p == ha]),2)
            a,b = (desk.snapshot(n,dict(left=1,right=2)) for n in (1,22))
            self.assertEqual(a['detail']['eq/1'],'PEQ 1k +1 2')
            self.assertNotIn('eq/1',b['detail'])
            self.assertEqual(a['channels'],[-6.]*32)

    def test_calibration_minidsp_header(self):
        """SPEC-008-AC1 SPEC-008-AC2 공식 miniDSP 쉼표 헤더와 변형·잘못된 접미사를 검증한다."""
        with tempfile.TemporaryDirectory() as folder, patch('calibration.PATH', Path(folder) / 'cal.json'):
            body = b'\r\n10 0\r\n1000 0\r\n'
            for header in (
                b'Sens Factor =-0.456dB, SERNO: 7012345',
                b'"Sens Factor =-0.456dB, SERNO: 7012345"',
                b'*Sens Factor = -0.456 dB,SERNO: 7012345',
                b'Sens Factor = -0.456 , SERNO: 7012345',
                b'"Sens Factor = -0.456 dB"',
            ):
                entry = calibration.update(dict(device='mic', name='umik.txt', action='register',
                                                content=encoded(header + body)))
                self.assertAlmostEqual(entry['sensitivity'], -0.456)
            original = calibration.PATH.read_bytes()
            for bad in (
                b'Sens Factor =-0,456dB' + body,
                b'Sens Factor =1dB, Sens Factor =2dB' + body,
                b'Sens Factor =-0.456dB"foo' + body,
                b'"Sens Factor =-0.456dB"foo' + body,
                b'Sens Factor =-0.456abc, SERNO: 7012345' + body,
                b'Sens Factor =-0.456dBfoo, SERNO: 7012345' + body,
                b'Sens Factor =-0.456 dBfoo, SERNO: 7012345' + body,
                b'Sens Factor =nan, SERNO: 7012345' + body,
                b'Sens Factor =inf, SERNO: 7012345' + body,
                b'Sens Factor =-60.1dB, SERNO: 7012345' + body,
                b'Sens Factor =60.1dB, SERNO: 7012345' + body,
                b'Sens Factor =-0.456dB\nSens Factor =-0.456dB' + body,
                b'*no sensitivity header' + body,
            ):
                with self.assertRaises(ValueError):
                    calibration.update(dict(device='mic', name='bad.txt', action='register', content=encoded(bad)))
                self.assertEqual(calibration.PATH.read_bytes(), original)

    def test_rta_boundaries(self):
        """SPEC-008-AC3 SPEC-008-AC4 44.1·48 kHz에서 31대역 인접 경계 중복·누락 없음과 총전력 오차 0.01 dB 이내를 검증한다."""
        nominal = (20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
                   800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000)
        expected_freqs = (nominal[0] * 10**-.05, *(math.sqrt(a * b) for a, b in zip(nominal, nominal[1:])), nominal[-1] * 10**.05)
        for rate in (44100, 48000):
            n = rate // 2
            size = 1 << (n - 1).bit_length()
            edges = [min(size // 2, math.ceil(f * size / rate)) for f in expected_freqs]
            self.assertEqual(len(edges), 32)
            self.assertEqual(edges, sorted(edges))
            covered = [k for lo, hi in zip(edges, edges[1:]) for k in range(lo, hi)]
            self.assertEqual(covered, list(range(edges[0], edges[-1])))
            self.assertGreaterEqual(edges[0] * rate / size, 20 * 10**-.05)
            self.assertLess((edges[-1] - 1) * rate / size, min(20000 * 10**.05, rate / 2))
            for freq in (1120, 1410, math.sqrt(1000 * 1250)):
                tone = [0.5 * math.sin(2 * math.pi * freq * i / rate) for i in range(n)]
                bands = dsp.spectrum(tone, rate)
                self.assertEqual(len(bands), 31)
                a = [x * w for x, w in zip(tone, dsp.window(n))] + [0.] * (size - n)
                j = 0
                for i in range(1, size):
                    bit = size >> 1
                    while j & bit:
                        j ^= bit
                        bit >>= 1
                    j ^= bit
                    if j > i:
                        a[i], a[j] = a[j], a[i]
                twiddle = dsp.roots(size)
                half = 1
                while half < size:
                    stride = size // (2 * half)
                    for start in range(0, size, 2 * half):
                        for k in range(half):
                            idx = start + k
                            v = twiddle[k * stride] * a[idx + half]
                            a[idx], a[idx + half] = a[idx] + v, a[idx] - v
                    half *= 2
                # 각 대역의 독립 계산 전력과 정확히 일치하는지 검증 (L1)
                expected_bands = [sum(abs(z)**2 for z in a[lo:hi]) * 16 / (3 * size * n) for lo, hi in zip(edges, edges[1:])]
                for actual_p, exp_p in zip(bands, expected_bands):
                    self.assertAlmostEqual(actual_p, exp_p, places=12)
                total = sum(abs(z)**2 for z in a[edges[0]:edges[-1]]) * 16 / (3 * size * n)
                diff_db = abs(10 * math.log10(sum(bands) / total))
                self.assertLessEqual(diff_db, 0.01)
            for analyzer, chs in (
                (dsp.Analyzer(rate, True), [[0.1 * math.sin(2 * math.pi * 1410 * i / rate) for i in range(n)]] * 2),
                (dsp.Analyzer(rate, False), [[0.1 * math.sin(2 * math.pi * 1120 * i / rate) for i in range(n)]]),
            ):
                self.assertEqual(len(analyzer.measure(chs)['bands']), 31)

    def test_xremote_priority_and_broadcast_first_detect(self):
        """SPEC-008-AC5 SPEC-008-AC7 SPEC-008-AC19 SPEC-008-AC20 알림 중복 합치기·선택 전환 우선·방송 버스 즉시 조회를 검증한다."""
        sock = Mock()
        sock.fileno.return_value = 1
        with patch('live.socket.socket', return_value=sock), patch('live.threading.Thread'), \
             patch('live.monotonic', return_value=0) as clock:
            desk = live.Desk('127.0.0.1', bridge.osc, bridge.identify)
            desk.selected = {1}
            events = {
                0.02: bridge.osc('/ch/01/eq/1/g', ',f'),
                0.024: bridge.osc('/ch/01/eq/1/g', ',f'),
                0.028: bridge.osc('/ch/01/eq/1', ',s', 'PEQ'),
                0.1: bridge.osc('node', ',s', '/bus/11/config "PC-L" 1 YE 1'),
                0.104: bridge.osc('node', ',s', '/bus/12/config "PC-R" 1 YE 1'),
                0.108: bridge.osc('node', ',s', '/outputs/main/11 14 PRE'),
                0.112: bridge.osc('node', ',s', '/outputs/main/12 15 PRE'),
            }
            sent_times = []
            def record(packet):
                if packet.startswith(bridge.osc('/node')):
                    sent_times.append((clock.return_value, packet))
            sock.send.side_effect = record
            def receive(size):
                t = clock.return_value
                if t >= 0.4:
                    sock.fileno.return_value = -1
                    raise TimeoutError
                # 방송 버스 최초 식별 직후(t=0.116) CH 01 선택 해제가 겹쳐도 방송 버스 긴급 조회가 유지됨 (M3/AC19)
                if abs(t - 0.116) < 1e-6:
                    desk.selected = set()
                if abs(t - 0.2) < 1e-6:
                    desk.selected = {5}
                clock.return_value = round(t + 0.004, 3)
                for key, pkt in events.items():
                    if abs(t - key) < 1e-6:
                        return pkt
                raise socket.timeout
            import socket
            sock.recv.side_effect = receive
            desk.run('127.0.0.1', bridge.osc, Mock(return_value='연결됨'))
        # AC5: t=0.02~0.028의 3회 중복 알림이 1회만 재조회됨 (t=0 정기조회 1회 + 알림 재조회 1회 = 총 2회)
        eq1_after_notify = [t for t, p in sent_times if t > 0.02 and p == bridge.osc('/node', ',s', 'ch/01/eq/1')]
        self.assertEqual(len(eq1_after_notify), 1)
        # AC7: t=0.2에 새로 선택한 CH 05 상세를 다음 정기 조회(t=1.0) 전에 즉시 조회
        ch5_times = [t for t, p in sent_times if p == bridge.osc('/node', ',s', 'ch/05/eq/1')]
        self.assertTrue(ch5_times and ch5_times[0] < 0.3)
        # AC19: t=0.112 방송 버스 최초 식별 즉시 누락된 bus EQ·dyn·fxrtn 방송 리턴을 t<0.4 전에 조회
        for node in ('bus/11/eq', 'bus/11/dyn', 'bus/11/eq/1', 'fxrtn/01/mix/11'):
            hits = [t for t, p in sent_times if t > 0.112 and p == bridge.osc('/node', ',s', node)]
            self.assertTrue(hits, f'{node} not queried immediately')
        # AC20: 후보가 둘 이상이면 방송 버스 미감지 및 공유 경고 미표시
        ambiguous = {
            'bus/11/config': '"PC-L"', 'bus/12/config': '"PC-R"',
            'bus/13/config': '"방송-L"', 'bus/14/config': '"방송-R"',
            'outputs/main/11': '14 PRE', 'outputs/main/12': '15 PRE',
            'outputs/main/13': '16 PRE', 'outputs/main/14': '17 PRE',
            'fx/1': 'RPLT', 'fx/1/source': 'MIX15 MIX15', 'bus/15/mix': 'ON 0.0',
            'fxrtn/01/mix': 'ON -5 ON', 'fxrtn/02/mix': 'ON -5 ON',
        }
        self.assertEqual(routing.broadcast(ambiguous), [])
        text = '\n'.join(routing.summary(ambiguous, [], [-6] * 49))
        self.assertIn('방송 버스 미감지', text)
        self.assertNotIn('현장·방송 공유', text)

    def test_audio_metrics_and_drops(self):
        """SPEC-008-AC53 조회 사이의 단발 표본 누락 이력을 정상 수신 재개 후에도 누적하고 p95를 계산한다."""
        worker = live.Audio.__new__(live.Audio)
        worker.kind = 'usb'
        worker.changed = threading.Condition()
        worker.seq = 0
        worker.drops = 0
        worker.processing = []
        worker.latest = {'status': '확인 중'}
        worker.last = 0
        worker.process = Mock()
        seen = []
        class Stream:
            def __enter__(self): return self
            def __exit__(self, *args): pass
            def __iter__(self):
                for item in (
                    {'status': '수신 중', 'processingMs': 10.5},
                    {'status': '분석 지연 · 표본 누락'},
                    {'status': '수신 중', 'processingMs': 25.0},
                ):
                    yield json.dumps(item) + '\n'
                    seen.append((worker.latest['status'], worker.seq, worker.drops))
        worker.process.stdout = Stream()
        worker.process.stdin = Mock()
        worker.read()
        self.assertEqual(seen, [('수신 중', 1, 0), ('분석 지연 · 표본 누락', 1, 1), ('수신 중', 2, 1)])
        summary = worker.metrics()
        self.assertEqual(summary['drops'], 1)
        self.assertEqual(summary['count'], 2)
        # 3,600개 구간의 오름차순 3,420번째 값(0-based index 3419) 및 불연속 구간 미검증(p95=None) 확인
        worker.id = 7
        worker.processing = [(i, float(i)) for i in range(1, 3602)]
        self.assertEqual(worker.metrics(since=0)['p95Ms'], 3420.0)
        self.assertTrue(worker.metrics(since=0)['complete'])
        self.assertEqual(worker.metrics(since=1)['p95Ms'], 3421.0)
        # 중간 순번(2)이 빠진 불연속 구간은 contiguous=False, p95Ms=None
        worker.processing = [(i, float(i)) for i in range(1, 3602) if i != 2]
        gapped = worker.metrics(since=0)
        self.assertFalse(gapped['contiguous'])
        self.assertFalse(gapped['complete'])
        self.assertIsNone(gapped['p95Ms'])
        # L2: Desk에 불필요한 metrics 메서드가 없어야 함
        self.assertFalse(hasattr(live.Desk, 'metrics'))

    def test_xremote_boundary_and_timeout_cadence(self):
        """SPEC-008-AC5 SPEC-008-AC7 SPEC-008-AC8 1초 경계 긴급 우선순위 보존, 선택 해제 차단 및 실제 대기 타임아웃 기준 1초 주기 준수를 검증한다."""
        import socket
        sock = Mock()
        sock.fileno.return_value = 1
        timeout = [0.05]
        sock.settimeout.side_effect = lambda v: timeout.__setitem__(0, v)
        with patch('live.socket.socket', return_value=sock), patch('live.threading.Thread'), \
             patch('live.monotonic', return_value=0.0) as clock:
            desk = live.Desk('127.0.0.1', bridge.osc, bridge.identify)
            desk.selected = {1, 22}
            sent_at = []
            def record(packet):
                if packet.startswith(bridge.osc('/node')):
                    sent_at.append((round(clock.return_value, 4), packet))
            sock.send.side_effect = record
            fired = set()
            def receive(size):
                t = clock.return_value
                if t >= 3.05:
                    sock.fileno.return_value = -1
                    raise TimeoutError
                # t=0.996 부근에서 Main LR EQ 알림 + CH 32 추가 + CH 01 해제 테스트 (M3)
                if 0.95 <= t < 1.0 and 'urgent' not in fired:
                    fired.add('urgent')
                    clock.return_value = 0.996
                    desk.selected = {22, 32}
                    return bridge.osc('/main/st/eq/1/g', ',f')
                if 1.0 <= t < 1.5 and 'desel' not in fired:
                    fired.add('desel')
                    clock.return_value = round(t + 0.002, 4)
                    return bridge.osc('/ch/01/eq/1/g', ',f')
                clock.return_value = round(t + timeout[0], 4)
                raise socket.timeout
            sock.recv.side_effect = receive
            desk.run('127.0.0.1', bridge.osc, Mock(return_value='연결됨'))
        # M3: 0.996초의 main/st/eq/1 긴급 알림이 즉시 전송되고, 1.0초 재구성 후 첫 배치에서도 남은 CH 32 긴급 노드가 기존 CH 22보다 먼저 전송됨
        main_eq_hits = [t for t, p in sent_at if 0.99 <= t <= 1.02 and p == bridge.osc('/node', ',s', 'main/st/eq/1')]
        self.assertTrue(main_eq_hits)
        first_after_one = [p for t, p in sent_at if t >= 1.0][:8]
        self.assertTrue(any(b'ch/32/' in p for p in first_after_one))
        # 선택 해제된 ch/01/eq/1은 1.0 이후 재조회되지 않음
        self.assertFalse([t for t, p in sent_at if t >= 1.0 and p == bridge.osc('/node', ',s', 'ch/01/eq/1')])
        # M4: 실제 타임아웃 대기에서도 CH 22 연속 조회 간격이 1.0초를 초과해 밀리지 않음
        ch22_times = [t for t, p in sent_at if p == bridge.osc('/node', ',s', 'ch/22/eq/1')]
        self.assertGreaterEqual(len(ch22_times), 3)
        for a, b in zip(ch22_times, ch22_times[1:]):
            self.assertLessEqual(b - a, 1.05)
