"""
AI 서논술형 채점 프로그램 메인 애플리케이션 (Flask + PyWebView)
"""

import ctypes
import io
import json
import logging
import os
import shutil
import sys
import tempfile
import threading
import time
import webbrowser

import webview
from flask import Flask, abort, jsonify, render_template, request, send_file, send_from_directory
from werkzeug.serving import make_server

from grader_pipeline import DoveGreyGrader
from services import ai_cli, updater, work_file
from services.config_manager import ConfigManager, prepare_data_dir
from services.excel_exporter import generate_styled_excel
from services.pdf_service import PdfService
from version import APP_VERSION

# 표준 로깅 설정
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger(__name__)

# 경로 결정 (exe 번들 실행 vs .py 스크립트 실행). 프로그램 폴더는 읽기만 하고, 쓰는 것은 모두 DATA_DIR 에 둔다.
APP_DIR = os.path.dirname(sys.executable if getattr(sys, 'frozen', False) else os.path.abspath(__file__))
BUNDLE_DIR = getattr(sys, '_MEIPASS', APP_DIR)
DATA_DIR = prepare_data_dir(APP_DIR)

# 서비스 인스턴스 초기화
config_mgr = ConfigManager(os.path.join(DATA_DIR, 'config.json'), os.path.join(DATA_DIR, 'temp_autosave.json'))
pdf_service = PdfService(os.path.join(DATA_DIR, 'uploads'))

initial_config = config_mgr.load_config()
grader = DoveGreyGrader(initial_config['ai_provider'], initial_config['ai_models'], initial_config['ai_effort'])

# Flask 앱 인스턴스
app = Flask(__name__, static_folder=os.path.join(BUNDLE_DIR, 'static'),
            template_folder=os.path.join(BUNDLE_DIR, 'templates'))


@app.before_request
def only_this_window():
    """다른 웹페이지가 이 프로그램의 주소로 요청을 보내 답안을 보거나 설정을 바꾸는 것을 막는다"""
    here = request.host_url.rstrip('/')
    if request.host.split(':')[0] not in ('127.0.0.1', 'localhost') or request.headers.get('Origin', here) != here:
        abort(403)


# ── [라우터] 기본 페이지 ──────────────────────────────────────────────
@app.route('/')
def index():
    return render_template('index.html')


@app.route('/ref_guide')
def ref_guide():
    return render_template('ref_guide.html')


# ── [라우터] 자동 임시 저장 ──────────────────────────────────────────
@app.route('/api/autosave', methods=['POST'])
def autosave():
    success = config_mgr.save_autosave(request.json)
    return jsonify({"status": "success" if success else "error"})

@app.route('/api/get_autosave', methods=['GET'])
def get_autosave():
    data = config_mgr.load_autosave()
    if work_file.absorb_images(data.get('stuList') or [], pdf_service):
        config_mgr.save_autosave(data)
    return jsonify(data)


# ── [라우터] 작업 파일 저장·열기 ─────────────────────────────────────
@app.route('/api/pack', methods=['POST'])
def pack_work():
    try:
        data = json.dumps(work_file.pack(request.json, pdf_service), ensure_ascii=False)
        return send_file(io.BytesIO(data.encode('utf-8')), mimetype='application/json')
    except Exception as e:
        logger.error(f"작업 파일 만들기 실패: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/unpack', methods=['POST'])
def unpack_work():
    try:
        return jsonify(work_file.unpack(json.loads(request.get_data().decode('utf-8-sig')), pdf_service))
    except Exception as e:
        logger.error(f"작업 파일 열기 실패: {e}")
        return jsonify({"error": "이 프로그램에서 저장한 파일이 아니거나 파일이 상했습니다."}), 400


# ── [라우터] 환경 설정과 AI 연결 ─────────────────────────────────────
@app.route('/api/get_config', methods=['GET'])
def get_config():
    return jsonify({**config_mgr.load_config(), "app_version": APP_VERSION})

@app.route('/api/set_ui', methods=['POST'])
def set_ui():
    config_mgr.save_ui(request.json)
    return jsonify({"status": "success"})

@app.route('/api/set_ai', methods=['POST'])
def set_ai():
    data = request.json
    if data['ai_provider'] not in ai_cli.TOOLS or data['ai_effort'] not in ai_cli.EFFORTS:
        return jsonify({"error": "알 수 없는 AI 설정"}), 400
    config = config_mgr.load_config()
    config['ai_provider'], config['ai_effort'] = data['ai_provider'], data['ai_effort']
    config['ai_models'] = {**config['ai_models'], **data['ai_models']}
    if not config_mgr.save_config(config):
        return jsonify({"error": "설정 파일에 쓰지 못했습니다."}), 500
    grader.provider, grader.ai_models, grader.ai_effort = config['ai_provider'], config['ai_models'], config['ai_effort']
    return jsonify({"status": "success"})


@app.route('/api/ai_status/<provider>', methods=['GET'])
def ai_status(provider):
    if provider not in ai_cli.TOOLS:
        return jsonify({"error": "알 수 없는 AI 종류"}), 404
    return jsonify(ai_cli.get_status(provider))

@app.route('/api/ai_usage/<provider>', methods=['GET'])
def ai_usage(provider):
    try:
        return jsonify({"rows": ai_cli.get_usage(provider)})
    except Exception as e:
        logger.warning(f"[AI 연결] {provider} 사용량 확인 실패: {e}")
        return jsonify({"error": "사용량을 읽지 못했습니다."}), 502

@app.route('/api/ai_install/<provider>', methods=['POST'])
def ai_install(provider):
    if provider not in ai_cli.TOOLS:
        return jsonify({"error": "알 수 없는 AI 종류"}), 404
    if updater.is_store():   # 스토어 규칙(10.2.2): 인터넷에서 받은 명령을 실행하지 않고 공식 안내만 보여 준다
        return jsonify({"status": "guide"})
    try:
        ai_cli.open_install(provider)
        return jsonify({"status": "success"})
    except OSError as e:
        logger.error(f"설치 창 열기 실패: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/api/ai_login/<provider>', methods=['POST'])
def ai_login(provider):
    if provider not in ai_cli.TOOLS:
        return jsonify({"error": "알 수 없는 AI 종류"}), 404
    try:
        ai_cli.open_login(provider)
        return jsonify({"status": "success"})
    except Exception as e:
        logger.error(f"로그인 창 열기 실패: {e}")
        return jsonify({"status": "error", "message": str(e)}), 500


# ── [라우터] 답안지 ──────────────────────────────────────────────────
@app.route('/api/upload_pdf', methods=['POST'])
def upload_pdf():
    file = request.files.get('file')
    if not file or not file.filename.lower().endswith('.pdf'):
        return jsonify({"error": "PDF 파일만 업로드할 수 있습니다."}), 400
    try:
        files = pdf_service.process_pdf(file.read())
        pdf_service.clear(keep=work_file.used_files(files, pdf_service))
        return jsonify({"files": files})
    except Exception as e:
        logger.error(f"PDF 처리 실패: {e}")
        return jsonify({"error": f"PDF를 읽지 못했습니다: {e}"}), 500

@app.route('/api/delete_uploads', methods=['POST'])
def delete_uploads():
    """보관 중인 답안지와 자동 저장, 임시 자료를 모두 지운다"""
    try:
        pdf_service.clear()
        config_mgr.save_autosave({})
        clear_temp()
        return jsonify({"status": "success"}), 200, {'Clear-Site-Data': '"cache"'}   # 창이 기억해 둔 답안 그림도 버리게 한다
    except Exception as e:
        logger.error(f"답안지 삭제 실패: {e}")
        return jsonify({"error": str(e)}), 500

@app.route('/uploads/<name>')
def uploaded_page(name):
    return send_from_directory(pdf_service.upload_dir, name)

@app.route('/crop/<name>')
def crop_image(name):
    """결과 화면에 보여 줄 문항 영역 그림. sharp=1 이면 크게 볼 때 쓰는 선명한 그림"""
    try:
        box = {k: request.args.get(k, type=float) for k in ('x', 'y', 'width', 'height')}
        image = pdf_service.crops(name, [box], sharp='sharp' in request.args)[0]
    except (OSError, ValueError, TypeError) as e:
        logger.warning(f"답안 그림 만들기 실패 ({name}): {e}")
        abort(404)
    buf = io.BytesIO()
    image.save(buf, 'JPEG', quality=88)
    buf.seek(0)
    return send_file(buf, mimetype='image/jpeg', max_age=3600)


# ── [라우터] AI 서논술형 채점 ──────────────────────────────────────────
@app.route('/api/grade', methods=['POST'])
def grade():
    """한 학생의 문항들을 한 번에 채점한다. {filename, questions: [문항, ...]} → {results: [...]} 또는 {stop, reason}"""
    data = request.json
    try:
        questions = data['questions']
        images = pdf_service.crops(data['filename'], [q['cropData'] for q in questions])
        return jsonify({"results": grader.grade(images, questions)})
    except ai_cli.AiStopError as e:
        logger.error(f"채점 중단: {e}")
        return jsonify({"stop": True, "reason": str(e)})
    except FileNotFoundError:
        return jsonify({"stop": True, "reason": "답안지 그림을 찾을 수 없습니다. 답안을 다시 불러와 주세요."})
    except Exception as e:
        logger.exception("채점 실행 중 오류")
        return jsonify({"error": str(e)}), 500


# ── [라우터] Excel 성적표 내보내기 ───────────────────────────────────
@app.route('/api/export_excel', methods=['POST'])
def export_excel():
    try:
        output = generate_styled_excel(request.json['rows'], request.json['max_scores'], request.json['images'])
        return send_file(
            output,
            download_name="서논술형_채점결과_통계분석합산.xlsx",
            as_attachment=True,
            mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
    except Exception as e:
        logger.error(f"Excel 생성 실패: {e}")
        return jsonify({"error": str(e)}), 500


# ── [라우터] 업데이트 ────────────────────────────────────────────────
@app.route('/api/check_update', methods=['GET'])
def check_update():
    return jsonify(updater.check_update())

@app.route('/api/install_update', methods=['POST'])
def install_update():
    try:
        updater.install_update(request.json.get('version'))
        threading.Timer(0.5, app_api.exit_app).start()   # 답을 돌려준 뒤 창을 닫아야 설치가 진행된다
        return jsonify({"status": "success"})
    except Exception as e:
        logger.error(f"업데이트 설치 실패: {e}")
        return jsonify({"error": str(e)}), 500


# ── [데스크톱 창] ────────────────────────────────────────────────────
# 기준 크기 1280x800 의 0.8배. app.js 의 MIN_W/MIN_H 와 맞춘다.
MIN_SIZE = (1024, 640)


class AppApi:
    """화면(app.js)이 부르는 창 제어. 테두리 없는 창이라 제목 줄과 크기 조절을 직접 만든다."""

    def __init__(self):
        self._win = None
        self._maximized = False
        self._normal_bounds = None   # 최대화 직전 위치·크기
        self._allow_exit = False

    def minimize(self):
        self._win.minimize()

    def is_maximized(self):
        return self._maximized

    def toggle_maximize(self):
        if self._maximized:
            self._apply_bounds(*self._normal_bounds)
        else:
            self._normal_bounds = (self._win.x, self._win.y, self._win.width, self._win.height)
            self._apply_bounds(*self._work_area())
        self._maximized = not self._maximized
        self._sync_maximize_button()

    def _sync_maximize_button(self):
        self._win.evaluate_js(f"window.setMaximized && setMaximized({json.dumps(self._maximized)})")

    # 테두리 없는 창은 윈도우 최대화를 쓰면 작업 표시줄까지 덮는다. 작업 표시줄을 뺀 크기로 직접 맞춘다.
    def _work_area(self):
        class MONITORINFO(ctypes.Structure):
            _fields_ = [('cbSize', ctypes.c_ulong), ('rcMonitor', ctypes.c_long * 4),
                        ('rcWork', ctypes.c_long * 4), ('dwFlags', ctypes.c_ulong)]
        user32 = ctypes.windll.user32
        hwnd = self._win.native.Handle.ToInt32()
        info = MONITORINFO(cbSize=ctypes.sizeof(MONITORINFO))
        user32.GetMonitorInfoW(user32.MonitorFromWindow(hwnd, 2), ctypes.byref(info))
        scale = user32.GetDpiForWindow(hwnd) / 96
        left, top, right, bottom = info.rcWork
        return left / scale, top / scale, (right - left) / scale, (bottom - top) / scale

    def _apply_bounds(self, x, y, w, h):
        self._win.move(int(x), int(y))
        self._win.resize(int(w), int(h))

    def get_bounds(self):
        return {'x': self._win.x, 'y': self._win.y, 'w': self._win.width, 'h': self._win.height}

    def set_bounds(self, x, y, w, h):
        self._apply_bounds(max(-50, x), max(0, y), max(MIN_SIZE[0], w), max(MIN_SIZE[1], h))
        if self._maximized:   # 직접 크기를 바꿨으면 최대화 상태가 아니다
            self._maximized = False
            self._sync_maximize_button()

    def _save_bounds(self):
        x, y, w, h = self._normal_bounds if self._maximized else (
            self._win.x, self._win.y, self._win.width, self._win.height)
        if x > -10000:   # 최소화한 채로 닫으면 위치가 -32000 이 된다
            config_mgr.save_ui({'window': {'x': x, 'y': y, 'w': w, 'h': h, 'maximized': self._maximized}})

    def exit_app(self):
        self._allow_exit = True
        try:
            self._save_bounds()
        except Exception as e:
            logger.warning(f"창 크기 저장 실패: {e}")
        self._win.destroy()

    def _on_closing(self):
        if not self._allow_exit:
            # 닫기 처리 중에 화면 답을 기다리면 창이 멈추므로 따로 부른다
            threading.Thread(target=self._win.evaluate_js, args=("openExitModal()",), daemon=True).start()
        return self._allow_exit

    def open_external_url(self, url):
        if not str(url).startswith(('https://', 'mailto:')):
            raise ValueError(f"열 수 없는 주소: {url}")
        webbrowser.open(url)


app_api = AppApi()


def initial_bounds():
    """지난번 창 위치·크기. 처음이거나 그 모니터가 없으면 기본 크기로 가운데에 연다."""
    saved = config_mgr.load_config()['ui'].get('window')
    screens = webview.screens
    if saved and any(s.x <= saved['x'] + 50 < s.x + s.width and s.y <= saved['y'] + 50 < s.y + s.height for s in screens):
        return saved
    main = screens[0]
    w, h = min(1280, main.width), min(800, main.height)
    return {'x': main.x + (main.width - w) // 2, 'y': main.y + (main.height - h) // 2, 'w': w, 'h': h, 'maximized': False}


IN_USE = 'essay_grader_in_use'   # exe 가 켜질 때 풀어 놓는 폴더(_MEI...)에 두는 표시. 켜져 있는 동안 열어 두어 다른 창이 못 지우게 한다


def clear_temp() -> bool:
    """갑자기 꺼져서 남은 임시 자료를 지운다. 쓰는 중이라 못 지운 것이 있으면 True"""
    temp, busy = tempfile.gettempdir(), False
    for name in os.listdir(temp):
        path = os.path.join(temp, name)
        if not (name.startswith('essay_grader_') or name.startswith('_MEI') and os.path.exists(os.path.join(path, IN_USE))):
            continue
        trash = os.path.join(temp, f'essay_grader_old_{time.time_ns()}')
        try:
            os.rename(path, trash)   # 안에 열어 둔 파일이 있으면(다른 창에서 쓰는 중) 이름이 안 바뀐다
        except OSError:
            busy = True
            continue
        shutil.rmtree(trash, ignore_errors=True)   # 덜 지워진 것은 다음에 켤 때 다시 지운다
    return busy


def clear_cache() -> None:
    """임시 자료와, 지금 작업이 쓰지 않는 답안지 그림을 지운다. 켤 때마다 한 번 부른다."""
    if clear_temp():   # 다른 창이 채점 중이거나 방금 불러온 답안지일 수 있다
        return
    try:
        work = config_mgr.load_autosave()
        if 'stuList' in work:   # 자동 저장을 읽지 못했을 때는 답안지를 건드리지 않는다
            pdf_service.clear(keep=work_file.used_files(work['stuList'], pdf_service))
    except Exception as e:
        logger.warning(f"안 쓰는 답안지 그림을 지우지 못했습니다: {e}")


if __name__ == '__main__':
    clear_cache()
    if BUNDLE_DIR != APP_DIR:
        in_use = open(os.path.join(BUNDLE_DIR, IN_USE), 'w')
    server = make_server('127.0.0.1', 0, app, threaded=True)   # 0 = 비어 있는 번호를 알아서 고름
    threading.Thread(target=server.serve_forever, daemon=True).start()

    bounds = initial_bounds()
    url = f"http://127.0.0.1:{server.server_port}"
    app_api._win = webview.create_window(
        title="서논술형 채점", url=url, js_api=app_api,
        x=bounds['x'], y=bounds['y'], width=bounds['w'], height=bounds['h'],
        min_size=MIN_SIZE, frameless=True, easy_drag=False)
    app_api._win.events.closing += app_api._on_closing

    def restore_window():
        # 테두리를 없애면서 창이 조금 줄어들므로, 뜬 뒤에 한 번 더 정확히 맞춘다
        app_api._win.events.shown.wait()
        app_api._apply_bounds(bounds['x'], bounds['y'], bounds['w'], bounds['h'])
        if bounds['maximized']:
            app_api.toggle_maximize()

    # 창이 쓰는 저장소. 닫을 때 지워지고, 남으면 다음에 켤 때 clear_cache 가 알아보고 지운다
    webview.start(restore_window, icon=os.path.join(BUNDLE_DIR, 'icon.ico'), storage_path=tempfile.mkdtemp(prefix='essay_grader_web_'))
