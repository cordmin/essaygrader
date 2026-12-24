"""함께 들어가는 외부 부품의 저작권 표시와 라이선스 전문을 모아 static/licenses.html 을 만든다.

설치된 파이썬 패키지 정보와 static/vendor/licenses/ 를 읽으므로 exe 를 만드는 컴퓨터에서 실행한다.
라이선스 글을 찾지 못한 부품이 있으면 멈춘다. 그때는 static/vendor/licenses/<이름>.txt 로 원문을 넣는다.
"""
import html
import re
import sys
from importlib.metadata import distribution
from pathlib import Path

from packaging.requirements import Requirement

ROOT = Path(__file__).resolve().parent.parent
VENDOR = ROOT / 'static' / 'vendor' / 'licenses'
BUILD_TOOLS = ['pyinstaller', 'pyinstaller-hooks-contrib']   # 실행 파일에 시작 코드가 들어간다

# static/vendor 에 직접 넣은 부품. 버전을 올리면 여기도 고친다. (이름, 버전, 라이선스, 글 파일)
STATIC = [
    ('Tailwind CSS', '3.4.17', 'MIT', 'tailwind'),
    ('Cropper.js', '1.5.13', 'MIT', 'cropperjs'),
    ('Chart.js', '4.6.3', 'MIT', 'chartjs'),
    ('KaTeX', '0.16.47', 'MIT', 'katex'),
    ('MathLive', '0.111.4', 'MIT', 'mathlive'),
    ('Lucide 아이콘', '', 'ISC', 'lucide'),
    ('Pretendard 글꼴', '1.3.9', 'OFL-1.1', 'pretendard'),
    ('Microsoft WebView2 SDK (pywebview에 포함)', '', 'BSD-3-Clause', 'webview2'),
    ('Inno Setup (설치 프로그램)', '', 'Inno Setup License', 'inno-setup'),
]


def vendor_text(name):
    path = VENDOR / f'{name}.txt'
    return path.read_text(encoding='utf-8-sig').strip() if path.exists() else ''


def read(path):
    raw = path.read_bytes()
    try:
        return raw.decode('utf-8').strip()
    except UnicodeDecodeError:   # 오래된 라이선스 글은 © 를 옛 방식으로 적어 둔 것이 있다
        return raw.decode('latin-1').strip()


def package(name):
    dist = distribution(name)
    meta = dist.metadata
    files = [f for f in dist.files or [] if re.search(r'\.dist-info[\\/](licenses[\\/]|[^\\/]*(LICEN[CS]E|COPYING|NOTICE|AUTHORS))', str(f), re.I)]
    text = '\n\n'.join(read(Path(f.locate())) for f in files) or vendor_text(re.sub(r'[-_.]+', '_', name.lower()))
    if not text:
        sys.exit(f'라이선스 글을 찾지 못함: {name} → static/vendor/licenses/ 에 원문을 넣으세요.')
    classifiers = [c.split(' :: ')[-1] for c in meta.get_all('Classifier') or [] if c.startswith('License ::')]
    kind = meta.get('License-Expression') or ((meta.get('License') or '').strip().splitlines() or [' / '.join(classifiers)])[0]
    return meta['Name'], dist.version, kind[:60], text


def runtime_packages():
    """requirements.txt 의 패키지와, 그 패키지들이 쓰는 패키지."""
    names, queue = [], (ROOT / 'requirements.txt').read_text(encoding='utf-8').split('\n')
    while queue:
        line = queue.pop(0).strip()
        if not line:
            continue
        req = Requirement(line)
        name = re.sub(r'[-_.]+', '-', req.name.lower())
        if req.marker and not req.marker.evaluate({'extra': ''}) or name in names:
            continue
        names.append(name)
        queue += distribution(name).requires or []
    return names


PAGE = '''<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>LICENSES</title>
<link rel="icon" href="logo.svg">
<link rel="stylesheet" href="legal.css">
</head>
<body>
<p>이 프로그램에는 아래 외부 부품이 함께 들어 있습니다. 저작권은 각 권리자에게 있으며, 부품마다 적힌 라이선스가 적용됩니다. 이름을 누르면 전문이 펼쳐집니다.</p>
{body}
</body>
</html>
'''


def main():
    python = ('Python', '.'.join(map(str, sys.version_info[:3])), 'PSF-2.0',
              (Path(sys.base_prefix) / 'LICENSE.txt').read_text(encoding='utf-8').strip())
    entries = [python, *map(package, runtime_packages()), *((n, v, k, vendor_text(f)) for n, v, k, f in STATIC), *map(package, BUILD_TOOLS)]
    missing = [n for n, _, _, text in entries if not text]
    if missing:
        sys.exit(f'라이선스 글이 비어 있음: {missing}')
    body = '\n'.join(f'<details><summary><b>{html.escape(n)}</b> {html.escape(v)} · {html.escape(k)}</summary><pre>{html.escape(t)}</pre></details>'
                     for n, v, k, t in entries)
    (ROOT / 'static' / 'licenses.html').write_text(PAGE.format(body=body), encoding='utf-8', newline='\n')
    print(f'ok: {len(entries)}개')


if __name__ == '__main__':
    main()
