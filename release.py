from zipfile import ZipFile, ZIP_DEFLATED
from bridge import STATIC_FILES

FILES = {'예배음향 시작.command', '예배음향 시작.bat', '시작 안내.txt',
         'launcher.py', 'bridge.py', 'live.py', 'routing.py', 'calibration.py', 'dsp.py', 'network.py', 'audio_probe.py', 'requirements.txt', 'pair.html'}
FILES.update(path for path, mime in STATIC_FILES.values())

if __name__ == '__main__':
    with ZipFile('dist/예배음향.zip', 'w', ZIP_DEFLATED) as archive:
        for path in sorted(FILES):
            archive.write(path)
