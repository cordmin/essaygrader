"""AI 연결 자체 점검: 가짜 안티그래비티·코덱스로 거절·답 모으기·흔적 지우기·한도 멈춤·설치 알아채기를 확인 (실제 AI는 부르지 않음)"""

import os
import sys
import tempfile
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, HTTPServer

from services import ai_cli

FAKE = r'''
import json, sys
def out(o): print(json.dumps(o), flush=True)
for line in sys.stdin:
    m = json.loads(line); method = m.get('method')
    if method == 'session/new': out({'id': m['id'], 'result': {'sessionId': 's'}})
    elif method == 'session/set_model' and m['params']['modelId'] == 'empty-medium':
        out({'id': m['id'], 'error': {'code': 1, 'message': 'quota exhausted'}})
    elif method == 'session/prompt':
        out({'id': 99, 'method': 'session/request_permission', 'params': {}})
        reply = json.loads(sys.stdin.readline())
        assert reply['result']['outcome']['outcome'] == 'cancelled'
        for t in ('{"a"', ': 1}'):
            out({'method': 'session/update', 'params': {'update': {'sessionUpdate': 'agent_message_chunk', 'content': {'text': t}}}})
        out({'id': m['id'], 'result': {'stopReason': 'end_turn'}})
    else: out({'id': m['id'], 'result': {}})
'''

FAKE_CODEX = r'''
import json, sys
a = sys.argv[1:]
if a == ['login', 'status']:
    print(open(__file__ + '.login').read(), file=sys.stderr); sys.exit()
model = a[a.index('--model') + 1]
if model == 'old': sys.exit('Error: Unknown feature flag: view_image')
assert a[a.index('--sandbox') + 1] == 'read-only' and '--ephemeral' in a and 'shell_tool' in a and 'model_reasoning_effort=medium' in a
pics = b' '.join(open(a[i + 1], 'rb').read() for i, x in enumerate(a) if x == '-i').decode()
def out(**o): print(json.dumps(o), flush=True)
def say(t): out(type='item.completed', item={'type': 'agent_message', 'text': t})
sys.stdin.read()
if model == 'empty': out(type='turn.failed', error={'message': "You've hit your usage limit."})
else: say('살펴보겠습니다'); say(pics)
'''


def test_codex():
    with tempfile.TemporaryDirectory() as tmp:
        fake = os.path.join(tmp, 'fake.py')
        with open(fake, 'w', encoding='utf-8') as f:
            f.write(FAKE_CODEX)
        ai_cli._command = lambda provider: [sys.executable, '-X', 'utf8', fake]
        ai_cli.WORK_ROOT = os.path.join(tmp, 'work')

        assert ai_cli.ask('codex', '', '', [b'one', b'two'], 'ok', 'medium') == 'one two', "그림 순서나 마지막 답이 다르다"
        for model, word in (('empty', '한도'), ('old', '업데이트')):
            try:
                ai_cli.ask('codex', '', '', [b'one'], model, 'medium')
                raise AssertionError(f"{model}: 멈추지 않았다")
            except ai_cli.AiStopError as e:
                assert word in str(e)
        assert os.listdir(ai_cli.WORK_ROOT) == [], "답안 그림이 담긴 임시 폴더가 남았다"

        for text, ok in (('Logged in using ChatGPT', True), ('Logged in using an API key - sk-***', False)):
            with open(fake + '.login', 'w') as f:
                f.write(text)
            assert ai_cli.is_logged_in('codex') is ok, "API 키 로그인은 쓰면 안 된다"


def test_antigravity_models():
    lines = ['gemini-4-carbon-medium\tGemini Carbon (Medium)', 'gemini-helium-medium\tGemini Helium (Medium)', 'gemini-helium-low\tGemini Helium (Low)',
             'gemini-pro-orchestrator-neon\tOrchestrator (Neon)', 'claude-opus-5-5-low\tClaude Opus 5.5 (Low)',
             'claude-sonnet-5-5-xhigh\tClaude Sonnet 5.5 (XHigh)', '안내 글']
    assert ai_cli._antigravity_models('\n'.join(lines)) == [
        ['gemini-helium', 'Gemini Helium', ['medium', 'low']]]


def test_gpt_models():
    items = [{'slug': s, 'display_name': s, 'visibility': v} for s, v in (
        ('gpt-6.3-astra', 'list'), ('gpt-6.2-sol', 'list'), ('gpt-7-luna', 'hide'), ('gpt-6.1-sol', 'list'), ('gpt-6-luna', 'list'))]
    assert [m[0] for m in ai_cli._newest(ai_cli._gpt_models(items))] == ['gpt-6.2-sol', 'gpt-6-luna'], "높은 모델·숨긴 모델·옛 판이 남았다"


def test_newest():
    ids = ['gemini-9-new', 'gemini-4-hydrogen', 'gemini-10-helium', 'gemini-helium', 'gemini-5-helium', 'gemini-4-neon', 'gemini-4.1-neon']
    assert [m[0] for m in ai_cli._newest([[i] for i in ids])] == ['gemini-4.1-neon', 'gemini-10-helium', 'gemini-4-hydrogen', 'gemini-9-new'], "새 판만, 똑똑한 순서로 남아야 한다"


def test_usage():
    text = ('Current session: 16% used · 1h of 5h · resets Dec 31, 11:40pm (Asia/Seoul)\n'
            'Current week (all models): 100% used · day 5 of 7 · resets Jan 2, 5pm (Asia/Seoul)\nCurrent week (Opus): 3% used\n  93%  Check')
    assert ai_cli._claude_usage(text, datetime(2026, 12, 31, 20)) == [
        {'name': '5시간 한도', 'left': 84, 'reset': datetime(2026, 12, 31, 23, 40).timestamp()},
        {'name': '일주일 한도', 'left': 0, 'reset': datetime(2027, 1, 2, 17).timestamp()}]
    assert ai_cli._claude_usage('Current session: 0% used', datetime.now()) == [{'name': '5시간 한도', 'left': 100, 'reset': None}]
    assert ai_cli._codex_usage({'primary': {'usedPercent': 9, 'windowDurationMins': 300, 'resetsAt': 5}, 'secondary': None}) == [
        {'name': '5시간 한도', 'left': 91, 'reset': 5}]
    buckets = [{'window': 'weekly', 'remaining_fraction': .447, 'reset_time': '2026-12-27T00:01:20Z'}, {'window': '5h', 'remaining_fraction': 1}]
    groups = [{'name': 'Claude and GPT models', 'buckets': []}, {'name': 'Gemini Models', 'buckets': buckets}]
    assert ai_cli._antigravity_usage({'command': {'data': {'groups': groups}}}) == [
        {'name': '5시간 한도', 'left': 100, 'reset': None}, {'name': '일주일 한도', 'left': 45, 'reset': 1798329680.0}]


def test_antigravity():
    with tempfile.TemporaryDirectory() as tmp:
        fake = os.path.join(tmp, 'fake.py')
        with open(fake, 'w', encoding='utf-8') as f:
            f.write(FAKE)
        ai_cli._command = lambda provider: [sys.executable, fake]
        ai_cli.WORK_ROOT = os.path.join(tmp, 'work')

        assert ai_cli.ask('antigravity', '', '', [b'jpg'], 'ok', 'medium') == '{"a": 1}'
        assert os.listdir(ai_cli.WORK_ROOT) == [], "답안 그림이 담긴 임시 폴더가 남았다"

        try:
            ai_cli.ask('antigravity', '', '', [b'jpg'], 'empty', 'medium')
            raise AssertionError("한도 소진인데 멈추지 않았다")
        except ai_cli.AiStopError as e:
            assert '한도' in str(e)
        assert os.listdir(ai_cli.WORK_ROOT) == []


def test_install():
    with tempfile.TemporaryDirectory() as tmp:
        exe = os.path.join(tmp, 'no-such-ai.exe')

        class Site(BaseHTTPRequestHandler):      # /ok 는 파일을 만들어 주는 설치 명령, 나머지는 없는 주소
            def do_GET(self):
                self.send_response(200 if self.path == '/ok' else 404)
                self.end_headers()
                self.wfile.write(f"Copy-Item $env:SystemRoot\\System32\\whoami.exe '{exe}'".encode())

            def log_message(self, *args):
                pass

        site = HTTPServer(('127.0.0.1', 0), Site)
        threading.Thread(target=site.serve_forever, daemon=True).start()
        ai_cli.NEW_CONSOLE = ai_cli.NO_WINDOW
        for path, ok in (('/fail', False), ('/ok', True)):
            ai_cli.TOOLS['claude'].update(exe='no-such-ai', paths=[exe], install=f'http://127.0.0.1:{site.server_port}{path}')
            ai_cli.open_install('claude')
            first = ai_cli.get_status('claude')
            assert first['installing'] and not first['installed'], "설치 중인 것을 몰랐다"
            ai_cli._installs['claude'].wait(30)
            done = ai_cli.get_status('claude')
            assert not done['installing'] and done['installed'] is ok and not done['logged_in'], f"{path}: 설치 결과를 잘못 알았다"
        site.shutdown()


def test_store_install():
    """스토어판은 [설치하기]를 눌러도 인터넷에서 받은 명령을 실행하지 않는다"""
    os.environ['GRADER_DATA_DIR'] = tempfile.mkdtemp()
    with open(os.path.join(os.environ['GRADER_DATA_DIR'], 'config.json'), 'w') as f:   # 이 파일이 없으면 옛 답안을 복사해 온다
        f.write('{}')
    import app
    app.updater.is_store = lambda: True
    app.ai_cli.open_install = lambda provider: sys.exit("스토어판에서 설치 명령을 실행했다")
    for provider in ai_cli.TOOLS:
        assert app.app.test_client().post(f'/api/ai_install/{provider}').json == {'status': 'guide'}


if __name__ == "__main__":
    test_antigravity_models()
    test_gpt_models()
    test_newest()
    test_usage()
    test_antigravity()
    test_codex()
    test_install()
    test_store_install()
    print("OK: AI 연결 로직 정상")
