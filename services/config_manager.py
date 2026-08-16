"""
설정 및 자동저장 데이터 영속성 관리 서비스 (Atomic File I/O 지원)
"""

import os
import json
import logging
import tempfile
from typing import Dict, Any

logger = logging.getLogger(__name__)

DEFAULT_CONFIG: Dict[str, Any] = {
    "api_keys": [],
    "current_model": "gemini-3.1-flash-lite",
    "custom_models": [
        "gemini-3.1-flash-lite",
        "gemini-2.5-flash",
        "gemini-2.5-pro",
        "gemini-1.5-flash",
        "gemini-1.5-pro"
    ]
}

def atomic_write_json(file_path: str, data: Any) -> bool:
    """임시 파일을 생성하고 원자적(atomic)으로 교체하여 파일 손상 방지"""
    target_dir = os.path.dirname(os.path.abspath(file_path))
    os.makedirs(target_dir, exist_ok=True)
    
    tmp_file = None
    try:
        with tempfile.NamedTemporaryFile('w', dir=target_dir, delete=False, encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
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
                # 누락된 키 기본값 보정
                for k, v in DEFAULT_CONFIG.items():
                    if k not in data:
                        data[k] = v
                return data
        except Exception as e:
            logger.warning(f"[ConfigManager] config.json 로드 실패, 기본값 복원: {e}")
            return DEFAULT_CONFIG.copy()

    def save_config(self, data: Dict[str, Any]) -> bool:
        """config.json 안전 저장"""
        return atomic_write_json(self.config_path, data)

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
