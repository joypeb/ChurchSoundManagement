from contextlib import closing
import concurrent.futures
import json
import socket
import threading
import unittest
from http.client import HTTPConnection
from unittest.mock import patch

import bridge
import launcher


class LaunchTest(unittest.TestCase):
    def setUp(self):
        self.server = bridge.ThreadingHTTPServer(('127.0.0.1', 0), bridge.Handler)
        self.server.secret = b'x' * 32
        self.server.token = 'test'
        self.origin = 'http://127.0.0.1:%d' % self.server.server_port
        threading.Thread(target=self.server.serve_forever, args=(.02,), daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.clock = patch('bridge.monotonic', return_value=0).start()
        patch('bridge.adapters', return_value={'10.0.0.2': 'Wi-Fi'}).start()
        self.addCleanup(patch.stopall)

    def call(self, path, data=None, cookie='', **headers):
        with closing(HTTPConnection(*self.server.server_address, timeout=2)) as c:
            if cookie:
                headers['Cookie'] = cookie
            if headers.setdefault('Origin', self.origin) is None:
                del headers['Origin']
            c.request('GET' if data is None else 'POST', '/api/' + path,
                      None if data is None else json.dumps(data), headers)
            r = c.getresponse()
            body = r.read()
            return r.status, r.getheader('Set-Cookie', ''), json.loads(body) if r.status == 200 else None

    def link(self):
        return launcher.prove(self.server.secret, self.server.server_port)

    def local(self):
        return self.call('exchange', {'launch': self.link()})[1].split(';')[0]

    def test_boundary(self):
        """SPEC-004-AC39 SPEC-004-AC40 SPEC-004-AC41 SPEC-004-AC42 SPEC-004-AC66 SPEC-004-AC67
        SPEC-004-AC69 SPEC-004-AC70 SPEC-004-AC87 SPEC-004-AC90"""
        for path in ['exchange', 'devices', 'pair', 'revoke', 'shutdown']:
            for origin in ['null', None, 'https://evil.invalid']:
                self.assertEqual(self.call(path, {}, 'sid=x', Origin=origin)[0], 403)
        for host in ['localhost', '127.0.0.1:1', '10.0.0.1:%d' % self.server.server_port]:
            self.assertEqual(self.call('session', Host=host, Origin=None)[0], 403)
        with patch('bridge.audio', return_value={}):
            self.assertEqual(self.call('devices', {}, Origin=None)[0], 401)
            for origin, status in [(None, 200), ('null', 403)]:
                self.assertEqual(self.call('devices', {}, Origin=origin, Authorization='Bearer test')[0], status)
        for path in ['pair','revoke','shutdown']:
            self.assertEqual(self.call(path, {}, Authorization='Bearer test')[0], 403)

    def test_link(self):
        """SPEC-004-AC6 SPEC-004-AC7 SPEC-004-AC8 SPEC-004-AC9 SPEC-004-AC10 SPEC-004-AC50
        SPEC-004-AC51 SPEC-004-AC71 SPEC-004-AC72 SPEC-004-AC73"""
        with self.assertRaises(ValueError):
            launcher.prove(b'wrong', self.server.server_port)
        a, b = self.link(), self.link()
        self.assertEqual(self.call('exchange', {'launch': a})[0], 401)
        with patch.object(bridge.Handler, 'local', False):
            self.assertEqual(self.call('exchange', {'launch': b})[0], 401)
        self.clock.return_value = 119
        with concurrent.futures.ThreadPoolExecutor() as pool:
            statuses = pool.map(lambda _: self.call('exchange', {'launch': b})[0], range(2))
            self.assertEqual(sorted(statuses), [200,401])
        c = self.link()
        self.clock.return_value += 120
        self.assertEqual(self.call('exchange', {'launch': c})[0], 401)

    def test_pair(self):
        """SPEC-004-AC26 SPEC-004-AC27 SPEC-004-AC28 SPEC-004-AC29 SPEC-004-AC30 SPEC-004-AC31
        SPEC-004-AC32 SPEC-004-AC33 SPEC-004-AC34 SPEC-004-AC43 SPEC-004-AC45 SPEC-004-AC46
        SPEC-004-AC52 SPEC-004-AC53 SPEC-004-AC74 SPEC-004-AC75 SPEC-004-AC76 SPEC-004-AC78"""
        local, other = self.local(), self.local()
        def pair(new=False):
            return self.call('pair', {'new':new}, local)[2]
        def submit(code, key='pin'):
            return self.call('exchange', {key:code[key]})
        code = pair()
        self.assertRegex(code['pin'], '^[0-9]{6}$')
        self.assertNotEqual(pair(True)['pin'], code['pin'])
        for i in range(5):
            self.assertEqual(submit({'pin':'x'})[0], 401)
        for key in ['qr','pin'] * 2:
            self.assertEqual(submit(code,key)[0], 401)
        current = pair()
        self.clock.return_value = 299
        self.assertEqual(current, self.call('pair', {}, other)[2])
        remote = submit(current)[1].split(';')[0]
        self.assertTrue(remote)
        self.assertEqual(submit(current,'qr')[0], 401)
        old = pair()
        for i in range(5):
            submit({'qr':'wrong'},'qr')
        self.assertEqual(submit(old)[0], 401)
        expired = pair()
        self.clock.return_value += 300
        self.assertEqual(submit(expired)[0], 401)
        active = pair()
        with concurrent.futures.ThreadPoolExecutor() as pool:
            self.assertEqual(sorted(pool.map(lambda key: submit(active,key)[0], ['qr','pin'])), [200,401])
        self.assertEqual(self.call('session', cookie=remote)[2], 'remote')
        self.assertEqual(self.call('revoke', {}, local)[0], 200)
        self.assertEqual(self.call('devices', {}, remote)[0], 401)
        remote = submit(pair(),'qr')[1].split(';')[0]
        local = self.local()
        with patch('bridge.audio', return_value={}):
            for elapsed, status in [(43199,200),(43200,401)]:
                self.clock.return_value = 599 + elapsed
                for cookie in (local, remote):
                    self.assertEqual(self.call('devices', {}, cookie)[0], status)

    def test_tablet(self):
        """SPEC-004-AC20 SPEC-004-AC64 SPEC-004-AC69 SPEC-004-AC79 SPEC-004-AC86"""
        local = self.local()
        pair = self.call('pair', {}, local)[2]
        with patch.object(bridge.Handler, 'local', False):
            for path in ['/', '/inputs.html','/index.html','/dist/app.js','/app.css']:
                with closing(HTTPConnection(*self.server.server_address)) as c:
                    c.request('GET', path, headers={'Cookie':local,'X-Forwarded-For':'127.0.0.1'})
                    r = c.getresponse()
                    if path == '/' or path.endswith('html'):
                        self.assertIn(b'one-time-code', r.read())
                    else:
                        self.assertEqual(r.status,403)
            cookie = self.call('exchange', {'qr':pair['qr']})[1].split(';')[0]
            self.assertEqual(self.call('session',cookie=cookie)[2],'remote')
            for path in ('pair','revoke','shutdown'):
                self.assertEqual(self.call(path,{},cookie)[0],403)

    def test_streams(self):
        """SPEC-004-AC44 SPEC-004-AC47 SPEC-004-AC85 SPEC-004-AC89"""
        local = self.local()
        def stream(cookie):
            c = HTTPConnection(*self.server.server_address,timeout=.95)
            self.addCleanup(c.close)
            c.request('POST','/api/x32','{"ip":"127.0.0.1"}',{'Origin':self.origin,'Cookie':cookie})
            r = c.getresponse()
            self.assertEqual(json.loads(r.readline()), '연결됨')
            return r
        def remote():
            code = self.call('pair',{},local)[2]
            return self.call('exchange',{'pin':code['pin']})[1].split(';')[0]
        def wait(sock, send):
            while sock.fileno() >= 0:
                threading.Event().wait(.02)
            send([1])
        with patch('bridge.identify',return_value='연결됨'), patch('bridge.meters',side_effect=wait):
            a,b,c = stream(remote()), stream(remote()), stream(local)
            self.call('revoke',{},local)
            self.assertEqual(a.read()+b.read(),b'')
            self.clock.return_value = 43200
            self.assertEqual(c.read(),b'')
            local = self.local()
            d = stream(local)
            self.assertEqual(self.call('shutdown',{},local)[0],200)
            self.assertEqual(d.read(),b'')

    def test_release(self):
        """SPEC-004-AC1 SPEC-004-AC2 SPEC-004-AC3 SPEC-004-AC4 SPEC-004-AC5 SPEC-004-AC58
        SPEC-004-AC59 SPEC-004-AC60 SPEC-004-AC61 SPEC-004-AC68"""
        import tempfile
        import release
        import shutil
        from pathlib import Path
        from subprocess import CompletedProcess
        self.assertFalse(any(p.startswith(('data/', '.venv/', '.git/')) or p.endswith('.key') for p in release.FILES))
        with tempfile.TemporaryDirectory(prefix='예배 음향 ') as temp, patch.object(launcher,'ROOT',Path(temp)):
            root = Path(temp)
            with self.assertRaisesRegex(FileNotFoundError,'배포본'):
                launcher.prepare()
            for name in release.FILES:
                (root/name).parent.mkdir(exist_ok=True)
                shutil.copy(name,root/name)
            guide = (root/'시작 안내.txt').read_text(encoding='utf8')
            for word in ('macOS','Windows','방화벽','Python'):
                self.assertIn(word,guide)
            ok, fail = CompletedProcess([],0),CompletedProcess([],1)
            with patch('launcher.subprocess.run', side_effect=[ok,fail,fail,ok,ok,ok]) as run:
                self.assertTrue(launcher.prepare().is_relative_to(root))
                self.assertIn('ensurepip',run.call_args_list[3].args[0])
                self.assertIn('install',run.call_args_list[4].args[0])
            with patch('launcher.subprocess.run',return_value=ok) as run:
                launcher.prepare()
                self.assertEqual(run.call_count,2)

    def test_conflict(self):
        """SPEC-004-AC7 SPEC-004-AC54 SPEC-004-AC55 SPEC-004-AC56 SPEC-004-AC68"""
        import io
        from contextlib import redirect_stdout
        with patch('launcher.prepare'), patch('launcher.webbrowser.open') as browser, \
             patch('launcher.launch',side_effect=ValueError()), redirect_stdout(io.StringIO()) as out:
            self.assertEqual(launcher.main(),1)
            self.assertIn('8000',out.getvalue())
            with patch('launcher.threading.Thread') as thread:
                self.assertEqual(launcher.main(),1)
                thread.return_value.join.assert_called_once_with(10)
            self.assertIn('10초',out.getvalue())
            browser.assert_not_called()

    def test_restart(self):
        """SPEC-004-AC48 SPEC-004-AC49 실행별 메모리 격리와 저장소 보존"""
        import tempfile
        from pathlib import Path
        from test_bridge import sample_room, sample_settings
        local = self.local()
        code = self.call('pair',{},local)[2]
        remote = self.call('exchange',{'qr':code['qr']})[1].split(';')[0]
        unused = self.call('pair',{},local)[2]
        link = self.link()
        with tempfile.TemporaryDirectory() as tmp, patch('bridge.STORE_PATH',Path(tmp)/'store.json'):
            store = bridge._empty_store()
            store['rooms']['a'] = dict(id='a',room=sample_room())
            store['profiles']['b'] = dict(id='b',name='예배',roomId='a',settings=sample_settings(),soundGoal=bridge.default_sound_goal())
            store['state'].update(lastRoomId='a',lastProfileId='b')
            bridge.save_store(store)
            self.call('shutdown',{},local)
            self.setUp()
            for cookie in [local,remote]:
                self.assertEqual(self.call('store',cookie=cookie)[0],401)
            for data in [{'launch':link},{'qr':unused['qr']},{'pin':unused['pin']}]:
                self.assertEqual(self.call('exchange',data)[0],401)
            self.assertEqual(self.call('store',cookie=self.local())[2],store)

    def test_tls(self):
        """SPEC-004-AC91 HTTPS 기동부터 자동 인증, 장치·저장소 조회, 종료까지 확인한다."""
        import ssl
        import shutil
        import tempfile
        import subprocess
        from pathlib import Path
        from http.client import HTTPSConnection
        from urllib.parse import urlsplit, parse_qs
        from queue import Queue
        if not shutil.which('openssl'):
            self.skipTest('테스트 인증서 생성에 openssl 필요')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            cert, key = root/'cert.pem', root/'key.pem'
            from network import adapters
            private = next(iter(adapters()), None)
            addresses = {'10.0.0.2':'유선 LAN'}
            if private:
                addresses[private] = 'Wi-Fi'
            names = 'IP:127.0.0.1,DNS:localhost' + (f',IP:{private}' if private else '')
            config = root/'openssl.cnf'
            config.write_text('[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n'
                              f'[ext]\nsubjectAltName={names}\nbasicConstraints=critical,CA:TRUE\n')
            subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1',
                            '-config',config,'-subj','/CN=localhost','-out',cert,'-keyout',key],
                           check=True,capture_output=True)
            tls = ssl.create_default_context(cafile=str(cert))
            for host in ['localhost', '0.0.0.0'] + ([private] if private else []):
                opened = Queue()
                with self.subTest(host=host), patch('bridge.webbrowser.open', side_effect=lambda url: opened.put(url) or True), \
                     patch('bridge.adapters',return_value=addresses), patch('bridge.audio',return_value={}), \
                     patch('bridge.STORE_PATH',root/'store.json'):
                    thread = threading.Thread(target=bridge.main, args=([host,cert,key],0), daemon=True)
                    thread.start()
                    url = urlsplit(opened.get(timeout=3))
                    self.assertEqual(url.scheme, 'https')
                    self.assertEqual(url.hostname, 'localhost' if host == 'localhost' else '127.0.0.1')
                    link = parse_qs(url.fragment)['launch'][0]
                    headers = {'Origin':'https://' + url.netloc}

                    def request(path, data=None, address=url.hostname):
                        actual = headers if address == url.hostname else {'Origin':f'https://{address}:{url.port}'}
                        with closing(HTTPSConnection(address,url.port,context=tls,timeout=3)) as c:
                            c.request('GET' if data is None else 'POST','/api/'+path,
                                      None if data is None else json.dumps(data),actual)
                            r = c.getresponse()
                            return r.status, r.getheader('Set-Cookie',''), r.read()
                    if host == private:
                        self.assertEqual(request('exchange',{'launch':link},private)[0],401)
                    status, cookie, body = request('exchange',{'launch':link})
                    self.assertEqual((status,json.loads(body)),(200,'local'))
                    for flag in ['Secure','HttpOnly','SameSite=Strict','Path=/']:
                        self.assertIn(flag,cookie)
                    self.assertEqual(request('exchange',{'launch':link})[0],401)
                    headers['Cookie'] = cookie.split(';')[0]
                    self.assertEqual(json.loads(request('session')[2]),'local')
                    self.assertEqual(request('devices',{})[0],200)
                    self.assertEqual(request('store')[0],200)
                    # SPEC-004-AC21 SPEC-004-AC22 SPEC-004-AC23 연결 가능한 주소에서만 교환한다.
                    code = json.loads(request('pair',{})[2])
                    self.assertEqual(code['addresses'], addresses)
                    if host == 'localhost':
                        self.assertNotIn('pin',code)
                        self.assertNotIn('qr',code)
                    elif host == private:
                        self.assertEqual(code['bound'], private)
                        result = request('exchange',{'pin':code['pin']},code['bound'])
                        self.assertEqual(json.loads(result[2]),'remote')
                    else:
                        self.assertIsNone(code['bound'])
                        self.assertIn('qr',code)
                    self.assertEqual(request('shutdown',{})[0],200)
                    thread.join(2)
                    self.assertFalse(thread.is_alive())


class AdapterTest(unittest.TestCase):
    def test_address_check(self):
        """SPEC-004-AC22 SPEC-004-AC87 주소 검증은 이름 조회 없이 매번 현재 주소를 읽는다."""
        import network
        import subprocess
        rows = [('10.0.0.1', 'en0')]
        with patch('network.sys.platform', 'darwin'), patch('network.unix_addresses', return_value=rows), \
             patch('network.subprocess.run') as run:
            self.assertEqual(network.adapters(), {'10.0.0.1':'en0'})
            rows[0] = ('10.0.0.2','en0')
            self.assertEqual(network.adapters(), {'10.0.0.2':'en0'})
            run.assert_not_called()
            run.return_value.stdout = 'Hardware Port: Wi-Fi\nDevice: en0\n'
            self.assertEqual(network.adapters(names=True), {'10.0.0.2':'Wi-Fi'})
            self.assertGreater(run.call_args.kwargs['timeout'], 0)
            for failure in (OSError(), subprocess.TimeoutExpired('networksetup', 1)):
                run.side_effect = failure
                self.assertEqual(network.adapters(names=True), {'10.0.0.2':'en0'})
