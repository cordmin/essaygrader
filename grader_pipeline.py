"""
Gemini Vision 기반 서술형 채점 파이프라인 엔진
"""

import time
import json
import re
import threading
import logging
from collections import deque
from typing import List, Dict, Any, Optional, Deque

import PIL.Image
import PIL.ImageEnhance
from google import genai
from google.genai import types

from prompts.rubric_prompt import build_grading_prompt

logger = logging.getLogger(__name__)

class DoveGreyGrader:
    def __init__(self, api_keys: Optional[List[str]] = None, model_name: str = 'gemini-3.5-flash-lite',
                 rpm_per_key: int = 15):
        self.api_keys: List[str] = api_keys or []
        self.model_name: str = model_name
        self.rpm_per_key: int = max(1, int(rpm_per_key))
        self._lock = threading.Lock()
        self._key_index = 0
        self._clients: Dict[str, genai.Client] = {}
        self._usage: Dict[str, Deque[float]] = {}   # 키별 최근 60초 요청 시각

        if self.api_keys:
            self.update_keys(self.api_keys)

    def set_rpm_per_key(self, rpm: int) -> None:
        """키 1개당 분당 허용 요청 수 갱신"""
        with self._lock:
            self.rpm_per_key = max(1, int(rpm))

    def update_keys(self, api_keys: List[str]) -> bool:
        """API 키 목록 업데이트 및 클라이언트 풀 갱신 (Thread-safe)"""
        with self._lock:
            self.api_keys = [k.strip() for k in api_keys if k and k.strip()]
            self._key_index = 0
            # 기존 풀에서 삭제된 키 정리 및 신규 키 추가
            new_clients = {}
            for k in self.api_keys:
                if k in self._clients:
                    new_clients[k] = self._clients[k]
                else:
                    try:
                        new_clients[k] = genai.Client(api_key=k)
                    except Exception as e:
                        logger.warning(f"[Grader] API 클라이언트 초기화 실패 (키 앞자리: {k[:6]}...): {e}")
            self._clients = new_clients
            self._usage = {k: self._usage.get(k, deque()) for k in self.api_keys}
            logger.info(f"[Grader] 활성 API 키 풀 업데이트 완료: 총 {len(self.api_keys)}개")
            return True

    def _get_next_client(self) -> Optional[genai.Client]:
        """분당 요청 한도(rpm_per_key)를 지키며 다음 가용 클라이언트 반환 (Thread-safe)

        여유 있는 키가 없으면 가장 먼저 한도가 풀리는 시점까지 대기한다.
        """
        while True:
            with self._lock:
                if not self.api_keys or not self._clients:
                    return None

                now = time.time()
                soonest = None

                # 라운드 로빈 순서대로 한도 여유가 있는 키 탐색
                for offset in range(len(self.api_keys)):
                    key = self.api_keys[(self._key_index + offset) % len(self.api_keys)]
                    calls = self._usage.setdefault(key, deque())

                    while calls and now - calls[0] >= 60:
                        calls.popleft()

                    if len(calls) < self.rpm_per_key:
                        calls.append(now)
                        self._key_index = (self._key_index + offset + 1) % len(self.api_keys)
                        return self._clients.get(key)

                    free_at = calls[0] + 60
                    if soonest is None or free_at < soonest:
                        soonest = free_at

                wait = max(0.05, (soonest or now) - now)

            logger.debug(f"[Grader] 분당 요청 한도 도달, {wait:.1f}초 대기 후 재시도")
            time.sleep(min(wait, 5))

    def _preprocess_image(self, image_path: str) -> PIL.Image.Image:
        """손글씨 OCR 판독률 극대화를 위한 명암비 및 선명도 증폭 전처리"""
        with PIL.Image.open(image_path) as img_file:
            img_file.load()
            img = img_file.copy()

        # 명암비(2.6x) 및 선명도(2.2x) 증폭
        img = PIL.ImageEnhance.Contrast(img).enhance(2.6)
        img = PIL.ImageEnhance.Sharpness(img).enhance(2.2)
        return img

    def run_pipeline(self, image_path: str, rubric: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """단일 답안지 이미지에 대한 AI 서술형 채점 실행"""
        rubric = rubric or {}
        client = self._get_next_client()

        if not client:
            return {
                "score": "보류",
                "reason": "API 키가 설정되지 않았습니다.",
                "ocr_text": "",
                "wrong": [],
                "ambiguous": []
            }

        try:
            img = self._preprocess_image(image_path)
        except Exception as e:
            logger.error(f"[Grader] 이미지 로드 및 전처리 실패 ({image_path}): {e}")
            return {
                "score": "보류",
                "reason": "이미지 로드 및 전처리 실패",
                "ocr_text": "",
                "wrong": [],
                "ambiguous": []
            }

        prompt = build_grading_prompt(rubric)
        max_retries = 3

        for attempt in range(max_retries):
            try:
                response = client.models.generate_content(
                    model=self.model_name,
                    contents=[prompt, img],
                    config=types.GenerateContentConfig(
                        system_instruction="당신은 한국 중·고등학교 서술형 시험 전문 수석 채점관입니다. 교사가 명시한 '채점 기준 및 인정답안'은 모든 평가에서 최우선으로 적용되는 절대 법령입니다. 모범 답안이나 일반 상식보다 교사의 기준과 인정답안을 100% 엄격하게 준수하여 채점하십시오.",
                        temperature=0.0,
                        response_mime_type="application/json"
                    )
                )
                res_text = response.text or ""
                
                # JSON 파싱
                match = re.search(r'\{.*\}', res_text, re.DOTALL)
                if match:
                    res_json = json.loads(match.group(0))
                    raw_score = res_json.get("최종점수", "보류")
                    score_val = "보류" if str(raw_score).strip() == "보류" else int(raw_score or 0)

                    return {
                        "score": score_val,
                        "reason": str(res_json.get("평가분석", "분석 완료")),
                        "ocr_text": str(res_json.get("ocr_text", "판독 불가")).replace('\n', ' ').strip(),
                        "wrong": res_json.get("오답단어", []),
                        "ambiguous": res_json.get("애매한단어", [])
                    }
                else:
                    return {
                        "score": "보류",
                        "reason": "AI 판독 서식 불일치 (수동 검토 요망)",
                        "ocr_text": res_text[:40],
                        "wrong": [],
                        "ambiguous": []
                    }

            except Exception as e:
                err_str = str(e)
                logger.warning(f"[Grader] 채점 시도 실패 ({attempt+1}/{max_retries}): {err_str}")

                # Rate limit(429) 또는 서버 과부하(503) 시 지수 백오프 후 다음 키로 교체
                if "429" in err_str or "503" in err_str or "quota" in err_str.lower():
                    time.sleep(1.5 * (attempt + 1))
                else:
                    time.sleep(0.5)

                client = self._get_next_client()
                if not client:
                    break

        return {
            "score": "보류",
            "reason": "지속적 통신 지연 또는 판독 불가 (수동 채점 요망)",
            "ocr_text": "통신 지연",
            "wrong": [],
            "ambiguous": []
        }