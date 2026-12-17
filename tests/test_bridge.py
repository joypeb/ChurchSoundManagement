import unittest
class BridgeTest(unittest.TestCase):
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
