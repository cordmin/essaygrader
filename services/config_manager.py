"""
설정 및 자동저장 데이터 영속성 관리 서비스 (Atomic File I/O 지원)
"""

import os
import json
import logging
import re
import shutil
import sys
import tempfile
from typing import Dict, Any

logger = logging.getLogger(__name__)

DEFAULT_CONFIG: Dict[str, Any] = {
    "ai_provider": "antigravity",   # codex | claude | antigravity
    "ai_models": {"codex": "gpt-6.1-terra", "claude": "sonnet", "antigravity": "gemini-helium"},
    "ai_effort": "medium",          # 추론 정도: low | medium | high | xhigh
    "ui": {}    # 화면 설정: 사용 안내 숨기기, 답안 전송 동의, 창 크기, 답안 하나씩 보기
}


def prepare_data_dir(app_dir: str) -> str:
    """설정·자동 저장·답안지를 두는 폴더. 스토어판은 프로그램 폴더에 쓸 수 없어 사용자 폴더를 쓴다."""
    data_dir = os.environ.get('GRADER_DATA_DIR') or (
        os.path.join(os.environ['APPDATA'], '서논술형채점') if getattr(sys, 'frozen', False)
        else os.path.join(app_dir, '.local'))
    if not os.path.exists(os.path.join(data_dir, 'config.json')):
        # 처음 한 번만: 예전 판이 프로그램 옆에 두던 자료를 복사해 온다 (원래 파일은 그대로 둔다)
        os.makedirs(data_dir, exist_ok=True)
        for old, new in (('temp_autosave.json', 'temp_autosave.json'), ('static/uploads', 'uploads'),
                         ('config.json', 'config.json')):
            src, dst = os.path.join(app_dir, old), os.path.join(data_dir, new)
            if os.path.isdir(src):
                shutil.copytree(src, dst, dirs_exist_ok=True)
            elif os.path.exists(src):
                shutil.copy2(src, dst)
    return data_dir


def atomic_write_json(file_path: str, data: Any) -> bool:
    """임시 파일을 생성하고 원자적(atomic)으로 교체하여 파일 손상 방지"""
    target_dir = os.path.dirname(os.path.abspath(file_path))
    os.makedirs(target_dir, exist_ok=True)
    
    tmp_file = None
    try:
        with tempfile.NamedTemporaryFile('w', dir=target_dir, delete=False, encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
            tmp_file = f.name
        
        os.replace(tmp_file, file_path)
        return True
    except Exception as e:
        logger.error(f"[ConfigManager] 원자적 파일 저장 실패 ({file_path}): {e}")
        if tmp_file and os.path.exists(tmp_file):
            try:
                os.remove(tmp_file)
            except Exception:
                pass
        return False

class ConfigManager:
    def __init__(self, config_path: str, autosave_path: str):
        self.config_path = config_path
        self.autosave_path = autosave_path

    def load_config(self) -> Dict[str, Any]:
        """config.json 안전 로드"""
        if not os.path.exists(self.config_path):
            self.save_config(DEFAULT_CONFIG)
            return DEFAULT_CONFIG.copy()
        try:
            with open(self.config_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            # 지금 쓰는 설정만 남긴다. 예전 판이 저장한 API 키는 여기서 버리고 파일에서도 지운다.
            config = {k: data.get(k, v) for k, v in DEFAULT_CONFIG.items()}
            config['ai_models'] = {k: config['ai_models'].get(k, v) for k, v in DEFAULT_CONFIG['ai_models'].items()}   # 새로 생긴 AI는 기본 모델로, 없앤 AI는 버린다
            # 예전 설정은 모델 이름 끝에 추론 정도가 붙어 있다 (gemini-helium-low)
            config['ai_models']['antigravity'] = re.sub(r'-(low|medium|high|xhigh)$', '', config['ai_models']['antigravity'])
            if config['ai_provider'] not in DEFAULT_CONFIG['ai_models']:
                config['ai_provider'] = DEFAULT_CONFIG['ai_provider']
            if config != data:
                self.save_config(config)
            return config
        except Exception as e:
            logger.warning(f"[ConfigManager] config.json 로드 실패, 기본값 복원: {e}")
            return DEFAULT_CONFIG.copy()

    def save_config(self, data: Dict[str, Any]) -> bool:
        """config.json 안전 저장"""
        return atomic_write_json(self.config_path, data)

    def save_ui(self, values: Dict[str, Any]) -> bool:
        """화면 설정 몇 개만 바꿔 저장"""
        config = self.load_config()
        config['ui'] = {**config['ui'], **values}
        return self.save_config(config)

    def load_autosave(self) -> Dict[str, Any]:
        """temp_autosave.json 안전 로드"""
        if not os.path.exists(self.autosave_path):
            return {}
        try:
            with open(self.autosave_path, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            logger.warning(f"[ConfigManager] temp_autosave.json 로드 실패: {e}")
            return {}

    def save_autosave(self, data: Dict[str, Any]) -> bool:
        """temp_autosave.json 안전 저장"""
        return atomic_write_json(self.autosave_path, data)
