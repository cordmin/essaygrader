"""
AI에 채점을 맡기고 답을 받아 오는 연결 서비스

사용자 PC에 깔린 공식 프로그램(코덱스·클로드 코드·안티그래비티)을 고치지 않고 그대로 실행만 한다.
없으면 AI 회사가 공식 안내에 적어 둔 설치 명령을 실행해 준다. 그 프로그램들의 로그인 정보는 읽거나 저장하지 않는다.
"""

import base64
import glob
import json
import logging
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from datetime import datetime
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

TIMEOUT_SEC = 180
NO_WINDOW = getattr(subprocess, 'CREATE_NO_WINDOW', 0)
NEW_CONSOLE = getattr(subprocess, 'CREATE_NEW_CONSOLE', 0)
# 학생 답안 그림이 잠시 머무는 곳. 답을 받을 때마다 지우고, 프로그램 시작 때 한 번 더 비운다.
WORK_ROOT = os.path.join(tempfile.gettempdir(), 'essay_grader_ai')

TOOLS: Dict[str, Dict[str, Any]] = {
    'antigravity': {
        'label': 'Gemini(안티그래비티)', 'exe': 'agy', 'install': 'https://antigravity.google/cli/install.ps1',
        'paths': [r'%LOCALAPPDATA%\agy\bin\agy.exe'],
        'status': ['login', '--status'], 'login': ['login'],
    },
    'claude': {
        'label': 'Claude(코드)', 'exe': 'claude', 'install': 'https://claude.ai/install.ps1',
        # 마지막 줄은 클로드 데스크톱 앱에 딸려 온 것 (판올림 때마다 폴더 이름이 바뀜)
        'paths': [r'%USERPROFILE%\.local\bin\claude.exe',
                  r'%LOCALAPPDATA%\Claude-Data\*\claude-code\*\*\claude.exe'],
        'status': ['auth', 'status'], 'login': ['auth', 'login'],
    },
    'codex': {
        'label': 'ChatGPT(코덱스)', 'exe': 'codex', 'install': 'https://chatgpt.com/codex/install.ps1',
        # 마지막 줄은 챗GPT 데스크톱 앱에 딸려 온 것 (판올림 때마다 폴더 이름이 바뀜)
        'paths': [r'%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe',
                  r'%LOCALAPPDATA%\OpenAI\Codex\bin\*\codex.exe'],
        'status': ['login', 'status'], 'login': ['login'],
    },
}
_installs: Dict[str, subprocess.Popen] = {}   # [설치하기]로 띄운 설치 창
EFFORTS = ['low', 'medium', 'high', 'xhigh']   # 추론 정도: 뒤로 갈수록 꼼꼼하고 느리다
# 모델 = [이름표, 화면 이름, 고를 수 있는 추론 정도]. 제미나이 카본과 GPT 아스트라는 채점에 필요 없어 뺀다.
CLAUDE_MODELS = [['opus', 'Claude Opus', EFFORTS], ['sonnet', 'Claude Sonnet', EFFORTS], ['haiku', 'Claude Haiku', EFFORTS]]
SMART_FIRST = ['opus', 'sonnet', 'haiku', 'sol', 'terra', 'luna', 'neon', 'helium', 'hydrogen']   # 회사마다 똑똑한 것부터. 모르는 종류는 맨 아래
# 코덱스가 '그림 보고 답하기'만 하도록 끄는 기능: 명령 실행, 파일·인터넷 보기, 다른 프로그램 다루기
CODEX_OFF = ['shell_tool', 'unified_exec', 'view_image', 'apps', 'plugins', 'browser_use', 'computer_use',
             'image_generation', 'hooks', 'multi_agent']


class AiStopError(RuntimeError):
    """다시 시도해도 소용없는 상태 (설치 안 됨, 로그인 안 됨, 사용 한도 소진)"""


def find_tool(provider: str) -> Optional[str]:
    tool = TOOLS[provider]
    found = shutil.which(tool['exe'])
    if found:
        return found
    for pattern in tool['paths']:
        hits = glob.glob(os.path.expandvars(pattern))
        if hits:
            return max(hits, key=os.path.getmtime)
    return None


def _command(provider: str) -> List[str]:
    exe = find_tool(provider)
    if not exe:
        raise AiStopError(f"{TOOLS[provider]['label']} 연결 도구가 이 컴퓨터에 없습니다.")
    return [exe]


def _env() -> Dict[str, str]:
    """API 키가 섞여 들어가 구독 대신 요금이 나가는 일을 막는다."""
    return {k: v for k, v in os.environ.items()
            if k.upper() in ('CLAUDE_CONFIG_DIR', 'CODEX_HOME')
            or not re.match(r'(CLAUDE|ANTHROPIC|GEMINI|GOOGLE_API|OPENAI|CODEX)', k.upper())}


def _run(cmd: List[str], timeout: int, **kwargs) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, encoding='utf-8', errors='replace',
                          env=_env(), timeout=timeout, creationflags=NO_WINDOW, **kwargs)


def is_logged_in(provider: str) -> bool:
    try:
        cmd = _command(provider) + TOOLS[provider]['status']
        done = _run(cmd, 20, stdin=subprocess.DEVNULL)
        # 코덱스에 API 키로 로그인돼 있으면 쓸 때마다 요금이 나가므로 구독 로그인으로 치지 않는다
        return done.returncode == 0 and not (provider == 'codex' and 'API key' in done.stdout + done.stderr)
    except (AiStopError, OSError, subprocess.TimeoutExpired) as e:
        logger.warning(f"[AI 연결] {provider} 로그인 확인 실패: {e}")
        return False


def get_status(provider: str) -> Dict[str, Any]:
    """설정 화면용: 설치·로그인 여부와 고를 수 있는 모델 목록"""
    installing = is_installing(provider)
    installed = not installing and find_tool(provider) is not None
    logged_in = installed and is_logged_in(provider)
    models = CLAUDE_MODELS if provider == 'claude' else []
    if logged_in and provider != 'claude':
        try:
            if provider == 'codex':
                out = _run(_command(provider) + ['debug', 'models'], 30, stdin=subprocess.DEVNULL).stdout
                models = _gpt_models(json.loads(out)['models'])
            else:
                models = _antigravity_models(_run(_command(provider) + ['models'], 30, stdin=subprocess.DEVNULL).stdout)
        except (RuntimeError, OSError, subprocess.TimeoutExpired, ValueError, KeyError) as e:
            logger.warning(f"[AI 연결] 모델 목록 불러오기 실패: {e}")
            logged_in = is_logged_in(provider)
    return {'installing': installing, 'installed': installed, 'logged_in': logged_in, 'models': _newest(models)}


def _newest(models: List[List[Any]]) -> List[List[Any]]:
    """종류(테라·헬륨 등)마다 판 번호가 가장 높은 것 하나씩, 똑똑한 순서로. AI 회사가 새 판을 내면 저절로 새것만 남는다."""
    kinds = {m[0].rsplit('-', 1)[-1]: m for m in sorted(models, key=lambda m: [int(n) for n in re.findall(r'\d+', m[0])])}
    return sorted(kinds.values(), key=_rank)


def _rank(model: List[Any]) -> int:
    return next((i for i, kind in enumerate(SMART_FIRST) if kind in model[0]), len(SMART_FIRST))


def _gpt_models(items: List[Dict[str, Any]]) -> List[List[Any]]:
    """그림을 볼 수 있는 모델만. 가장 높은 아스트라는 뺀다."""
    return [[m['slug'], m['display_name'], EFFORTS] for m in items
            if m['visibility'] == 'list' and 'astra' not in m['slug'] and 'image' in m.get('input_modalities', ['image'])]


def _antigravity_models(text: str) -> List[List[Any]]:
    """'gemini-helium-low<탭>Gemini Helium (Low)' 같은 줄들을 모델별로 묶는다. 클로드 모델, 가장 높은 카본, 추론 정도가 없는 오케스트레이터는 뺀다."""
    models: Dict[str, List[Any]] = {}
    for line in text.splitlines():
        m = re.fullmatch(rf"(\S+)-({'|'.join(EFFORTS)})\t(.+) \(\w+\)", line.strip())
        if m and not re.search('claude|carbon', m[1]):
            models.setdefault(m[1], [m[1], m[3], []])[2].append(m[2])
    return list(models.values())


def get_usage(provider: str) -> List[Dict[str, Any]]:
    """남은 사용량 [{name, left: 남은 %, reset: 다시 채워지는 때(초) 또는 None}]. 묻기만 하므로 한도는 줄지 않는다."""
    if provider == 'antigravity':
        out = _run(_command(provider) + ['-p', '/usage', '--output-format', 'json', '--no-server', '--print-timeout', '30s'],
                   60, stdin=subprocess.DEVNULL, cwd=tempfile.gettempdir()).stdout
        return _antigravity_usage(json.loads(out))
    if provider == 'claude':
        out = _run(_command(provider) + ['-p', '/usage', '--output-format', 'json', '--tools', '', '--strict-mcp-config',
                                         '--setting-sources', '', '--no-session-persistence'],
                   60, stdin=subprocess.DEVNULL, cwd=tempfile.gettempdir()).stdout
        return _claude_usage(json.loads(out)['result'], datetime.now())
    if provider == 'codex':
        return _codex_usage(_codex_limits())
    raise ValueError(f"알 수 없는 AI 종류: {provider}")


def _antigravity_usage(answer: Dict[str, Any]) -> List[Dict[str, Any]]:
    group = next(g for g in answer['command']['data']['groups'] if 'Gemini' in g['name'])
    return [{'name': '5시간 한도' if b['window'] == '5h' else '일주일 한도', 'left': round(b['remaining_fraction'] * 100),
             'reset': datetime.fromisoformat(b['reset_time']).timestamp() if b.get('reset_time') else None}
            for b in sorted(group['buckets'], key=lambda b: b['window'] != '5h')]


def _claude_usage(text: str, now: datetime) -> List[Dict[str, Any]]:
    """'Current session: 16% used · … · resets Dec 25, 1:40am (Asia/Seoul)' 같은 글에서 뽑는다"""
    rows = []
    for kind, used, reset in re.findall(r'^Current (session|week \(all models\)): (\d+)% used(?:.*resets ([^(\n]+))?', text, re.M):
        when = None
        for form in ('%Y %b %d, %I:%M%p', '%Y %b %d, %I%p'):
            try:
                when = datetime.strptime(f'{now.year} {reset.strip()}', form)
            except ValueError:
                continue
            if (when - now).days < -180:      # 연말에 본 다음 해 1월
                when = when.replace(year=now.year + 1)
        rows.append({'name': '5시간 한도' if kind == 'session' else '일주일 한도', 'left': 100 - int(used),
                     'reset': when and when.timestamp()})
    if not rows:
        raise ValueError(f"클로드 사용량 글을 읽지 못함: {text[:80]}")
    return rows


def _codex_usage(limits: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [{'name': '일주일 한도' if w['windowDurationMins'] >= 10080 else f"{w['windowDurationMins'] // 60}시간 한도",
             'left': 100 - round(w['usedPercent']), 'reset': w.get('resetsAt')}
            for w in (limits.get('primary'), limits.get('secondary')) if w]


def _codex_limits() -> Dict[str, Any]:
    proc = subprocess.Popen(_command('codex') + ['app-server'], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, encoding='utf-8', errors='replace', env=_env(),
                            cwd=tempfile.gettempdir(), creationflags=NO_WINDOW)
    timer = threading.Timer(30, proc.kill)
    timer.start()
    try:
        for message in ({'id': 0, 'method': 'initialize', 'params': {'clientInfo': {
                            'name': 'essay_grader', 'title': 'essay-grader', 'version': '1.0'}}},
                        {'method': 'initialized'}, {'id': 1, 'method': 'account/rateLimits/read'}):
            proc.stdin.write(json.dumps(message) + '\n')
        proc.stdin.flush()
        for line in proc.stdout:
            answer = json.loads(line)
            if answer.get('id') == 1:
                return answer['result']['rateLimits']
        raise RuntimeError("코덱스가 사용량을 알려 주지 않고 꺼졌습니다.")
    finally:
        timer.cancel()
        proc.kill()
        proc.wait()


def is_installing(provider: str) -> bool:
    return provider in _installs and _installs[provider].poll() is None


def open_install(provider: str) -> None:
    """공식 설치 명령을 새 창에서 실행한다. 다 되었는지는 get_status로 확인한다."""
    if is_installing(provider):
        return
    guide = f"{TOOLS[provider]['label']} 설치 중입니다. 몇 분 걸릴 수 있습니다. 끝나면 이 창은 저절로 닫힙니다."
    _installs[provider] = subprocess.Popen(
        ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
         f"Write-Host '{guide}'; irm {TOOLS[provider]['install']} | iex"],
        env={**_env(), 'CODEX_NON_INTERACTIVE': '1'}, creationflags=NEW_CONSOLE)   # 코덱스가 끝에 영어로 되묻지 않게 한다


def open_login(provider: str) -> None:
    """공식 로그인 창을 띄운다. 로그인은 사용자가 직접 한다."""
    subprocess.Popen(_command(provider) + TOOLS[provider]['login'], env=_env(), creationflags=NEW_CONSOLE)


def clear_work_root() -> None:
    shutil.rmtree(WORK_ROOT, ignore_errors=True)


def ask(provider: str, system: str, prompt: str, jpegs: List[bytes], model: str, effort: str) -> str:
    """답안 그림들과 지시문을 보내고 AI가 쓴 글을 그대로 돌려준다."""
    os.makedirs(WORK_ROOT, exist_ok=True)
    work = tempfile.mkdtemp(dir=WORK_ROOT)
    send = {'antigravity': _ask_antigravity, 'claude': _ask_claude, 'codex': _ask_codex}[provider]
    try:
        return send(work, system, prompt, jpegs, model, effort)
    except AiStopError:
        raise
    except Exception as e:
        if re.search(r'limit|quota|exhausted', str(e), re.I):
            logger.warning(f"[AI 연결] {provider} 사용 한도: {e}")
            raise AiStopError(f"{TOOLS[provider]['label']} 사용 한도를 다 썼습니다. 한도가 풀린 뒤 이어서 채점해 주세요.") from e
        if not is_logged_in(provider):
            raise AiStopError(f"{TOOLS[provider]['label']} 로그인이 필요합니다.") from e
        raise
    finally:
        _remove(work)


def _remove(folder: str) -> None:
    for _ in range(10):   # 방금 끝난 프로그램이 파일을 놓을 때까지 잠깐 기다린다
        shutil.rmtree(folder, ignore_errors=True)
        if not os.path.exists(folder):
            return
        time.sleep(0.2)
    logger.warning(f"[AI 연결] 임시 폴더를 지우지 못했습니다 (다음 시작 때 다시 지움): {folder}")


def _ask_claude(work: str, system: str, prompt: str, jpegs: List[bytes], model: str, effort: str) -> str:
    content: List[Dict[str, Any]] = []
    for i, jpeg in enumerate(jpegs, 1):
        content += [{'type': 'text', 'text': f'[그림 {i}]'},
                    {'type': 'image', 'source': {'type': 'base64', 'media_type': 'image/jpeg',
                                                 'data': base64.b64encode(jpeg).decode()}}]
    message = {'type': 'user', 'parent_tool_use_id': None, 'message': {
        'role': 'user', 'content': content + [{'type': 'text', 'text': prompt}]}}
    # 도구·개인 설정·기록 저장을 모두 꺼서 '그림 보고 답하기'만 하게 한다
    done = _run(_command('claude') + [
        '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
        '--model', model, '--effort', effort, '--system-prompt', system, '--tools', '', '--strict-mcp-config',
        '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence',
    ], TIMEOUT_SEC, input=json.dumps(message) + '\n', cwd=work)
    for line in reversed(done.stdout.splitlines()):
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get('type') == 'result':
            if event.get('is_error'):
                raise RuntimeError(str(event.get('result') or event.get('subtype'))[:300])
            return event.get('result') or ''
    raise RuntimeError(f"클로드 응답 없음 (종료 {done.returncode}): {done.stderr[:300]}")


def _ask_codex(work: str, system: str, prompt: str, jpegs: List[bytes], model: str, effort: str) -> str:
    guide = os.path.join(work, 'guide.txt')
    with open(guide, 'w', encoding='utf-8') as f:
        f.write(f"{system}\n도구는 쓰지 말고 그림만 보고 답하십시오.")
    options = ['-c', f'model_instructions_file={guide}', '-c', 'web_search=disabled', '-c', f'model_reasoning_effort={effort}']
    for name in CODEX_OFF:
        options += ['--disable', name]
    for i, jpeg in enumerate(jpegs, 1):
        path = os.path.join(work, f'{i}.jpg')
        with open(path, 'wb') as f:
            f.write(jpeg)
        options += ['-i', path]
    # 개인 설정·기록 저장을 끄고, 파일은 읽기만 되게 막는다
    done = _run(_command('codex') + [
        'exec', '--json', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check',
        '--sandbox', 'read-only', '--model', model, *options, '-',
    ], TIMEOUT_SEC, input=f"붙인 그림은 순서대로 [그림 1]~[그림 {len(jpegs)}]입니다.\n\n{prompt}", cwd=work)
    answer = error = ''
    for line in done.stdout.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get('type') == 'turn.failed':
            error = event['error']['message']
        elif event.get('type') == 'item.completed' and event['item'].get('type') == 'agent_message':
            answer = event['item']['text']      # 마지막 글이 최종 답
    if error or not answer:
        reason = (error or done.stderr)[-300:]
        if re.search(r'unknown feature|unexpected argument|newer version', reason, re.I):
            logger.error(f"[AI 연결] 코덱스 판이 맞지 않음: {reason}")
            raise AiStopError("코덱스가 오래된 버전입니다. 코덱스(챗GPT 앱)를 업데이트한 뒤 다시 채점해 주세요.")
        raise RuntimeError(f"코덱스 응답 없음 (종료 {done.returncode}): {reason}")
    return answer


def _ask_antigravity(work: str, system: str, prompt: str, jpegs: List[bytes], model: str, effort: str) -> str:
    # 기록 폴더를 임시 폴더로 돌려 답안 그림이 PC에 쌓이지 않게 하고, 도구는 매번 허락을 묻게 한 뒤 모두 거절한다
    home, cwd = os.path.join(work, 'home'), os.path.join(work, 'cwd')
    os.makedirs(os.path.join(home, 'antigravity-cli'))
    os.makedirs(cwd)
    with open(os.path.join(home, 'antigravity-cli', 'settings.json'), 'w', encoding='utf-8') as f:
        json.dump({'toolPermission': 'strict'}, f)

    proc = subprocess.Popen(
        _command('antigravity') + ['acp', '--sandbox', '--disable-telemetry', '--gemini-dir', home],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        encoding='utf-8', errors='replace', cwd=cwd, env=_env(), creationflags=NO_WINDOW)
    timer = threading.Timer(TIMEOUT_SEC, proc.kill)
    timer.start()
    chunks: List[str] = []

    def send(payload: Dict[str, Any]) -> None:
        proc.stdin.write(json.dumps({'jsonrpc': '2.0', **payload}) + '\n')
        proc.stdin.flush()

    def call(method: str, params: Dict[str, Any]) -> Dict[str, Any]:
        send({'id': method, 'method': method, 'params': params})
        for line in proc.stdout:
            try:
                msg = json.loads(line)
            except ValueError:
                continue
            if 'method' in msg and 'id' in msg:      # AI가 도구 사용 등을 부탁함 → 거절
                logger.warning(f"[AI 연결] 안티그래비티의 요청을 거절함: {msg['method']}")
                if msg['method'] == 'session/request_permission':
                    send({'id': msg['id'], 'result': {'outcome': {'outcome': 'cancelled'}}})
                else:
                    send({'id': msg['id'], 'error': {'code': -32601, 'message': 'not supported'}})
            elif 'method' in msg:
                update = (msg.get('params') or {}).get('update') or {}
                if update.get('sessionUpdate') == 'agent_message_chunk':
                    chunks.append(update.get('content', {}).get('text', ''))
            elif msg.get('id') == method:
                if 'error' in msg:
                    raise RuntimeError(json.dumps(msg['error'], ensure_ascii=False)[:300])
                return msg.get('result') or {}
        raise RuntimeError("안티그래비티가 답을 끝내지 못하고 꺼졌습니다.")

    try:
        call('initialize', {'protocolVersion': 1, 'clientCapabilities': {},
                            'clientInfo': {'name': 'essay-grader', 'version': '1.0'}})
        session = call('session/new', {'cwd': cwd, 'mcpServers': []})['sessionId']
        call('session/set_model', {'sessionId': session, 'modelId': f'{model}-{effort}'})
        content: List[Dict[str, Any]] = []
        for i, jpeg in enumerate(jpegs, 1):
            content += [{'type': 'text', 'text': f'[그림 {i}]'},
                        {'type': 'image', 'mimeType': 'image/jpeg', 'data': base64.b64encode(jpeg).decode()}]
        call('session/prompt', {'sessionId': session, 'prompt': content + [
            {'type': 'text', 'text': f"{system}\n도구는 쓰지 말고 그림만 보고 답하십시오.\n\n{prompt}"}]})
        return ''.join(chunks)
    finally:
        timer.cancel()
        proc.kill()
        proc.wait()
