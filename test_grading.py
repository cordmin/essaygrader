"""묶음 채점 결과 읽기, 만점 초과 막기, 작업 파일 저장·열기, 예전 자료 이어받기, 임시 자료 비우기 점검

실행: python test_grading.py
"""

import base64
import io
import json
import os
import tempfile

import openpyxl
import PIL.Image

from grader_pipeline import DoveGreyGrader
from services import work_file
from services.config_manager import ConfigManager, prepare_data_dir
from services.excel_exporter import generate_styled_excel
from services.pdf_service import PdfService


def test_scores():
    grader = DoveGreyGrader(provider='antigravity', ai_models={'antigravity': 'x'}, ai_effort='medium')
    reply = '```json\n' + r'''{"답안": [
        {"번호": 2, "최종점수": 12, "평가분석": "좋음"},
        {"번호": 1, "최종점수": "7", "ocr_text": "답은 $\frac{1}{2}$ 와 $\\sqrt{3}$", "오답단어": null},
        {"번호": 3, "최종점수": -1}, {"번호": 4, "최종점수": 2.5}, {"번호": 5, "최종점수": "보류"}
    ]}''' + '\n```'
    grader._ask_ai = lambda prompt, images: reply
    image = PIL.Image.new('RGB', (40, 20), 'white')
    results = grader.grade([image] * 6, [{'max_score': '10'}] * 6)

    assert results[0]['score'] == 7
    assert results[0]['ocr_text'] == r'답은 $\frac{1}{2}$ 와 $\sqrt{3}$'
    assert [r['score'] for r in results[1:]] == ['보류'] * 5, "배점을 벗어난 점수가 그대로 통과했다"
    assert '12점' in results[1]['reason'] and '좋음' in results[1]['reason']


def test_work_file():
    with tempfile.TemporaryDirectory() as tmp:
        pdf = PdfService(os.path.join(tmp, 'a'))
        page = PIL.Image.new('RGB', (595, 842), 'white')
        page.paste('black', (100, 200, 300, 400))
        buf = io.BytesIO()
        page.save(buf, 'PDF')
        student = pdf.process_pdf(buf.getvalue())[0]

        # 화면용 그림 좌표로 잘라도 300dpi 그림의 같은 자리가 나와야 한다
        width = PIL.Image.open(pdf.path(student['filename'])).width
        k = width / 595
        box = {'x': 100 * k, 'y': 200 * k, 'width': 200 * k, 'height': 200 * k}
        sharp, plain = (pdf.crops(student['filename'], [box], sharp=s)[0] for s in (True, False))
        assert sharp.width > plain.width * 1.9
        for img in (sharp, plain):
            assert img.getpixel((img.width // 2, img.height // 2)) == (0, 0, 0)
            assert max(img.getpixel((img.width - 6, img.height - 6))) < 60

        # 예전 판처럼 그림이 글자로 박힌 결과도 파일로 꺼내고, 저장한 파일은 다른 컴퓨터에서 그대로 열린다
        png = io.BytesIO()
        PIL.Image.new('RGB', (9, 9), 'red').save(png, 'PNG')
        url = 'data:image/png;base64,' + base64.b64encode(png.getvalue()).decode()
        work = work_file.unpack([{**student, 'results': {'0': {'score': 3, 'cropped_image': url}}}], pdf)
        link = work['채점결과'][0]['results']['0']['cropped_image']
        assert link.startswith('/uploads/crop_')
        saved = json.dumps(work_file.pack(work, pdf))

        other = PdfService(os.path.join(tmp, 'b'))
        opened = work_file.unpack(json.loads(saved), other)
        assert opened == work and sorted(os.listdir(other.upload_dir)) == sorted(os.listdir(pdf.upload_dir))

        old_name = f"student_{'a' * 32}_001.png"   # 예전 판 답안지 이름도 받아야 한다
        assert work_file.unpack([{'filename': old_name, 'results': {}}], other)['채점결과'][0]['filename'] == old_name

        for bad in ({'채점결과': [], '첨부': {'../evil.png': ''}}, [{'filename': '..\\x.png'}], {'a': 1}):
            try:
                work_file.unpack(bad, other)
                raise AssertionError(f"이상한 파일을 받아들였다: {bad}")
            except ValueError:
                pass
        name = f"student_{'b' * 8}_0.png"
        page = PIL.Image.new('RGB', (40, 40), 'black')
        page.paste('white', (5, 10, 35, 20))
        page.save(pdf.path(name))
        image = pdf.crops(name, [{'x': 5, 'y': 10, 'width': 30, 'height': 10}])[0]
        assert image.size == (30, 10) and image.getcolors() == [(300, (255, 255, 255))], "지정한 칸 바깥이 함께 잘렸다"

        pdf.clear()
        assert os.listdir(pdf.upload_dir) == []


PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='


def test_excel():
    rows = [{'소속': '1반', '학생명': '1반 1번', '총점': 8, '1번 문항 점수': 8, '1번 문항 사유': '=1+1'},
            {'소속': '1반', '학생명': '1반 2번', '총점': 10, '1번 문항 점수': 10, '1번 문항 사유': '답은 $x$'},
            {'소속': '1반', '학생명': '1반 3번', '총점': '보류(확인요망)', '1번 문항 점수': '보류', '1번 문항 사유': ''}]
    book = openpyxl.load_workbook(generate_styled_excel(rows, {'1번 문항 점수': 10}, {'답은 $x$': {'src': PNG, 'w': 100, 'h': 40}}))
    stats = [c.value for c in book['통계분석'][2]]
    assert stats == ['1반', 3, 2, 10, 8, 9, 50], f"보류를 0점으로 셌다: {stats}"
    assert book['1반']['D2'].value == '=1+1' and book['1반']['D2'].data_type == 's'
    sheet = book['1반']
    picture, = sheet._images
    assert (picture.anchor._from.row, picture.anchor._from.col) == (2, 3), "수식 그림이 엉뚱한 칸에 있다"
    assert sheet['D3'].value == '답은 $x$' and sheet['D3'].number_format == ';;;' and sheet.row_dimensions[3].height == 36
    assert sheet['D2'].number_format == 'General' and sheet.row_dimensions[2].height is None


def test_move_old_data():
    with tempfile.TemporaryDirectory() as tmp:
        os.makedirs(os.path.join(tmp, 'static', 'uploads'))
        for name in ('config.json', 'temp_autosave.json', 'static/uploads/student_00000000_0.png'):
            with open(os.path.join(tmp, name), 'w') as f:
                f.write(name)
        os.environ['GRADER_DATA_DIR'] = os.path.join(tmp, 'new')
        try:
            new = prepare_data_dir(tmp)
            assert os.path.exists(os.path.join(new, 'uploads', 'student_00000000_0.png'))
            with open(os.path.join(new, 'config.json'), 'w') as f:
                f.write('새 설정')
            prepare_data_dir(tmp)
            assert open(os.path.join(new, 'config.json')).read() == '새 설정', "두 번째부터는 덮어쓰면 안 된다"
        finally:
            del os.environ['GRADER_DATA_DIR']


def test_drop_old_keys():
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, 'config.json')
        with open(path, 'w', encoding='utf-8') as f:
            json.dump({'ai_provider': 'api_key', 'api_keys': ['비밀'], 'custom_models': ['x'], 'ui': {'hideTour': True}}, f)
        config = ConfigManager(path, '').load_config()
        assert config['ai_provider'] == 'antigravity' and config['ui'] == {'hideTour': True}
        with open(path, 'w', encoding='utf-8') as f:
            json.dump({**config, 'ai_provider': 'codex', 'ai_models': {'chatgpt': 'x', 'claude': 'opus', 'antigravity': 'gemini-helium-low'}}, f)
        config = ConfigManager(path, '').load_config()
        assert config['ai_provider'] == 'codex' and config['ai_models']['claude'] == 'opus' and config['ai_models']['codex']
        assert 'chatgpt' not in config['ai_models'], "없앤 AI가 설정에 남았다"
        assert config['ai_models']['antigravity'] == 'gemini-helium' and config['ai_effort'] == 'medium', "예전 모델 이름을 못 옮겼다"
        with open(path, encoding='utf-8') as f:
            assert json.load(f) == config, "예전 API 키가 설정 파일에 남았다"


def test_clear_cache():
    keep_env = os.environ.get('GRADER_DATA_DIR')
    with tempfile.TemporaryDirectory() as tmp:
        os.environ['GRADER_DATA_DIR'] = os.path.join(tmp, 'data')
        import app
        temp, up, old_temp = os.path.join(tmp, 'temp'), app.pdf_service.upload_dir, tempfile.tempdir

        def put(*path):
            path = os.path.join(*path)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            open(path, 'w').close()

        for folder in ('essay_grader_ai/a', 'essay_grader_setup_1', 'essay_grader_web_1', 'essay_grader_web_busy', 'tmp1', '_MEI_other'):
            put(temp, folder, 'x')
        for folder in ('_MEI_left', '_MEI_running'):
            put(temp, folder, app.IN_USE)
        now, gone = ['student_aaaaaaaa_0.png', 'student_aaaaaaaa.pdf', 'crop_1111111111111111.png'], 'student_bbbbbbbb_0.png'
        for name in (*now, gone):
            put(up, name)
        students = [{'filename': now[0], 'results': {'0': {'cropped_image': f'/uploads/{now[2]}'}}}]
        try:
            tempfile.tempdir = temp
            app.config_mgr.save_autosave({'stuList': students})
            with open(os.path.join(temp, 'essay_grader_web_busy', 'x')), open(os.path.join(temp, '_MEI_running', app.IN_USE)):
                app.clear_cache()
            assert sorted(os.listdir(temp)) == ['_MEI_other', '_MEI_running', 'essay_grader_web_busy', 'tmp1'], os.listdir(temp)
            assert len(os.listdir(up)) == 4, "다른 창이 켜져 있는데 답안지를 지웠다"
            with open(app.config_mgr.autosave_path, 'w') as f:
                f.write('상한 파일')
            app.clear_cache()
            assert len(os.listdir(up)) == 4, "자동 저장을 못 읽었는데 답안지를 지웠다"
            app.config_mgr.save_autosave({'stuList': students})
            app.clear_cache()
            assert sorted(os.listdir(up)) == sorted(now), "지금 작업의 답안지를 지웠거나 안 쓰는 것이 남았다"
            put(temp, 'essay_grader_ai', 'a', 'x')
            assert app.app.test_client().post('/api/delete_uploads').status_code == 200
            assert 'essay_grader_ai' not in os.listdir(temp) and os.listdir(up) == [], "[전체 초기화] 뒤에 남은 것이 있다"
            put(up, gone)
            app.config_mgr.save_autosave({'stuList': []})
            app.clear_cache()
            assert os.listdir(up) == [], "학생을 모두 지웠는데 답안지가 남았다"
        finally:
            tempfile.tempdir = old_temp
            os.environ.pop('GRADER_DATA_DIR')
            if keep_env:
                os.environ['GRADER_DATA_DIR'] = keep_env


if __name__ == "__main__":
    test_scores()
    test_work_file()
    test_excel()
    test_move_old_data()
    test_drop_old_keys()
    test_clear_cache()
    print("OK: 채점 결과·작업 파일·자료 이어받기·임시 자료 비우기 정상")
