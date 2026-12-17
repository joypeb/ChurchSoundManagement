import json
import socket
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

import bridge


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
                                 TimeoutError()]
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
        """SPEC-002-AC6 SPEC-002-AC7 SPEC-002-AC8 SPEC-002-AC29 SPEC-002-AC39"""
        from unittest.mock import MagicMock
        from audio_probe import probe
        sd = MagicMock()
        sd.query_devices.return_value = [dict(name='USB', hostapi=0, max_input_channels=2)]
        sd.query_hostapis.return_value = dict(name='Core Audio')
        sd.PortAudioError = RuntimeError
        target = dict(device='Core Audio · USB', left=1, right=2)
        def stream(**kwargs):
            kwargs['callback'](bytes(8), 1, None, type('Status', (), {'input_underflow':False}))
            return MagicMock()
        sd.RawInputStream.side_effect = stream
        self.assertEqual(probe(sd, 'usb', target), '수신 중')
        for right in [0,1,1.5,3]:
            self.assertEqual(probe(sd, 'usb', dict(target,right=right)), '입력 오류')
        for error, status in [(PermissionError(), '권한 거부'), (RuntimeError('busy'), '장치 점유'),
                              (RuntimeError(), '장치 열기 실패')]:
            sd.RawInputStream.side_effect = error
            self.assertEqual(probe(sd, 'usb', target), status)
        sd.RawInputStream.side_effect = None
        with patch('audio_probe.Event.wait', return_value=False):
            self.assertEqual(probe(sd, 'usb', target), '3초간 데이터 없음')
