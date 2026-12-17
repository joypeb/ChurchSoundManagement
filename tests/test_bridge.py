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
        self.assertEqual(bridge.levels(packet), [-6.0]*32)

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
                    body={'name': '주일', 'roomId': '', 'settings': sample_settings()},
                )[0],
                400,
            )
            self.assertEqual(
                req(
                    'PUT',
                    '/api/store/profiles/p1',
                    body={'name': '주일', 'roomId': '../room', 'settings': sample_settings()},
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
                    req('PUT', '/api/store/profiles/p1', body={'name': bad_name, 'roomId': 'room-a', 'settings': sample_settings()})[0],
                    400,
                )
            for ok_name in (' 가 ', '나' * 60):
                self.assertEqual(
                    req('PUT', '/api/store/profiles/p1', body={'name': ok_name, 'roomId': 'room-a', 'settings': sample_settings()})[0],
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
                req('PUT', '/api/store/profiles/p2', body={'name': '금요기도회', 'roomId': 'room-a', 'settings': dirty_settings})[0],
                200,
            )
            disk = json.loads(store_path.read_text(encoding='utf-8'))
            p2 = disk['profiles']['p2']['settings']
            self.assertEqual(sorted(p2.keys()), ['channels', 'mic', 'usb', 'x32'])
            self.assertEqual(p2['x32'], {'ip': '192.168.0.2'})
            self.assertNotIn('level', p2['channels'][0])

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
            self.assertEqual(req('PUT', '/api/store/profiles/p-bad', body={'name': '오류', 'settings': bad_usb})[0], 400)
            bad_ch = sample_settings()
            bad_ch['channels'] = bad_ch['channels'][:10]
            self.assertEqual(req('PUT', '/api/store/profiles/p-bad2', body={'name': '오류', 'settings': bad_ch})[0], 400)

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
            self.assertEqual(req('PUT', '/api/store/profiles/p1', body={'name': '1부', 'roomId': 'room-a', 'settings': sample_settings()})[0], 200)
            self.assertEqual(req('PUT', '/api/store/profiles/p2', body={'name': '2부', 'roomId': 'room-a', 'settings': sample_settings()})[0], 200)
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
