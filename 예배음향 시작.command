#!/bin/sh
cd "$(dirname "$0")" || exit 1
export PYTHONUTF8=1
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3,9))' 2>/dev/null; then
  echo 'Python 3.9 이상을 설치한 뒤 다시 실행하세요.'
elif [ ! -f launcher.py ]; then
  echo '실행 파일이 없습니다. data 폴더를 보존하고 새 배포본으로 교체하세요.'
elif python3 -B launcher.py; then
  exit 0
fi
echo 'Enter 키를 누르면 닫힙니다.'
read -r unused
exit 1
