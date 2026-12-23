from contextlib import closing
import hmac
import json
import os
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from http.client import HTTPConnection, HTTPException
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WINDOWS = os.name == 'nt'
BASE = Path(os.environ['LOCALAPPDATA']) if WINDOWS else Path.home() / 'Library/Application Support'
SECRET = BASE / 'church-sound-management' / 'run.key'
MISSING = '필수 파일이 없습니다. data 폴더를 보존하고 새 배포본으로 교체하세요.'
CONFLICT = '8000번 포트의 연동 프로그램을 확인할 수 없습니다. 사용 중인 프로그램을 확인하고 다시 실행하세요.'


def protect(path, create=False):
    if path.is_symlink():
        raise PermissionError(path)
    if WINDOWS:
        script = """
        $ErrorActionPreference='Stop'
        $p=$env:CHECK_PATH
        $me=[Security.Principal.WindowsIdentity]::GetCurrent().User
        $a=Get-Acl -LiteralPath $p
        if ($a.GetOwner([Security.Principal.SecurityIdentifier]) -ne $me) {exit 1}
        if ($env:INIT_ACL -eq '1') {
          $a.SetAccessRuleProtection($true,$false)
          foreach ($rule in $a.Access) {$a.RemoveAccessRuleAll($rule)}
          $a.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
          Set-Acl -LiteralPath $p -AclObject $a
          $a=Get-Acl -LiteralPath $p
        }
        $rules=$a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])
        if (!$rules.Count -or ($rules | Where-Object {$_.IdentityReference -ne $me})) {exit 1}
        """
        subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',script],
                       env=dict(os.environ, CHECK_PATH=str(path), INIT_ACL=str(int(create))), check=True, timeout=5)
    else:
        mode = 0o700 if path.is_dir() else 0o600
        if path.stat().st_uid != os.getuid():
            raise PermissionError(path)
        if create:
            path.chmod(mode)
        if path.stat().st_mode & 0o777 != mode:
            raise PermissionError(path)


def publish():
    SECRET.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    protect(SECRET.parent, True)
    key = secrets.token_bytes(32)
    with tempfile.NamedTemporaryFile(dir=SECRET.parent, delete=False) as f:
        f.write(key)
    temp = Path(f.name)
    try:
        protect(temp)
        temp.replace(SECRET)
    finally:
        temp.unlink(missing_ok=True)
    return key


def proof(key, role, client, server):
    return hmac.digest(key, f'{role}:{client}:{server}'.encode(), 'sha256').hex()


def prove(key, port=8000):
    with closing(HTTPConnection('127.0.0.1', port, timeout=10)) as conn:
        def request(value):
            conn.request('PROVE', '/', value)
            response = conn.getresponse()
            if response.status != 200 or response.will_close:
                raise ValueError(CONFLICT)
            return json.loads(response.read(1024))
        nonce = secrets.token_hex(32)
        reply = request(nonce)
        server = reply['nonce']
        if not hmac.compare_digest(reply['proof'], proof(key, 'bridge', nonce, server)):
            raise ValueError(CONFLICT)
        link = request(proof(key, 'launcher', nonce, server))['launch']
        if not isinstance(link, str) or not link.isascii() or len(link) != 43:
            raise ValueError(CONFLICT)
        return link


def prepare():
    from bridge import STATIC_FILES
    if not (ROOT/'dist').exists() and (ROOT/'package.json').exists() and (ROOT/'src').is_dir():
        subprocess.run([shutil.which('npm') or 'npm', 'run', 'build'], check=True)
    for name in [p for p, _ in STATIC_FILES.values()] + ['pair.html', 'audio_probe.py', 'dsp.py', 'live.py', 'routing.py', 'calibration.py', 'requirements.txt']:
        if not (ROOT/name).is_file() or not (ROOT/name).stat().st_size:
            raise FileNotFoundError(MISSING)
    python = ROOT/'.venv'/('Scripts/python.exe' if WINDOWS else 'bin/python')
    def works(*args):
        try:
            return subprocess.run([python,*args], capture_output=True).returncode == 0
        except OSError:
            return False
    print('오디오 기능을 확인합니다.', flush=True)
    if not works('-c', 'import sys; sys.exit(sys.version_info < (3,9) or sys.prefix == sys.base_prefix)'):
        subprocess.run([sys.executable,'-m','venv','.venv'], check=True)
    check = 'import sounddevice as sd,sys; sys.exit(sd.__version__ != "0.5.6")'
    if not works('-c', check):
        print('오디오 기능 설치 중입니다. 인터넷 연결을 유지하세요.', flush=True)
        if not works('-m','pip','--version'):
            subprocess.run([python,'-m','ensurepip'], check=True)
        subprocess.run([python,'-m','pip','install','--force-reinstall','-r','requirements.txt'], check=True)
        subprocess.run([python,'-c',check], check=True)
    return python


def launch(python):
    process = None
    try:
        socket.create_connection(('127.0.0.1',8000), timeout=1).close()
    except ConnectionRefusedError:
        started = time.time_ns()
        process = subprocess.Popen([python,'-B','bridge.py'], stdin=subprocess.DEVNULL,
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=not WINDOWS,
                                   creationflags=0x00000008 if WINDOWS else 0)
    # 새 프로세스가 포트를 확보한 뒤 잔여 키를 교체할 때까지 기다린다.
    while not SECRET.is_file() or (process and SECRET.stat().st_mtime_ns < started):
        if process is None or process.poll() is not None:
            raise ValueError(CONFLICT)
        time.sleep(.05)
    protect(SECRET.parent)
    protect(SECRET)
    while True:
        try:
            return prove(SECRET.read_bytes())
        except ConnectionRefusedError:
            if process is None or process.poll() is not None:
                raise ValueError(CONFLICT)
            time.sleep(.05)


def main():
    os.chdir(ROOT)
    try:
        python = prepare()
    except (ImportError, FileNotFoundError):
        print(MISSING)
        return 1
    except (OSError, subprocess.SubprocessError) as e:
        print('오디오 준비 실패. 인터넷 연결과 폴더 쓰기 권한을 확인한 뒤 다시 실행하세요.', e)
        return 1
    result = []
    def start():
        try:
            result.append(launch(python))
        except (OSError, HTTPException, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            result.append(None)
    thread = threading.Thread(target=start, daemon=True)
    thread.start()
    thread.join(10)
    if not result:
        print('10초가 지나 대기를 중단했습니다. 예배음향 시작을 다시 실행하세요.')
        return 1
    if not result[0]:
        print(CONFLICT, '사용자 전용 폴더 권한도 확인하세요.')
        return 1
    if not webbrowser.open('http://127.0.0.1:8000/#launch=' + result[0]):
        print('기본 브라우저 설정을 확인하고 다시 실행하세요.')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
