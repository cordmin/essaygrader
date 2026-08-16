from flask import Flask, request, jsonify, render_template, send_file
import sys, os, fitz, json, threading, io, uuid, hashlib, glob, time
from grader_pipeline import DoveGreyGrader
import webview
import pandas as pd
from openpyxl.styles import Alignment, PatternFill, Font, Border, Side

# 💡 1. 템플릿(HTML)과 스태틱(이미지) 경로를 완벽하게 분리합니다.
if getattr(sys, 'frozen', False):
    # exe 파일로 실행될 때
    BASE_DIR = os.path.dirname(sys.executable)
    TEMPLATE_DIR = os.path.join(sys._MEIPASS, 'templates') # HTML은 exe 내부 임시 폴더에서 읽기
else:
    # 파이썬(.py)으로 실행될 때
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
    TEMPLATE_DIR = os.path.join(BASE_DIR, 'templates')

STATIC_DIR = os.path.join(BASE_DIR, 'static') # 이미지는 무조건 exe 파일 옆에 있는 폴더에서 읽기!

# 💡 2. Flask 서버에게 "이미지는 여기서, HTML은 저기서 찾아라!" 라고 명시적으로 지시합니다.
app = Flask(__name__, static_folder=STATIC_DIR, template_folder=TEMPLATE_DIR)

UPLOAD_FOLDER = os.path.join(BASE_DIR, 'static', 'uploads')
CONFIG_FILE = os.path.join(BASE_DIR, 'config.json')
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

AUTOSAVE_FILE = os.path.join(BASE_DIR, 'temp_autosave.json') # 단일 임시 저장 파일 경로


@app.route('/api/autosave', methods=['POST'])
def autosave():
    with open(AUTOSAVE_FILE, 'w', encoding='utf-8') as f: json.dump(request.json, f, ensure_ascii=False)
    return jsonify({"status": "success"})

@app.route('/api/get_autosave', methods=['GET'])
def get_autosave():
    if os.path.exists(AUTOSAVE_FILE):
        try:
            with open(AUTOSAVE_FILE, 'r', encoding='utf-8') as f: return jsonify(json.load(f))
        except: pass
    return jsonify([])

@app.route('/api/clear_autosave', methods=['POST'])
def clear_autosave():
    if os.path.exists(AUTOSAVE_FILE):
        try: os.remove(AUTOSAVE_FILE)
        except: pass
    return jsonify({"status": "success"})

def load_config():
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except: pass
    return {
        "api_keys": [],
        "model_name": "gemini-3.1-flash-lite",
        "custom_models": ["gemini-3.1-flash-lite", "gemini-3-flash-preview"]
    }

def save_config(data):
    with open(CONFIG_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

app_config = load_config()
grader = DoveGreyGrader(api_keys=app_config["api_keys"], model_name=app_config["model_name"])

@app.route('/')
def index(): 
    return render_template('index.html')

@app.route('/api/get_config', methods=['GET'])
def get_config():
    return jsonify(load_config())

@app.route('/api/set_model_and_keys', methods=['POST'])
def set_model_and_keys():
    global grader
    try:
        data = request.json
        current_config = load_config()
        
        current_config["model_name"] = data.get('model_name', current_config["model_name"])
        current_config["api_keys"] = data.get('api_keys', current_config["api_keys"])
        current_config["custom_models"] = data.get('custom_models', current_config["custom_models"])
        
        save_config(current_config)
        
        grader.model_name = current_config["model_name"]
        grader.update_keys(current_config["api_keys"])
            
        return jsonify({"status": "success", "config": current_config})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route('/api/upload_pdf', methods=['POST'])
def upload_pdf():
    if 'file' not in request.files: 
        return jsonify({"error": "파일이 없습니다."}), 400
    
    file = request.files['file']
    
    file_bytes = file.read()
    file_hash = hashlib.md5(file_bytes).hexdigest()
    file.seek(0)
    
    existing_files = sorted(glob.glob(os.path.join(UPLOAD_FOLDER, f"student_{file_hash}_*.png")))
    
    if existing_files:
        file_list = []
        for i, filepath in enumerate(existing_files):
            filename = os.path.basename(filepath)
            file_list.append({'id': i+1, 'filename': filename})
        return jsonify({'files': file_list})
        
    pdf_path = os.path.join(UPLOAD_FOLDER, f"original_{file_hash}.pdf")
    file.save(pdf_path)
    
    file_list = []
    try:
        doc = fitz.open(pdf_path)
        for i in range(len(doc)):
            pix = doc.load_page(i).get_pixmap(dpi=150)
            img_name = f"student_{file_hash}_{i+1:03d}.png"
            pix.save(os.path.join(UPLOAD_FOLDER, img_name))
            file_list.append({'id': i+1, 'filename': img_name})
        doc.close()
    finally:
        if os.path.exists(pdf_path):
            try: os.remove(pdf_path)
            except: pass
            
    return jsonify({'files': file_list})

@app.route('/api/grade_cropped', methods=['POST'])
def grade_cropped():
    if not grader.client:
        return jsonify({"score": "오류", "reason": "API 키가 등록되지 않았습니다. [5번 탭]에서 키를 등록하세요.", "ocr_text": "", "wrong": [], "ambiguous": []})
        
    file = request.files.get('file')
    rubric_json = request.form.get('rubric')
    
    if not file or not rubric_json:
        return jsonify({"score": "오류", "reason": "파일이나 채점 기준이 전달되지 않았습니다.", "ocr_text": "", "wrong": [], "ambiguous": []})
        
    target_rubric = json.loads(rubric_json)
    filepath = os.path.join(UPLOAD_FOLDER, f"temp_{uuid.uuid4().hex}.png")
    file.save(filepath)
    
    try:
        result = grader.run_pipeline(filepath, rubric=target_rubric)
        return jsonify(result)
    except Exception as e:
        return jsonify({"score": "오류", "reason": f"서버 내부 에러: {str(e)}", "ocr_text": "", "wrong": [], "ambiguous": []})
    finally:
        if os.path.exists(filepath):
            try: os.remove(filepath)
            except: pass

@app.route('/api/export_excel', methods=['POST'])
def export_excel():
    try:
        data = request.json
        if not data: return jsonify({"error": "데이터가 없습니다."}), 400
        
        df = pd.DataFrame(data)
        output = io.BytesIO()
        
        header_fill = PatternFill(start_color="334155", end_color="334155", fill_type="solid")
        header_font = Font(name="Malgun Gothic", size=11, bold=True, color="FFFFFF")
        body_font = Font(name="Malgun Gothic", size=10, color="334155")
        thin_border = Border(
            left=Side(style='thin', color='E2E8F0'),
            right=Side(style='thin', color='E2E8F0'),
            top=Side(style='thin', color='E2E8F0'),
            bottom=Side(style='thin', color='E2E8F0')
        )
        zebra_fill = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
        
        with pd.ExcelWriter(output, engine='openpyxl') as writer:
            
            if '소속' in df.columns and '총점' in df.columns:
                df_calc = df.copy()
                df_calc['총점_숫자'] = pd.to_numeric(df_calc['총점'], errors='coerce').fillna(0)
                
                score_cols = [col for col in df_calc.columns if col.endswith(' 점수')]
                for col in score_cols:
                    df_calc[col] = pd.to_numeric(df_calc[col], errors='coerce').fillna(0)
                
                max_scores = {col: df_calc[col].max() for col in score_cols}
                
                stats_summary = []
                class_groups = df_calc.groupby('소속')
                for name, group in class_groups:
                    stat_row = {
                        '학급(반)': name,
                        '총 응시자수 (명)': len(group),
                        '최고 총점 (점)': group['총점_숫자'].max(),
                        '최저 총점 (점)': group['총점_숫자'].min(),
                        '학급 평균 점수 (점)': round(group['총점_숫자'].mean(), 2)
                    }
                    
                    for col in score_cols:
                        q_name = col.replace(' 점수', '')
                        max_s = max_scores[col]
                        if max_s > 0 and len(group) > 0:
                            pass_rate = round((group[col] == max_s).sum() / len(group) * 100, 1)
                        else:
                            pass_rate = 0.0
                        stat_row[f'{q_name} 통과율(%)'] = pass_rate
                        
                    stats_summary.append(stat_row)
                
                df_stats = pd.DataFrame(stats_summary)
                df_stats.to_excel(writer, index=False, sheet_name='통계분석')
                ws_stats = writer.sheets['통계분석']
                
                for row_idx, row in enumerate(ws_stats.iter_rows(min_row=1, max_row=len(df_stats)+1), 1):
                    for cell in row:
                        cell.alignment = Alignment(wrap_text=True, vertical='center', horizontal='center')
                        cell.border = thin_border
                        if row_idx == 1:
                            cell.fill = header_fill
                            cell.font = header_font
                        else:
                            cell.font = body_font
                            if row_idx % 2 == 0:
                                cell.fill = zebra_fill
                
                for col in ws_stats.columns:
                    column_letter = col[0].column_letter
                    ws_stats.column_dimensions[column_letter].width = 20

            if '소속' in df.columns:
                classes = df['소속'].unique()
                for cls in sorted(classes):
                    df_cls = df[df['소속'] == cls].copy()
                    
                    cols_to_drop = ['소속']
                    cols_to_drop.extend([col for col in df_cls.columns if col.endswith(' 판독내용')])
                    df_cls = df_cls.drop(columns=[col for col in cols_to_drop if col in df_cls.columns])
                    
                    rename_dict = {col: col.replace(' 사유', ' 채점 근거') for col in df_cls.columns if col.endswith(' 사유')}
                    df_cls = df_cls.rename(columns=rename_dict)
                    
                    sheet_name = f"{cls}"[:30]
                    df_cls.to_excel(writer, index=False, sheet_name=sheet_name)
                    worksheet = writer.sheets[sheet_name]
                    
                    for row_idx, row in enumerate(worksheet.iter_rows(min_row=1, max_row=len(df_cls)+1), 1):
                        for cell in row:
                            cell.alignment = Alignment(wrap_text=True, vertical='center')
                            cell.border = thin_border
                            if row_idx == 1:
                                cell.fill = header_fill
                                cell.font = header_font
                            else:
                                cell.font = body_font
                                if row_idx % 2 == 0:
                                    cell.fill = zebra_fill
                                    
                    for col in worksheet.columns:
                        max_length = 0
                        column_letter = col[0].column_letter
                        for cell in col:
                            try:
                                if len(str(cell.value)) > max_length: max_length = len(str(cell.value))
                            except: pass
                        adjusted_width = max_length + 5
                        if adjusted_width > 60: adjusted_width = 60
                        if adjusted_width < 12: adjusted_width = 12
                        worksheet.column_dimensions[column_letter].width = adjusted_width
            else:
                df.to_excel(writer, index=False, sheet_name='채점결과')

        output.seek(0)
        return send_file(output, download_name="서술형_채점결과_통계분석합산.xlsx", as_attachment=True, mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    except Exception as e:
        return jsonify({"error": str(e)}), 500

def run_server():
    app.run(debug=False, port=5000, use_reloader=False, threaded=True)

if __name__ == '__main__':
    server_thread = threading.Thread(target=run_server)
    server_thread.daemon = True 
    server_thread.start()

    # 💡 [핵심 버그 수정]
    # api 객체 내부에 복잡한 window 속성을 넣지 않고 전역 변수를 바로 사용하도록 변경!
    # 이렇게 하면 프로그램 시작 시 발생하는 무한 루프(Recursion Depth) 에러가 완벽히 사라집니다.
    class Api:
        def exit_app(self):
            global allow_exit
            allow_exit = True
            window.destroy()

        def minimize(self):
            try:
                window.minimize()
            except Exception:
                pass

        def toggle_maximize(self):
            try:
                if getattr(window, '_is_maximized', False):
                    window.restore()
                    window._is_maximized = False
                else:
                    window.maximize()
                    window._is_maximized = True
            except Exception:
                pass

    api = Api()
    allow_exit = False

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
        title="AI 서술형 채점 시스템 - KYUNGMIN AI", 
        url="http://127.0.0.1:5000", 
        width=1270, 
        height=800,
        min_size=(1270, 800),
        frameless=True,
        easy_drag=False,
        resizable=True,
        js_api=api
    )
    
    window.events.closing += on_closing
    webview.start()