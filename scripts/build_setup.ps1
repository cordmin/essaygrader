# 홈페이지(GitHub)에서 나눠 줄 설치 파일을 만든다. 이 판은 스스로 업데이트한다.
#   powershell -ExecutionPolicy Bypass -File scripts\build_setup.ps1 -Repo 계정/저장소
# 결과: Output\EssayGraderSetup.exe → GitHub 릴리스(v<버전>)에 이 이름 그대로 올린다.
param([Parameter(Mandatory)][ValidatePattern('^[\w.-]+/[\w.-]+$')][string]$Repo)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$ver = [regex]::Match((Get-Content version.py -Raw), "APP_VERSION = '(\d+\.\d+\.\d+)'").Groups[1].Value
if (-not $ver) { throw 'version.py 에서 버전을 찾지 못했습니다.' }
# 업데이트 창의 '업데이트 내역'은 이 파일에서 읽는다 (services\updater.py)
if (-not (Select-String RELEASE_NOTES.md -Pattern "^## v$ver$" -Quiet)) { throw "RELEASE_NOTES.md 에 v$ver 내용이 없습니다." }

python scripts\build_notices.py
if ($LASTEXITCODE) { throw '라이선스 목록을 만들지 못했습니다.' }
$env:UPDATE_REPO = $Repo
pyinstaller --noconfirm app.spec
$failed = $LASTEXITCODE
$env:UPDATE_REPO = ''
if ($failed) { throw 'exe 를 만들지 못했습니다.' }

$iscc = "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 이 없습니다. https://jrsoftware.org 에서 설치해 주세요.' }
& $iscc "/DMyAppVersion=$ver" installer.iss
if ($LASTEXITCODE) { throw '설치 파일을 만들지 못했습니다.' }
Write-Host "완료: Output\EssayGraderSetup.exe (v$ver)"
