# Microsoft Store 에 올릴 .msix 를 만든다. 서명은 스토어가 한다.
#   powershell -ExecutionPolicy Bypass -File scripts\build_store.ps1
# 결과: Output\서논술형채점_<버전>.msix
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$ver = [regex]::Match((Get-Content version.py -Raw), "APP_VERSION = '(\d+\.\d+\.\d+)'").Groups[1].Value
if (-not $ver) { throw 'version.py 에서 버전을 찾지 못했습니다.' }
$manifest = Get-Content msix\AppxManifest.xml -Raw -Encoding UTF8
if ($manifest -match 'PRODUCT-NAME-HERE') { throw '파트너 센터에서 제품 이름을 예약한 뒤 msix\AppxManifest.xml 의 PRODUCT-NAME-HERE 를 제품 ID 값으로 바꿔 주세요.' }

python scripts\build_notices.py
if ($LASTEXITCODE) { throw '라이선스 목록을 만들지 못했습니다.' }
$env:UPDATE_REPO = ''   # 스토어판은 스토어가 업데이트한다
pyinstaller --noconfirm app.spec
if ($LASTEXITCODE) { throw 'exe 를 만들지 못했습니다.' }

$layout = 'build\msix'
Remove-Item $layout -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $layout, Output -Force | Out-Null
Copy-Item 'dist\서논술형채점프로그램.exe' $layout
Copy-Item msix\Assets $layout -Recurse
$manifest -replace 'Version="0\.0\.0\.0"', "Version=`"$ver.0`"" | Set-Content "$layout\AppxManifest.xml" -Encoding UTF8

$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" | Sort-Object FullName | Select-Object -Last 1
if (-not $makeappx) { throw 'makeappx.exe 가 없습니다. Windows SDK 를 설치해 주세요.' }
& $makeappx.FullName pack /d $layout /p "Output\서논술형채점_$ver.msix" /o
if ($LASTEXITCODE) { throw '.msix 를 만들지 못했습니다.' }
Write-Host "완료: Output\서논술형채점_$ver.msix"
