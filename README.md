<div align="center">

<img src="assets/banner.png" alt="중·고등학교 서논술형 채점" width="560">

# 서논술형 채점

**답안지 쌓아 놓고 야근하던 날은 이제 끝**<br>
손글씨 답안을 AI가 읽고 점수와 근거까지 달아 주는 서논술형 채점 프로그램

[![최신 버전](https://img.shields.io/github/v/release/cordmin/essaygrader?label=%EC%B5%9C%EC%8B%A0%20%EB%B2%84%EC%A0%84&style=flat-square&color=1f2328&labelColor=1f2328)](https://github.com/cordmin/essaygrader/releases/latest) [![다운로드](https://img.shields.io/github/downloads/cordmin/essaygrader/total?label=%EB%8B%A4%EC%9A%B4%EB%A1%9C%EB%93%9C&style=flat-square&color=1f2328&labelColor=1f2328)](https://github.com/cordmin/essaygrader/releases) ![Windows](https://img.shields.io/badge/Windows-1f2328?style=flat-square&logo=windows&logoColor=white)

### [최신 버전 내려받기 &rarr;](https://github.com/cordmin/essaygrader/releases/latest)

</div>

<br>

<p align="center">
  <img src="assets/screenshot-result.png" alt="서논술형 채점 실행 화면 (예시 답안)" width="100%">
</p>

## 주요 기능

- **손글씨 답안 채점** — 답안지 PDF를 넣으면 판독 문장, 점수, 채점 근거를 한 번에
- **쓰던 AI 그대로** — 구독 중인 ChatGPT·Claude·Gemini로 채점, API 키 필요 없음
- **내 기준대로** — 문항별 배점, 모범 답안, 채점 기준 직접 작성. 수식 입력 지원
- **마지막 확인은 선생님이** — 보류 답안과 애매한 글자는 **점검**에 따로 모아 확인하고 수정
- **여러 반 한 번에** — 여러 반 답안지를 함께 불러와 채점, 학급별·문항별 통계
- **채점 표시와 인쇄** — 답안지 위에 동그라미·세모·빗금과 총점을 얹어 인쇄
- **엑셀 저장** — 반별 채점 결과와 통계를 표로 내려받기
- **필요한 칸만 전송** — 지정한 답안 칸의 그림만 고른 AI로 전송, 답안지 전체와 반·번호는 전송하지 않음

## 시작하기

1. [**Releases**](https://github.com/cordmin/essaygrader/releases/latest)에서 `EssayGraderSetup.exe` 내려받아 설치
2. **채점 모델**에서 사용할 AI 선택. 없으면 **설치하기**를 누르고 로그인
3. **채점 기준**에 문항별 배점, 모범 답안, 채점 기준 입력
4. **답안 영역**에 답안지 PDF를 불러와 **학급 설정**을 마치고, 문항마다 답안 칸을 드래그로 지정
5. **채점 실행**에서 **전체 채점 시작** 후 **점검**에 모인 답안 확인
6. **인쇄**로 채점한 답안지 출력, **채점결과 저장**으로 엑셀 저장

> 설치 중 'Windows의 PC 보호' 창이 뜨면 **추가 정보** → **실행**

> 학생 답안은 학교가 관리하는 개인정보일 수 있으니, 외부 AI를 써도 되는지 학교와 교육청 규칙을 먼저 확인. 답안 칸은 이름이 적힌 곳을 피해서 지정. AI가 매긴 점수는 틀릴 수 있으므로 성적에 쓰기 전 선생님 확인 필수. 무엇이 어디로 전송되는지는 [개인정보 처리방침](https://cordmin.github.io/essaygrader/static/privacy.html) 참고.

## 문제 신고

언제, 어느 화면에서 생겼는지 화면 캡처와 함께 [이슈](https://github.com/cordmin/essaygrader/issues)에 기록. 누구나 볼 수 있으니 학생 이름과 답안은 가리고 올리기.

## 사용한 오픈소스

- 화면 · [Tailwind CSS](https://tailwindcss.com) (MIT), [Cropper.js](https://github.com/fengyuanchen/cropperjs) (MIT), [Lucide](https://lucide.dev) 아이콘 (ISC)
- 수식 · [KaTeX](https://katex.org) (MIT), [MathLive](https://mathlive.io) (MIT)
- 창·답안지·엑셀 · [pywebview](https://github.com/r0x0r/pywebview) (BSD-3-Clause), [Flask](https://flask.palletsprojects.com) (BSD-3-Clause), [pypdfium2](https://github.com/pypdfium2-team/pypdfium2) (Apache-2.0·BSD-3-Clause), [Pillow](https://python-pillow.github.io) (MIT-CMU), [openpyxl](https://openpyxl.readthedocs.io) (MIT)
- 글꼴 · [Pretendard](https://github.com/orioncactus/pretendard) (SIL OFL 1.1), 총점 숫자는 나눔손글씨 한윤체 (SIL OFL 1.1)
- 그 밖의 구성 요소 라이선스는 [licenses.html](static/licenses.html) 또는 프로그램 안 **LICENSES** 참고

<details>
<summary><b>소스 실행과 빌드</b></summary>

<br>

Python 3.12 이상, Microsoft Edge WebView2 필요. 버전은 `version.py`의 `APP_VERSION`.

```powershell
python -m pip install -r requirements.txt
python app.py
```

- `app.py` — 창과 화면 연결
- `grader_pipeline.py`, `prompts/` — AI에 보낼 지시문과 채점 결과 읽기
- `services/` — AI 연결, 답안지 PDF, 엑셀, 작업 파일, 업데이트
- `templates/`, `static/` — 화면, 화면 라이브러리, 글꼴
- `scripts/` — 라이선스 목록, 설치 파일, 스토어 묶음 만들기

**검사** — `node`로 실행하는 두 개는 Node.js 필요. 실제 AI는 부르지 않음.

```powershell
python test_grading.py
python test_ai_cli.py
node test_math.js
node test_classes.js
```

**빌드** — PyInstaller, Inno Setup 6 필요. 설치 파일은 `Output/`에 생성.

```powershell
python -m pip install pyinstaller
powershell -ExecutionPolicy Bypass -File scripts\build_setup.ps1 -Repo cordmin/essaygrader
```

</details>

<br>

<div align="center">
<sub>화면 사진 속 학생과 답안은 모두 예시용 가짜 자료</sub>
</div>
