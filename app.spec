# -*- mode: python ; coding: utf-8 -*-
import os

# static/uploads 에는 예전 판이 저장한 학생 답안이 있다. 프로그램에 절대 넣지 않는다.
datas = [('templates', 'templates'), ('icon.ico', '.')]
for name in os.listdir('static'):
    if name != 'uploads':
        path = os.path.join('static', name)
        datas.append((path, path if os.path.isdir(path) else 'static'))

# 홈페이지판(scripts/build_setup.ps1)만 업데이트를 받을 저장소 이름을 넣는다. 없으면 스토어판이다.
if os.environ.get('UPDATE_REPO'):
    os.makedirs('build', exist_ok=True)
    with open('build/update_repo.txt', 'w', encoding='utf-8') as f:
        f.write(os.environ['UPDATE_REPO'])
    datas.append(('build/update_repo.txt', '.'))

a = Analysis(
    ['app.py'],
    pathex=[],
    binaries=[],
    datas=datas,
    hiddenimports=[
        'webview.platforms.winforms',
        'webview.platforms.edgechromium',
        'openpyxl.cell._writer'
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    # 미사용인데 딸려오는 대형 패키지 제거 (scipy→torch 200MB, pandas+numpy 130MB)
    excludes=[
        'torch', 'torchvision', 'functorch', 'scipy', 'matplotlib', 'IPython', 'tkinter',
        'pandas', 'numpy', 'sqlite3', 'unittest', 'pydoc_data',
        'lxml', 'aiohttp', 'yaml', 'fitz', 'pymupdf', 'tzdata',
        # 앱은 PIL로 PNG/JPEG 열기 + ImageEnhance만 사용. AVIF(7.9MB)·FreeType(2.2MB) 등은 불필요
        'PIL.AvifImagePlugin', 'PIL._avif', 'PIL.ImageFont', 'PIL.ImageDraw', 'PIL._imagingft',
        'PIL.WebPImagePlugin', 'PIL._webp', 'PIL.ImageCms', 'PIL._imagingcms',
        'PIL.ImageTk', 'PIL.ImageQt', 'PIL._imagingtk',
    ],
    noarchive=False,
    optimize=2,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='서논술형채점프로그램',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    # UPX가 건드리면 로딩이 깨지는 런타임/시스템 DLL은 제외
    upx_exclude=['vcruntime140.dll', 'python3.dll', 'ucrtbase.dll', 'api-ms-win-*.dll'],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon='icon.ico',
)
