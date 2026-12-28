import json
import os
import socket
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import bridge


def sample_room(name='본당'):
    return {
        'name': name,
        'width': 18,
        'depth': 14,
        'items': [
            {'type': 'stage', 'x': 9, 'y': 2, 'w': 12, 'h': 3, 'angle': 0},
            {'type': 'main', 'x': 2, 'y': 3, 'w': 0.9, 'h': 1, 'angle': 0},
            {'type': 'mic', 'x': 9, 'y': 9, 'w': 0.8, 'h': 0.8, 'angle': 0},
        ],
    }


def sample_settings():
    return {
        'x32': {'ip': '192.168.0.2'},
        'usb': {'device': 'USB', 'left': 1, 'right': 2},
        'mic': {'device': 'UMIK'},
        'channels': [
            {'name': f'CH{i + 1}' if i == 0 else '', 'role': '피아노' if i == 0 else '미할당', 'custom': ''}
            for i in range(32)
        ],
    }


def sample_sound_goal():
    return bridge.default_sound_goal()


class BridgeTest(unittest.TestCase):
    def test_access(self):
        """SPEC-002-AC4 SPEC-002-AC22 SPEC-002-AC23 SPEC-002-AC27 SPEC-002-AC29"""
        with bridge.ThreadingHTTPServer(('127.0.0.1', 0), bridge.Handler) as server:
            server.token = 'test'
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.shutdown)
            def request(path, token, data):
                client = HTTPConnection(*server.server_address)
                client.request('POST', '/api/'+path, json.dumps(data), {'Authorization': 'Bearer '+token})
                response = client.getresponse()
                return response.status, response.read()
            with patch.object(bridge, 'audio', return_value='수신 중') as audio:
                self.assertEqual(request('mic', 'expired', {})[0], 401)
                audio.assert_not_called()
                self.assertEqual(request('set', 'test', {})[0], 403)
                self.assertEqual(json.loads(request('mic', 'test', {'device':'mic'})[1]), '수신 중')

            with patch.object(bridge, 'identify', side_effect=OSError('No route to host')):
                self.assertEqual(json.loads(request('x32', 'test', {'ip':'192.168.0.75'})[1]), '응답 없음')

    def test_wrong_address(self):
        """SPEC-002-AC3 SPEC-002-AC5 다른 주소를 보고한 응답을 무시한다."""
        from unittest.mock import Mock
        sock = Mock()
        sock.recv.side_effect = [bridge.osc('/xinfo', ',ssss', '192.168.0.74', 'desk', 'X32', '4.06'),
                                 ConnectionRefusedError()]
        self.assertEqual(bridge.identify(sock, '192.168.0.75'), '응답 없음')

    def test_osc_read_only(self):
        """SPEC-007-AC62 식별과 미터 구독 갱신에서 읽기 패킷만 전송한다."""
        from unittest.mock import Mock, call
        sock = Mock()
        sock.recv.return_value = bridge.osc('/xinfo', ',ssss', '127.0.0.1', 'desk', 'X32', '4.06')
        self.assertEqual(bridge.identify(sock, '127.0.0.1'), '연결됨')
        sock.fileno.return_value = 1
        sock.recv.side_effect = [socket.timeout(),OSError()]
        with patch('live.socket.socket',return_value=sock), patch('live.threading.Thread'), patch('live.monotonic',side_effect=[0,1,9]):
            desk = bridge.live.Desk('127.0.0.1',bridge.osc,bridge.identify)
            desk.run('127.0.0.1',bridge.osc,Mock(return_value='연결됨'))
        packets = [args[0][0] for args in sock.send.call_args_list]
        self.assertIn(bridge.osc('/renew',',s','/lm1'),packets)
        self.assertIn(bridge.osc('/batchsubscribe',',ssiii','/lm1','/meters/1')+bytes(12),packets)
        for packet in packets:
            self.assertIn(packet.split(b'\0')[0],(b'/xinfo',b'/renew',b'/batchsubscribe',b'/xremote',b'/node',b'/-stat/rtasource'))

    def test_xremote_disallowed_blocked(self):
        """SPEC-008-AC6 허용 범위 밖 변경 알림은 조회와 X32 쓰기를 모두 차단한다."""
        from unittest.mock import Mock
        sock = Mock()
        sock.fileno.return_value = 1
        sock.recv.side_effect = [
            bridge.osc('/-action/save', ',i'),
            bridge.osc('/ch/99/eq/1/g', ',f'),
            bridge.osc('/config/mute/1', ',i'),
            OSError(),
        ]
        with patch('live.socket.socket', return_value=sock), patch('live.threading.Thread'), \
             patch('live.monotonic', side_effect=[0, 0.02, 0.04, 0.06, 0.08]):
            desk = bridge.live.Desk('127.0.0.1', bridge.osc, bridge.identify)
            desk.run('127.0.0.1', bridge.osc, Mock(return_value='연결됨'))
        packets = [args[0][0] for args in sock.send.call_args_list]
        for packet in packets:
            self.assertIn(packet.split(b'\0')[0], (b'/xinfo', b'/renew', b'/batchsubscribe', b'/xremote', b'/node', b'/-stat/rtasource'))
        for forbidden in (b'-action/save', b'ch/99/eq/1', b'config/mute'):
            self.assertFalse(any(forbidden in p for p in packets))

    def test_udp(self):
        """SPEC-002-AC3 SPEC-002-AC4 SPEC-002-AC5 SPEC-002-AC35"""
        with socket.socket(type=socket.SOCK_DGRAM) as peer:
            peer.bind(('127.0.0.1', 0))
            with patch.object(bridge, 'PORT', peer.getsockname()[1]):
                def reply():
                    query, addr = peer.recvfrom(128)
                    if query == bridge.osc('/xinfo'):
                        for model in ['M32','X32']:
                            peer.sendto(bridge.osc('/xinfo', ',ssss','127.0.0.1','desk',model,'4.0'), addr)
                threading.Thread(target=reply, daemon=True).start()
                with socket.socket(type=socket.SOCK_DGRAM) as client:
                    self.assertEqual(bridge.identify(client, '127.0.0.1', 1), '연결됨')
                with socket.socket(type=socket.SOCK_DGRAM) as client:
                    self.assertEqual(bridge.identify(client, '127.0.0.1', .02), '응답 없음')
        packet = bridge.osc('/meters/1', ',b') + bridge.struct.pack('>I',388) + bridge.struct.pack('<I96f',96,*([.5]*96))
        self.assertEqual(bridge.live.unpack_meter(packet,bridge.osc)[1][:32], (.5,)*32)

    def test_audio(self):
        """SPEC-004-AC38 SPEC-002-AC6 SPEC-002-AC7 SPEC-002-AC8 SPEC-002-AC29 SPEC-002-AC39"""
        from unittest.mock import MagicMock
        from audio_probe import probe
        sd = MagicMock()
        sd.query_devices.return_value = [dict(name='USB', hostapi=0, max_input_channels=2)]
        sd.query_hostapis.return_value = dict(name='Core Audio')
        sd.PortAudioError = RuntimeError
        deadline = bridge.monotonic() + 3
        target = dict(device='Core Audio · USB', left=1, right=2)
        def stream(**kwargs):
            kwargs['callback'](bytes(8), 1, None, type('Status', (), {'input_underflow':False}))
            return MagicMock()
        sd.RawInputStream.side_effect = stream
        self.assertEqual(probe(sd, 'usb', target, deadline), '수신 중')
        with patch('audio_probe.monotonic', return_value=deadline + .1):
            self.assertEqual(probe(sd, 'usb', target, deadline), '3초간 데이터 없음')
        for right in [0,1,1.5,3]:
            self.assertEqual(probe(sd, 'usb', dict(target,right=right), deadline), '입력 오류')
        for error, status in [(PermissionError(), '권한 거부'), (RuntimeError('busy'), '장치 점유'),
                              (RuntimeError(), '장치 열기 실패')]:
            sd.RawInputStream.side_effect = error
            self.assertEqual(probe(sd, 'usb', target, deadline), status)
        sd.RawInputStream.side_effect = None
        with patch('audio_probe.monotonic', return_value=deadline - 1), patch('audio_probe.Event.wait', return_value=False) as wait:
            self.assertEqual(probe(sd, 'usb', target, deadline), '3초간 데이터 없음')

            wait.assert_called_once_with(1)
            sd.RawInputStream.return_value.__exit__.assert_called_once()

    def test_audio_process_timeout(self):
        """SPEC-004-AC38 SPEC-002-AC7 SPEC-002-AC24 장치 조회와 수신 실패를 구분한다."""
        with patch('bridge.subprocess.run', side_effect=bridge.subprocess.TimeoutExpired('probe', 3.5)) as run:
            self.assertEqual(bridge.audio('devices', {}), '장치 조회 실패')
            self.assertEqual(bridge.audio('mic', {}), '3초간 데이터 없음')
            self.assertGreater(run.call_args.kwargs['timeout'], 3)

    def test_http(self):
        """SPEC-002-AC24 불완전한 요청과 누락된 빌드 파일을 처리한다."""
        with bridge.ThreadingHTTPServer(('127.0.0.1', 0), bridge.Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            try:
                with patch('bridge.Path.read_bytes', side_effect=FileNotFoundError):
                    client = HTTPConnection(*server.server_address, timeout=2)
                    client.request('GET', '/dist/inputs.js')
                    response = client.getresponse()
                    response.read()
                    self.assertEqual(response.status, 404)
                self.assertEqual(bridge.Handler.timeout, 5)
                with patch.object(bridge.Handler, 'timeout', .1):
                    with socket.create_connection(server.server_address, timeout=2) as client:
                        client.sendall(b'GET / HTTP/1.1\r\n')
                        self.assertEqual(client.recv(1), b'')
            finally:
                server.shutdown()

    def _start_store_server(self, store_path):
        server = bridge.ThreadingHTTPServer(('127.0.0.1', 0), bridge.Handler)
        server.token = 'secret'
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        p = patch.object(bridge, 'STORE_PATH', store_path)
        p.start()
        self.addCleanup(p.stop)

        def req(method, path, token='secret', body=None):
            client = HTTPConnection(*server.server_address, timeout=2)
            headers = {}
            if token is not None:
                headers['Authorization'] = 'Bearer ' + token
            payload = None if body is None else json.dumps(body)
            if payload is not None:
                headers['Content-Type'] = 'application/json'
            client.request(method, path, payload, headers)
            res = client.getresponse()
            raw = res.read()
            client.close()
            return res.status, res.headers, raw

        return req

    def test_store_auth_ids_and_static_boundaries(self):
        """SPEC-003-AC24 SPEC-003-AC25 SPEC-003-AC38 SPEC-003-AC45 SPEC-003-AC46"""
        with tempfile.TemporaryDirectory() as tmp:
            store_path = Path(tmp) / 'data' / 'store.json'
            req = self._start_store_server(store_path)

            # SPEC-003-AC45: /, /inputs.html, /app.css static serving
            status, headers, body = req('GET', '/', token=None)
            self.assertEqual(status, 200)
            self.assertIn('text/html', headers.get('Content-Type', ''))
            status, _, _ = req('GET', '/inputs.html', token=None)
            self.assertEqual(status, 200)
            status, css_headers, _ = req('GET', '/app.css', token=None)
            self.assertEqual(status, 200)
            self.assertIn('text/css', css_headers.get('Content-Type', ''))

            # SPEC-003-AC25, SPEC-003-AC46: block direct data/ access with or without auth
            for tok in (None, 'secret'):
                for blocked in ('/data/store.json', '/data/anything', '/bridge.py', '/../etc/passwd'):
                    self.assertEqual(req('GET', blocked, token=tok)[0], 404)

            # SPEC-003-AC24: auth failure (401) takes priority even over bad/empty IDs
            for path in ('/api/store', '/api/store/rooms/', '/api/store/rooms/..%2Fbad', '/api/store/profiles/a/b'):
                self.assertEqual(req('GET', path, token=None)[0], 401)
                self.assertEqual(req('PUT', path, token='wrong', body={})[0], 401)
                self.assertEqual(req('DELETE', path, token='wrong')[0], 401)

            # SPEC-003-AC24, SPEC-003-AC38: valid auth + invalid/empty IDs -> 400
            for bad_id in ('', 'bad..id', 'bad/id', 'bad\\id', 'bad%20id', '%ED%95%9C%EA%B8%80'):
                self.assertEqual(
                    req('PUT', '/api/store/rooms/' + bad_id, body={'room': sample_room()})[0], 400
                )
            self.assertEqual(
                req(
                    'PUT',
                    '/api/store/profiles/p1',
                    body={'name': '주일', 'roomId': '', 'settings': sample_settings(), 'soundGoal': sample_sound_goal()},
                )[0],
                400,
            )
            self.assertEqual(
                req(
                    'PUT',
                    '/api/store/profiles/p1',
                    body={'name': '주일', 'roomId': '../room', 'settings': sample_settings(), 'soundGoal': sample_sound_goal()},
                )[0],
                400,
            )

    def test_store_crud_validation_and_strip_runtime_fields(self):
        """SPEC-003-AC12 SPEC-003-AC13 SPEC-003-AC14 SPEC-003-AC15 SPEC-003-AC16 SPEC-003-AC18"""
        with tempfile.TemporaryDirectory() as tmp:
            store_path = Path(tmp) / 'data' / 'store.json'
            req = self._start_store_server(store_path)

            # Empty initial store when file absent
            status, _, raw = req('GET', '/api/store')
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(raw), {'rooms': {}, 'profiles': {}, 'state': {'lastRoomId': None, 'lastProfileId': None}})
            self.assertFalse(store_path.exists())

            # Save & overwrite room (SPEC-003-AC12)
            self.assertEqual(req('PUT', '/api/store/rooms/room-a', body={'room': sample_room('본당')})[0], 200)
            self.assertEqual(req('PUT', '/api/store/rooms/room-a', body={'room': sample_room('본당 수정')})[0], 200)
            data = json.loads(req('GET', '/api/store')[2])
            self.assertEqual(list(data['rooms'].keys()), ['room-a'])
            self.assertEqual(data['rooms']['room-a']['room']['name'], '본당 수정')

            # SPEC-003-AC14: profile name trim boundary 0/1/60/61
            for bad_name in ('', '   ', '가' * 61):
                self.assertEqual(
                    req('PUT', '/api/store/profiles/p1', body={'name': bad_name, 'roomId': 'room-a', 'settings': sample_settings(), 'soundGoal': sample_sound_goal()})[0],
                    400,
                )
            for ok_name in (' 가 ', '나' * 60):
                self.assertEqual(
                    req('PUT', '/api/store/profiles/p1', body={'name': ok_name, 'roomId': 'room-a', 'settings': sample_settings(), 'soundGoal': sample_sound_goal()})[0],
                    200,
                )

            # SPEC-003-AC15: strip connectionState, checkedAt, meters from persisted profile
            dirty_settings = sample_settings()
            dirty_settings['status'] = '연결됨'
            dirty_settings['checkedAt'] = '12:00:00'
            dirty_settings['meters'] = [-6.0] * 32
            dirty_settings['x32']['status'] = '연결됨'
            dirty_settings['channels'][0]['level'] = -6.0
            self.assertEqual(
                req('PUT', '/api/store/profiles/p2', body={'name': '금요기도회', 'roomId': 'room-a', 'settings': dirty_settings, 'soundGoal': sample_sound_goal()})[0],
                200,
            )
            disk = json.loads(store_path.read_text(encoding='utf-8'))
            p2 = disk['profiles']['p2']['settings']
            self.assertEqual(sorted(p2.keys()), ['channels', 'mic', 'usb', 'x32'])
            self.assertEqual(p2['x32'], {'ip': '192.168.0.2'})
            self.assertNotIn('level', p2['channels'][0])

            # SPEC-006-AC59 이름 변경은 저장본의 다른 값과 선택 상태를 보존한다.
            for path in ('/api/store/rooms/room-a/name', '/api/store/profiles/p2/name'):
                self.assertEqual(req('PUT', path, token=None, body={'name': '변경'})[0], 401)
                for name in ('  ', '가' * 61, None):
                    self.assertEqual(req('PUT', path, body={'name': name})[0], 400)
                self.assertEqual(req('PUT', path, body={'name': ' 변경 '})[0], 200)
            self.assertEqual(req('PUT', '/api/store/rooms/missing/name', body={'name': '변경'})[0], 404)
            disk['rooms']['room-a']['room']['name'] = '변경'
            disk['profiles']['p2']['name'] = '변경'
            self.assertEqual(json.loads(store_path.read_text(encoding='utf-8')), disk)

            # SPEC-003-AC16: reject invalid room & invalid profile while preserving existing store
            bad_room_self_intersect = {
                'name': '교차',
                'width': 10,
                'depth': 10,
                'points': [[0, 0], [10, 10], [10, 0], [0, 10]],
                'items': [],
            }
            self.assertEqual(req('PUT', '/api/store/rooms/room-bad', body={'room': bad_room_self_intersect})[0], 400)
            bad_room_bowtie = {
                'name': '나비넥타이',
                'width': 10,
                'depth': 10,
                'points': [[0, 0], [10, 0], [5, 5], [10, 10], [0, 10], [5, 5]],
                'items': [],
            }
            self.assertEqual(req('PUT', '/api/store/rooms/room-bad-bowtie', body={'room': bad_room_bowtie})[0], 400)
            bad_room_rotated = {
                'name': '회전이탈',
                'width': 10,
                'depth': 10,
                'items': [{'type': 'mic', 'x': 0.4, 'y': 5, 'w': 0.8, 'h': 0.8, 'angle': 45}],
            }
            self.assertEqual(req('PUT', '/api/store/rooms/room-bad2', body={'room': bad_room_rotated})[0], 400)
            bad_usb = sample_settings()
            bad_usb['usb']['right'] = 1
            self.assertEqual(req('PUT', '/api/store/profiles/p-bad', body={'name': '오류', 'settings': bad_usb, 'soundGoal': sample_sound_goal()})[0], 400)
            bad_ch = sample_settings()
            bad_ch['channels'] = bad_ch['channels'][:10]
            self.assertEqual(req('PUT', '/api/store/profiles/p-bad2', body={'name': '오류', 'settings': bad_ch, 'soundGoal': sample_sound_goal()})[0], 400)

            # SPEC-003-AC18: deleting a room clears roomId on ALL referencing profiles
            self.assertEqual(req('DELETE', '/api/store/rooms/room-a')[0], 200)
            after = json.loads(req('GET', '/api/store')[2])
            self.assertEqual(after['rooms'], {})
            self.assertIsNone(after['profiles']['p1']['roomId'])
            self.assertIsNone(after['profiles']['p2']['roomId'])

            # SPEC-003-AC13: deleting profile removes it
            self.assertEqual(req('DELETE', '/api/store/profiles/p2')[0], 200)
            after2 = json.loads(req('GET', '/api/store')[2])
            self.assertEqual(list(after2['profiles'].keys()), ['p1'])

    def test_store_corruption_and_atomic_write_failure(self):
        """SPEC-003-AC19 SPEC-003-AC28 SPEC-003-AC29 SPEC-003-AC30"""
        with tempfile.TemporaryDirectory() as tmp:
            store_path = Path(tmp) / 'data' / 'store.json'
            req = self._start_store_server(store_path)

            # Seed valid room and two referencing profiles
            self.assertEqual(req('PUT', '/api/store/rooms/room-a', body={'room': sample_room('본당')})[0], 200)
            self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '1부', 'roomId': 'room-a', 'settings': sample_settings(), 'soundGoal': sample_sound_goal()})[0], 200)
            self.assertEqual(req('PUT', '/api/store/profiles/p2', body={'name': '2부', 'roomId': 'room-a', 'settings': sample_settings(), 'soundGoal': sample_sound_goal()})[0], 200)
            before_bytes = store_path.read_bytes()

            # SPEC-003-AC19, SPEC-003-AC30: atomic write failure leaves previous store intact
            with patch('bridge.os.replace', side_effect=OSError('disk full')):
                self.assertEqual(req('DELETE', '/api/store/rooms/room-a')[0], 500)
                self.assertEqual(req('PUT', '/api/store/rooms/room-b', body={'room': sample_room('소예배실')})[0], 500)
            self.assertEqual(store_path.read_bytes(), before_bytes)
            snapshot = json.loads(req('GET', '/api/store')[2])
            self.assertIn('room-a', snapshot['rooms'])
            self.assertEqual(snapshot['profiles']['p1']['roomId'], 'room-a')
            self.assertEqual(snapshot['profiles']['p2']['roomId'], 'room-a')

            # SPEC-003-AC28, SPEC-003-AC29: corrupt store returns error & is never overwritten with empty store
            corrupt_bytes = b'{broken json'
            store_path.write_bytes(corrupt_bytes)
            status, _, raw = req('GET', '/api/store')
            self.assertEqual(status, 500)
            self.assertIn('error', json.loads(raw))
            self.assertEqual(store_path.read_bytes(), corrupt_bytes)
            status2, _, _ = req('PUT', '/api/store/rooms/room-c', body={'room': sample_room('새 공간')})
            self.assertEqual(status2, 500)
            self.assertEqual(store_path.read_bytes(), corrupt_bytes)

            # PermissionError on STORE_PATH.exists() returns 500 JSON error cleanly
            with patch.object(Path, 'exists', side_effect=PermissionError('denied')):
                status3, _, raw3 = req('GET', '/api/store')
                self.assertEqual(status3, 500)
                self.assertIn('error', json.loads(raw3))

    def test_sound_goal_validation_normalization_and_compat(self):
        """SPEC-005-AC11 SPEC-005-AC12 SPEC-005-AC13 SPEC-005-AC14 SPEC-005-AC15 SPEC-005-AC16 SPEC-005-AC23 SPEC-005-AC24 SPEC-005-AC25 SPEC-005-AC26 SPEC-005-AC34 SPEC-005-AC35 SPEC-005-AC39 SPEC-005-AC42 SPEC-005-AC43 SPEC-005-AC44"""
        with tempfile.TemporaryDirectory() as tmp:
            store_path = Path(tmp) / 'data' / 'store.json'
            req = self._start_store_server(store_path)

            # /dist/sound.js static serving check
            self.assertEqual(req('GET', '/dist/sound.js', token=None)[0], 200)

            # SPEC-005-AC35: unauthenticated PUT rejected with 401
            valid_body = {'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': sample_sound_goal()}
            self.assertEqual(req('PUT', '/api/store/profiles/p1', token=None, body=valid_body)[0], 401)
            self.assertEqual(req('PUT', '/api/store/profiles/p1', token='wrong', body=valid_body)[0], 401)

            # SPEC-005-AC11, AC12, AC39, AC44: 0/200 emoji chars, whitespace-only memo, mixed CRLF/CR + consecutive LF, symptom canonical order
            goal = sample_sound_goal()
            goal['hall']['style'] = '직접 설정'
            goal['hall']['axes'] = {'tone': '선명하게', 'space': '넓고 풍성하게', 'balance': '밴드 에너지', 'dynamics': '강약 살리기'}
            goal['hall']['symptoms'] = ['음량 편차가 커서 듣기 불편함', '큰 소리에서 무전기처럼 들림', '보컬이 악기에 묻힘']
            goal['hall']['memo'] = '  🎵' + ('가' * 199) + '  \r\n'
            goal['hall']['extraKey'] = 'strip-me'
            goal['online']['symptoms'] = []
            goal['online']['memo'] = ' \r\n\t \n '
            status, _, raw = req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': goal})
            self.assertEqual(status, 200)
            saved = json.loads(raw)['profiles']['p1']['soundGoal']
            self.assertEqual(len(saved['hall']['memo']), 200)
            self.assertTrue(saved['hall']['memo'].startswith('🎵'))
            self.assertEqual(saved['online']['memo'], '')
            self.assertNotIn('extraKey', saved['hall'])
            self.assertEqual(
                saved['hall']['symptoms'],
                ['큰 소리에서 무전기처럼 들림', '보컬이 악기에 묻힘', '음량 편차가 커서 듣기 불편함'],
            )

            # SPEC-005-AC39: preserve consecutive internal newlines while normalizing CRLF and CR
            goal_nl = sample_sound_goal()
            goal_nl['hall']['memo'] = '  첫 줄\r\n\r\n둘째 줄\r셋째 줄  \n'
            status, _, raw = req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': goal_nl})
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(raw)['profiles']['p1']['soundGoal']['hall']['memo'], '첫 줄\n\n둘째 줄\n셋째 줄')
            before_bytes = store_path.read_bytes()

            # SPEC-005-AC16: missing soundGoal / hall / online on PUT -> 400
            for bad_payload in (
                {'name': '주일', 'roomId': None, 'settings': sample_settings()},
                {'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': None},
                {'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': {'hall': bridge.default_path_sound_goal()}},
                {'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': {'online': bridge.default_path_sound_goal()}},
            ):
                self.assertEqual(req('PUT', '/api/store/profiles/p1', body=bad_payload)[0], 400)

            # SPEC-005-AC13: style-axes mismatch -> 400
            bad_mismatch = sample_sound_goal()
            bad_mismatch['hall']['style'] = '예배 균형형'
            bad_mismatch['hall']['axes']['tone'] = '선명하게'
            self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': bad_mismatch})[0], 400)

            # SPEC-005-AC14: matching 5-style axes marked as 직접 설정 -> 400
            bad_custom = sample_sound_goal()
            bad_custom['online']['style'] = '직접 설정'
            self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': bad_custom})[0], 400)

            # SPEC-005-AC15: undefined style, axis, symptom, duplicate symptom -> 400
            for mut in (
                lambda g: g['hall'].__setitem__('style', '없는 형식'),
                lambda g: g['hall']['axes'].__setitem__('tone', '매우 따뜻'),
                lambda g: g['hall'].__setitem__('symptoms', ['없는 증상']),
                lambda g: g['hall'].__setitem__('symptoms', ['보컬이 악기에 묻힘', '보컬이 악기에 묻힘']),
            ):
                g = sample_sound_goal()
                mut(g)
                self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': g})[0], 400)

            # SPEC-005-AC42: normalized unicode length 201 -> 400
            bad_memo = sample_sound_goal()
            bad_memo['hall']['memo'] = '🎵' * 201
            self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': bad_memo})[0], 400)

            # SPEC-005-AC43: missing required subfields or wrong types -> 400
            for mut in (
                lambda g: g['hall'].pop('memo'),
                lambda g: g['hall'].pop('symptoms'),
                lambda g: g['hall'].pop('axes'),
                lambda g: g['hall']['axes'].pop('dynamics'),
                lambda g: g['hall'].__setitem__('memo', 123),
                lambda g: g['hall'].__setitem__('symptoms', '보컬이 악기에 묻힘'),
                lambda g: g['hall'].__setitem__('symptoms', [123]),
                lambda g: g['hall'].__setitem__('style', 1),
            ):
                g = sample_sound_goal()
                mut(g)
                self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '주일', 'roomId': None, 'settings': sample_settings(), 'soundGoal': g})[0], 400)

            # SPEC-005-AC26: all rejected PUTs preserved existing store bytes
            self.assertEqual(store_path.read_bytes(), before_bytes)

            # SPEC-005-AC23, AC24: legacy store.json without soundGoal key fills defaults in memory without rewriting file
            legacy_store = {
                'rooms': {},
                'profiles': {'legacy1': {'id': 'legacy1', 'name': '구버전 예배', 'roomId': None, 'settings': sample_settings()}},
                'state': {'lastRoomId': None, 'lastProfileId': 'legacy1'},
            }
            legacy_bytes = json.dumps(legacy_store, ensure_ascii=False, indent=2).encode('utf-8')
            store_path.write_bytes(legacy_bytes)
            status, _, raw = req('GET', '/api/store')
            self.assertEqual(status, 200)
            loaded = json.loads(raw)
            self.assertEqual(loaded['profiles']['legacy1']['soundGoal'], bridge.default_sound_goal())
            self.assertEqual(store_path.read_bytes(), legacy_bytes)

            # SPEC-005-AC25: corrupt soundGoal (explicit null & invalid style) returns 500 and preserves disk bytes
            for bad_sg in (None, {'hall': {'style': '없음'}, 'online': bridge.default_path_sound_goal()}):
                corrupt_store = {
                    'rooms': {},
                    'profiles': {'bad1': {'id': 'bad1', 'name': '손상 예배', 'roomId': None, 'settings': sample_settings(), 'soundGoal': bad_sg}},
                    'state': {'lastRoomId': None, 'lastProfileId': 'bad1'},
                }
                corrupt_bytes = json.dumps(corrupt_store, ensure_ascii=False).encode('utf-8')
                store_path.write_bytes(corrupt_bytes)
                status, _, raw = req('GET', '/api/store')
                self.assertEqual(status, 500)
                self.assertIn('error', json.loads(raw))
                self.assertEqual(store_path.read_bytes(), corrupt_bytes)

            # SPEC-005-AC34: local and remote cookie sessions can save/read soundGoal
            with bridge.ThreadingHTTPServer(('127.0.0.1', 0), bridge.Handler) as srv:
                threading.Thread(target=srv.serve_forever, daemon=True).start()
                self.addCleanup(srv.server_close)
                self.addCleanup(srv.shutdown)
                local_tok = bridge.secrets.token_urlsafe(16)
                remote_tok = bridge.secrets.token_urlsafe(16)
                exp = bridge.monotonic() + 3600
                srv.sessions[local_tok] = ('local', exp)
                srv.sessions[remote_tok] = ('remote', exp)
                store_path.unlink()
                for idx, tok in enumerate((local_tok, remote_tok)):
                    origin = f'http://127.0.0.1:{srv.server_address[1]}'
                    c = HTTPConnection(*srv.server_address, timeout=2)
                    c.request(
                        'PUT',
                        f'/api/store/profiles/sess-{idx}',
                        json.dumps(valid_body),
                        {'Cookie': f'sid={tok}', 'Origin': origin, 'Content-Type': 'application/json'},
                    )
                    r = c.getresponse()
                    r.read()
                    c.close()
                    self.assertEqual(r.status, 200)
