from google import genai
from google.genai import types
import PIL.Image
import PIL.ImageEnhance
import json, re, itertools, time, os

class DoveGreyGrader:
    def __init__(self, api_keys=None, model_name='gemini-3.1-flash-lite'):
        self.api_keys = api_keys or []
        self.api_key_cycle = None
        self.current_key = None
        self.client = None
        self.model_name = model_name
        
        if self.api_keys:
            self.update_keys(self.api_keys)

    def update_keys(self, api_keys):
        if not api_keys:
            self.api_keys = []
            self.api_key_cycle = None
            self.current_key = None
            self.client = None
            return True
        self.api_keys = api_keys
        self.api_key_cycle = itertools.cycle(self.api_keys)
        self.current_key = next(self.api_key_cycle)
        self.client = genai.Client(api_key=self.current_key)
        return True

    def run_pipeline(self, image_path, rubric=None):
        if rubric is None: rubric = {}
        
        # 🌟 핵심 추가 로직: 키가 2개 이상일 경우 매번 호출마다 다음 키로 분산 교체 (라운드 로빈)
        if self.api_keys and len(self.api_keys) > 1:
            self.current_key = next(self.api_key_cycle)
            self.client = genai.Client(api_key=self.current_key)
            print(f"[정보] 트래픽 분산을 위해 API 키를 교체하여 채점을 시도합니다.")

        if not self.client:
            return {"score": "보류", "reason": "API 키가 설정되지 않았습니다. [5. 프로그램 설정] 탭에서 키를 입력하세요.", "ocr_text": "", "wrong": [], "ambiguous": []}

        try:
            with PIL.Image.open(image_path) as img_file:
                img_file.load()
                img = img_file.copy()
                
            # 이미지 전처리 (명암비, 선명도 극대화)
            contrast_enhancer = PIL.ImageEnhance.Contrast(img)
            img = contrast_enhancer.enhance(2.6)
            sharpness_enhancer = PIL.ImageEnhance.Sharpness(img)
            img = sharpness_enhancer.enhance(2.2)
            
        except Exception as e:
            return {"score": "보류", "reason": "이미지 로드 및 전처리 실패", "ocr_text": "", "wrong": [], "ambiguous": []}

        max_retries = 3
        for attempt in range(max_retries):
            try:
                keywords_text = ""
                for kw in rubric.get('keywords', []):
                    if kw.get('word'):
                        keywords_text += f"- '{kw['word']}' 포함 시 {kw['point']}점 반영\n"

                prompt = f"""당신은 한국의 중,고등학교 서술형시험 답안 채점관입니다. 이미지를 판독해 JSON으로 답하세요.

[시스템 절대 지침]
🚨 [치명적 경고 - 백지 최우선 판별]
1. 가장 먼저 이미지에 학생이 직접 연필이나 펜으로 쓴 '손글씨'가 존재하는지 확인하십시오. (스캔 시 발생한 종이 질감, 그림자, 먼지 등은 글씨가 아닙니다)
2. 답안 영역으로 지정된 곳에 손글씨가 없는 빈칸(백지)일 때, 채점 기준 설정 탭에서 설정한 '모범 답안'이나 '채점 기준 및 인정답안' 을 기반하여 문장을 유추하거나, AI가 자의적으로 문장을 지어내는 행위를 금지합니다.
3. 백지로 판단될 경우 무조건 "ocr_text": "백지", "최종점수": 0, "평가분석": "백지 답안" 으로만 확정하여 출력하십시오.

🚨 [취소선 및 수정 흔적 방어 지침]
학생이 글씨 위에 두 줄 취소선을 긋거나 까맣게 덧칠하여 수정한 흔적이 명백히 존재한다면, 지워진 내용은 문장 해석 요소에서 완벽히 배제하고 절대 'ocr_text'에 포함하지 마십시오. 단, 취소선 여부가 흐리거나 애매하여 교사의 육안 재판독이 필요한 상태라면 'ocr_text'에는 일단 노출하되 반드시 해당 단어/어구를 '애매한단어' 배열에 포함시키십시오.

🚨 [과학 교과 평가 지침]
중등 과학 서술 특성을 반영하십시오. 정량적 수치가 도출되는 문제의 경우, 루브릭 지침상 기재 조건이 정의되어 있다면 단위(g, N, m/s², ºC 등)의 누락 및 오기를 엄밀하게 체크하여 감점 요소를 정밀 반영하십시오. 과학적 오개념이나 어설픈 과학 용어 혼용 서술은 감점 처리하고 그 요인을 '평가분석'에 기록하십시오.

[필수] 반드시 아래 JSON 형식만 출력 (평가분석은 20자 이내):
{{
  "ocr_text": "추출내용", "평가분석": "사유", "오답단어": [], "애매한단어": [], "최종점수": 10
}}

[문항 데이터]
질문: {rubric.get('question')}
만점: {rubric.get('max_score')}
모범 답안: {rubric.get('model')}
키워드 조건: {keywords_text}

[교사 설정: 문항별 채점 유의사항]
{rubric.get('rules')}
"""
                response = self.client.models.generate_content(
                    model=self.model_name,
                    contents=[prompt, img],
                    config=types.GenerateContentConfig(temperature=0.0)
                )
                res_text = response.text
                match = re.search(r'\{.*\}', res_text, re.DOTALL)
                if match:
                    res_json = json.loads(match.group(0))
                    return {
                        "score": (res_json.get("최종점수", "보류") if str(res_json.get("최종점수")).strip() == "보류" else int(res_json.get("최종점수", 0))),
                        "reason": str(res_json.get("평가분석", "분석 완료")),
                        "ocr_text": str(res_json.get("ocr_text", "판독 불가")).replace('\n', ' '),
                        "wrong": res_json.get("오답단어", []),
                        "ambiguous": res_json.get("애매한단어", [])
                    }
                else:
                    return {"score": "보류", "reason": "AI가 판독을 포기함 (수동채점 요망)", "ocr_text": res_text[:30], "wrong": [], "ambiguous": []}

            except Exception as e:
                error_msg = str(e).lower()
                print(f"[경고] API 통신 또는 판독 에러 발생: {error_msg} ({attempt+1}/{max_retries}). 탄창 교체 및 5초 대기...")
                time.sleep(5)
                # 에러가 났을 때도 다음 키로 확실히 교체해 줍니다.
                if self.api_keys and len(self.api_keys) > 1:
                    self.current_key = next(self.api_key_cycle)
                    self.client = genai.Client(api_key=self.current_key)
                continue

        return {"score": "보류", "reason": "지속적 통신 장애 (수동채점 요망)", "ocr_text": "통신 장애", "wrong": [], "ambiguous": []}