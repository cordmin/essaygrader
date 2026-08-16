"""
AI 서술형 채점 프로그램 메인 애플리케이션 (Flask + PyWebView)
"""

import sys
import os
import io
import json
import uuid
import logging
import threading
import time
import webbrowser
from flask import Flask, request, jsonify, render_template, send_file
import webview

from grader_pipeline import DoveGreyGrader
from services.config_manager import ConfigManager
from services.pdf_service import PdfService
from services.excel_exporter import generate_styled_excel

# 표준 로깅 설정
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger(__name__)

# 경로 결정 (exe 번들 실행 vs .py 스크립트 실행)
if getattr(sys, 'frozen', False):
    BASE_DIR = os.path.dirname(sys.executable)
    TEMPLATE_DIR = os.path.join(sys._MEIPASS, 'templates')
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    TEMPLATE_DIR = os.path.join(BASE_DIR, 'templates')

STATIC_DIR = os.path.join(BASE_DIR, 'static')
UPLOAD_FOLDER = os.path.join(STATIC_DIR, 'uploads')
CONFIG_FILE = os.path.join(BASE_DIR, 'config.json')
AUTOSAVE_FILE = os.path.join(BASE_DIR, 'temp_autosave.json')

# 서비스 인스턴스 초기화
config_mgr = ConfigManager(CONFIG_FILE, AUTOSAVE_FILE)
pdf_service = PdfService(UPLOAD_FOLDER)

initial_config = config_mgr.load_config()
grader = DoveGreyGrader(
    api_keys=initial_config.get("api_keys", []),
    model_name=initial_config.get("current_model", initial_config.get("model_name", "gemini-3.5-flash-lite")),
    rpm_per_key=initial_config.get("rpm_per_key", 15)
)

# Flask 앱 인스턴스
app = Flask(__name__, static_folder=STATIC_DIR, template_folder=TEMPLATE_DIR)


# ── [라우터] 기본 페이지 ──────────────────────────────────────────────
@app.route('/')
def index():
    return render_template('index.html')


@app.route('/ref_guide')
def ref_guide():
    return render_template('ref_guide.html')


MIN_WIDTH = 1270
MIN_HEIGHT = 800

ref_window = None
window = None
allow_exit = False
is_window_maximized = False

class AppApi:
    def exit_app(self):
        global allow_exit
        allow_exit = True
        if window:
            window.destroy()

    def minimize(self):
        try:
            if window:
                window.minimize()
        except Exception:
            pass

    def toggle_maximize(self):
        global window, is_window_maximized
        try:
            if window:
                if is_window_maximized:
                    window.restore()
                    is_window_maximized = False
                else:
                    window.maximize()
                    is_window_maximized = True
        except Exception as e:
            logger.error(f"toggle_maximize error: {e}")

    def resize_to(self, width, height):
        """프레임리스 창의 우측·하단 드래그 리사이즈 (최소 크기 보장)"""
        try:
            if window:
                window.resize(max(MIN_WIDTH, int(width)), max(MIN_HEIGHT, int(height)))
            return {"status": "ok"}
        except Exception as e:
            logger.error(f"창 크기 조절 실패: {e}")
            return {"status": "error", "message": str(e)}

    def open_ref_window(self):
        global ref_window
        try:
            if ref_window:
                try:
                    ref_window.show()
                    ref_window.restore()
                    return
                except Exception:
                    ref_window = None
            ref_window = webview.create_window(
                title="참고 기준",
                url="http://127.0.0.1:5000/ref_guide",
                width=620,
                height=700,
                min_size=(450, 400),
                frameless=True,
                easy_drag=False,
                resizable=True,
                js_api=app_api
            )
        except Exception as e:
            logger.error(f"참고 기준 윈도우 생성 실패: {e}")

    def close_ref_window(self):
        global ref_window
        try:
            if ref_window:
                ref_window.destroy()
                ref_window = None
        except Exception:
            ref_window = None

    def open_external_url(self, url: str = "https://dorms.school"):
        try:
            webbrowser.open(url)
            return {"status": "ok"}
        except Exception as e:
            logger.error(f"외부 URL 열기 실패: {e}")
            return {"status": "error", "message": str(e)}

app_api = AppApi()


@app.route('/api/open_ref_window', methods=['POST', 'GET'])
def api_open_ref_window():
    global ref_window
    try:
        if ref_window:
            try:
                ref_window.show()
                ref_window.restore()
                return jsonify({"status": "focused"})
            except Exception:
                ref_window = None

        ref_window = webview.create_window(
            title="참고 기준",
            url="http://127.0.0.1:5000/ref_guide",
            width=620,
            height=700,
            min_size=(450, 400),
            frameless=True,
            easy_drag=False,
            resizable=True,
            js_api=app_api
        )
        return jsonify({"status": "opened"})
    except Exception as e:
        logger.error(f"참고 기준 윈도우 생성 실패: {e}")
        return jsonify({"status": "error", "message": str(e)})


@app.route('/api/close_ref_window', methods=['POST', 'GET'])
def api_close_ref_window():
    global ref_window
    try:
        if ref_window:
            ref_window.destroy()
            ref_window = None
        return jsonify({"status": "closed"})
    except Exception as e:
        logger.error(f"참고 기준 윈도우 닫기 실패: {e}")
        return jsonify({"status": "error", "message": str(e)})


@app.route('/api/toggle_maximize', methods=['POST', 'GET'])
def api_toggle_maximize():
    global window, is_window_maximized
    try:
        if window:
            if is_window_maximized:
                window.restore()
                is_window_maximized = False
            else:
                window.maximize()
                is_window_maximized = True
        return jsonify({"status": "ok", "maximized": is_window_maximized})
    except Exception as e:
        logger.error(f"toggle_maximize 실패: {e}")
        return jsonify({"status": "error", "message": str(e)})


@app.route('/api/open_external_url', methods=['POST', 'GET'])
def api_open_external_url():
    url = (request.json or {}).get('url', 'https://dorms.school') if request.is_json else 'https://dorms.school'
    try:
        webbrowser.open(url)
        return jsonify({"status": "ok"})
    except Exception as e:
        logger.error(f"외부 URL 열기 실패: {e}")
        return jsonify({"status": "error", "message": str(e)})


# ── [라우터] 자동 임시 저장 ──────────────────────────────────────────
@app.route('/api/autosave', methods=['POST'])
def autosave():
    success = config_mgr.save_autosave(request.json)
    return jsonify({"status": "success" if success else "error"})

@app.route('/api/get_autosave', methods=['GET'])
def get_autosave():
    return jsonify(config_mgr.load_autosave())

@app.route('/api/clear_autosave', methods=['POST'])
def clear_autosave():
    if os.path.exists(AUTOSAVE_FILE):
        try:
            os.remove(AUTOSAVE_FILE)
        except Exception as e:
            logger.warning(f"임시저장 파일 삭제 실패: {e}")
    return jsonify({"status": "success"})


# ── [라우터] 환경 설정 및 API 키 ─────────────────────────────────────
@app.route('/api/get_config', methods=['GET'])
def get_config():
    return jsonify(config_mgr.load_config())

@app.route('/api/set_model_and_keys', methods=['POST'])
def set_model_and_keys():
    try:
        data = request.json or {}
        current_config = config_mgr.load_config()

        model = data.get('model_name') or data.get('current_model') or current_config.get('current_model', 'gemini-3.5-flash-lite')
        current_config['current_model'] = model
        current_config['model_name'] = model
        current_config['api_keys'] = data.get('api_keys', current_config.get('api_keys', []))
        current_config['custom_models'] = data.get('custom_models', current_config.get('custom_models', []))
        current_config['rpm_per_key'] = max(1, int(data.get('rpm_per_key', current_config.get('rpm_per_key', 15)) or 15))

        config_mgr.save_config(current_config)

        grader.model_name = model
        grader.update_keys(current_config['api_keys'])
        grader.set_rpm_per_key(current_config['rpm_per_key'])

        return jsonify({"status": "success", "config": current_config})
    except Exception as e:
        logger.error(f"설정 저장 실패: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500


# ── [라우터] PDF 업로드 및 변환 ──────────────────────────────────────
@app.route('/api/upload_pdf', methods=['POST'])
def upload_pdf():
    if 'file' not in request.files:
        return jsonify({"error": "업로드된 파일이 없습니다."}), 400

    file = request.files['file']
    if not file.filename.lower().endswith('.pdf'):
        return jsonify({"error": "PDF 파일만 업로드할 수 있습니다."}), 400

    try:
        students = pdf_service.process_pdf(file)
        # 이전 임시 캐시 이미지 정리
        pdf_service.cleanup_old_uploads()
        return jsonify({"files": [{"id": s["page"], "filename": s["filename"]} for s in students]})
    except Exception as e:
        logger.error(f"PDF 처리 실패: {e}")
        return jsonify({"error": str(e)}), 500


# ── [라우터] AI 서술형 채점 ──────────────────────────────────────────
@app.route('/api/grade_cropped', methods=['POST'])
def grade_cropped():
    file = request.files.get('file')
    rubric_json = request.form.get('rubric')

    if not file or not rubric_json:
        return jsonify({
            "score": "오류",
            "reason": "답안 이미지 또는 채점 기준 데이터가 전달되지 않았습니다.",
            "ocr_text": "",
            "wrong": [],
            "ambiguous": []
        })

    try:
        target_rubric = json.loads(rubric_json)
    except Exception as e:
        return jsonify({
            "score": "오류",
            "reason": f"채점 기준 JSON 파싱 실패: {e}",
            "ocr_text": "",
            "wrong": [],
            "ambiguous": []
        })

    temp_path = os.path.join(UPLOAD_FOLDER, f"temp_{uuid.uuid4().hex}.png")
    file.save(temp_path)

    try:
        result = grader.run_pipeline(temp_path, rubric=target_rubric)
        return jsonify(result)
    except Exception as e:
        logger.error(f"채점 실행 중 서버 에러: {e}")
        return jsonify({
            "score": "오류",
            "reason": f"서버 내부 에러: {e}",
            "ocr_text": "",
            "wrong": [],
            "ambiguous": []
        })
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass


# ── [라우터] Excel 성적표 내보내기 ───────────────────────────────────
@app.route('/api/export_excel', methods=['POST'])
def export_excel():
    try:
        data = request.json
        if not data:
            return jsonify({"error": "내보낼 채점 데이터가 없습니다."}), 400

        output = generate_styled_excel(data)
        return send_file(
            output,
            download_name="서술형_채점결과_통계분석합산.xlsx",
            as_attachment=True,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
    except Exception as e:
        logger.error(f"Excel 생성 실패: {e}")
        return jsonify({"error": str(e)}), 500


# ── [서버 실행 & 데스크톱 윈도우 라이프사이클] ───────────────────────
def run_server():
    app.run(debug=False, port=5000, use_reloader=False, threaded=True)

if __name__ == '__main__':
    server_thread = threading.Thread(target=run_server)
    server_thread.daemon = True
    server_thread.start()

    def on_closing():
        global allow_exit
        if allow_exit:
            return True

        def show_modal():
            time.sleep(0.1)
            try:
                window.evaluate_js("if(typeof openExitModal === 'function') openExitModal();")
            except Exception:
                pass

        threading.Thread(target=show_modal, daemon=True).start()
        return False

    window = webview.create_window(
        title="서술형 채점 프로그램",
        url="http://127.0.0.1:5000",
        width=1270,
        height=800,
        min_size=(1270, 800),
        frameless=True,
        easy_drag=False,
        resizable=True,
        js_api=app_api
    )

    window.events.closing += on_closing
    webview.start()