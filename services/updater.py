"""
새 버전 확인과 설치 (홈페이지판 전용)

스토어판은 Microsoft Store가 업데이트하므로 아무 일도 하지 않는다.
홈페이지판은 scripts/build_setup.ps1 이 update_repo.txt('계정/저장소')를 프로그램 안에 넣어 구분한다.
"""

import ctypes
import logging
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
from typing import Any, Dict, List

from version import APP_VERSION

logger = logging.getLogger(__name__)

GITHUB = 'https://github.com'
SETUP_ASSET = 'EssayGraderSetup.exe'   # installer.iss 의 OutputBaseFilename 과 같아야 한다
SAFE_TAG = re.compile(r'v?\d+(\.\d+){1,3}')


def update_repo() -> str:
    path = os.path.join(getattr(sys, '_MEIPASS', ''), 'update_repo.txt')
    if not getattr(sys, 'frozen', False) or not os.path.exists(path):
        return ''
    with open(path, encoding='utf-8-sig') as f:
        return f.read().strip()


def _numbers(version: str) -> List[int]:
    return [int(n) for n in version.lstrip('v').split('.')]


def is_store() -> bool:
    return getattr(sys, 'frozen', False) and not update_repo()


def release_notes(text: str, tag: str) -> List[str]:
    """RELEASE_NOTES.md 에서 그 버전(## v3.0.2) 아래의 '- ' 줄만 꺼낸다."""
    notes, inside = [], False
    for line in text.splitlines():
        if line.startswith('## '):
            inside = line[3:].strip() == tag
        elif inside and line.startswith('- '):
            notes.append(line[2:].strip())
    return notes


def fetch_notes(repo: str, tag: str) -> List[str]:
    """그 버전의 RELEASE_NOTES.md 를 읽는다. 못 읽으면 내역 없이 묻는다."""
    try:
        with urllib.request.urlopen(f'https://raw.githubusercontent.com/{repo}/{tag}/RELEASE_NOTES.md', timeout=5) as r:
            return release_notes(r.read().decode('utf-8'), tag)
    except Exception as e:
        logger.warning(f"[업데이트] 내역 확인 실패: {e}")
        return []


def check_update() -> Dict[str, Any]:
    """releases/latest 는 최신 버전 쪽으로 넘어간다. API를 안 써서 학교처럼 여럿이 한 주소를 써도 안 막힌다."""
    repo = update_repo()
    if not repo:
        return {'available': False, 'status': 'store' if is_store() else 'development'}
    try:
        with urllib.request.urlopen(f'{GITHUB}/{repo}/releases/latest', timeout=5) as r:
            tag = r.geturl().rstrip('/').rsplit('/', 1)[-1]
        if not SAFE_TAG.fullmatch(tag):
            raise ValueError(f"버전 이름이 이상합니다: {tag}")
        if _numbers(tag) <= _numbers(APP_VERSION):
            return {'available': False, 'status': 'latest', 'version': tag}
        return {'available': True, 'version': tag, 'current': f'v{APP_VERSION}', 'notes': fetch_notes(repo, tag)}
    except Exception as e:   # 인터넷이 없거나 아직 배포한 적이 없음
        logger.warning(f"[업데이트] 확인 실패: {e}")
        return {'available': False, 'status': 'error'}


def install_update(tag: str) -> None:
    """설치 파일을 받아 실행한다. 부른 쪽이 창을 닫으면 설치가 진행되고, 끝나면 설치 파일이 프로그램을 다시 켠다.
    설치하는 동안의 안내 창은 installer.iss 가 scripts/update-progress.ps1 로 띄운다."""
    repo = update_repo()
    if not repo or not SAFE_TAG.fullmatch(tag or ''):
        raise ValueError("업데이트할 수 없는 상태입니다.")
    path = os.path.join(tempfile.mkdtemp(prefix='essay_grader_setup_'), SETUP_ASSET)
    # 연결이 끊기면 멈춰 있지 않고 다시 시도할 수 있게 시간 제한을 둔다
    with urllib.request.urlopen(f'{GITHUB}/{repo}/releases/download/{tag}/{SETUP_ASSET}', timeout=30) as r, open(path, 'wb') as f:
        shutil.copyfileobj(r, f)

    # 지금 프로그램이 쓰던 부품 위치가 설치 파일과 새 프로그램에 섞여 들어가지 않게 한다
    ctypes.windll.kernel32.SetDllDirectoryW(None)
    subprocess.Popen([path, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'],
                     env={**os.environ, 'PYINSTALLER_RESET_ENVIRONMENT': '1'},
                     creationflags=subprocess.DETACHED_PROCESS)
