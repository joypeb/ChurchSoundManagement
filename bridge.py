import ipaddress
import json
import math
import secrets
import ssl
import socket
import struct
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from time import monotonic

PORT = 10023


def osc(*fields):
    return b''.join(s.encode() + bytes(4 - len(s.encode()) % 4) for s in fields)


def identify(sock, ip, timeout=3):
    end = monotonic() + timeout
    sock.connect((ip, PORT))
    sock.send(osc('/xinfo'))
    prefix = osc('/xinfo', ',ssss')
    while monotonic() < end:
        sock.settimeout(max(.001, end - monotonic()))
        try:
            packet = sock.recv(1024)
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


def levels(packet):
    prefix = osc('/meters/1', ',b') + struct.pack('>I', 388) + struct.pack('<I', 96)
    if len(packet) == len(prefix) + 384 and packet.startswith(prefix):
        return [round(20 * math.log10(x), 1) if x > 0 and math.isfinite(x)
                else '−∞' if x == 0 else None
                for x in struct.unpack_from('<32f', packet, len(prefix))]


def meters(sock, send):
    sock.settimeout(3)
    refresh = display = 0
    while True:
        now = monotonic()
        if now >= refresh:
            sock.send(osc('/meters', ',s', '/meters/1'))
            refresh = now + 8
        packet = sock.recv(2048)
        if now >= display and (values := levels(packet)):
            send(values)
            display = now + .1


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


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def do_GET(self):
        path = self.path
        if path == '/':
            path = '/index.html'
        if path not in ('/inputs.html', '/index.html', '/dist/inputs.js', '/dist/editor.js', '/dist/model.js'):
            return self.send_error(404)
        try:
            content = Path(__file__).parent.joinpath(path[1:]).read_bytes()
        except FileNotFoundError:
            return self.send_error(404)
        except OSError:
            return self.send_error(500)
        self.send_response(200)
        self.send_header('Content-Type', 'text/javascript' if path.endswith('.js') else 'text/html; charset=utf-8')
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        if not secrets.compare_digest(self.headers.get('Authorization','').encode(), b'Bearer '+self.server.token.encode()):
            return self.send_error(401)
        kind = self.path.removeprefix('/api/')
        if kind not in ('devices','usb','mic','x32'):
            return self.send_error(403)
        try:
            n = int(self.headers.get('Content-Length','0'))
            if not 0 < n <= 4096:
                raise ValueError
            target = json.loads(self.rfile.read(n))
            if not isinstance(target, dict):
                raise ValueError
            if kind == 'x32':
                ip = str(ipaddress.IPv4Address(target['ip']))
                if ip != target['ip'] or len(target) != 1:
                    raise ValueError
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        self.send_response(200)
        self.send_header('Content-Type','application/x-ndjson')
        self.send_header('Cache-Control','no-store')
        self.end_headers()

        def send(value):
            self.wfile.write(json.dumps(value).encode()+b'\n')

        try:
            if kind != 'x32':
                send(audio(kind, target))
                return
            with socket.socket(type=socket.SOCK_DGRAM) as sock:
                try:
                    status = identify(sock, ip)
                except OSError:
                    status = '응답 없음'
                send(status)
                if status == '연결됨':
                    meters(sock, send)
        except OSError:
            return


if __name__ == '__main__':
    if len(sys.argv) == 1:
        server = ThreadingHTTPServer(('127.0.0.1', 8000), Handler)
        url = 'http://127.0.0.1:8000/'
    else:
        host, cert, key = sys.argv[1:]
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        server = ThreadingHTTPServer((host, 8000), Handler)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        url = f'https://{host}:8000/'
    server.token = secrets.token_urlsafe(24)
    print(url, '운영자 인증 코드', server.token, flush=True)
    server.serve_forever()
