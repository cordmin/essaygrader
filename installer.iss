; 홈페이지판 설치 파일 (Inno Setup 6). scripts\build_setup.ps1 이 부른다.
; 관리자 권한 없이 사용자 폴더에 설치한다. 그래야 업데이트할 때 확인 창이 뜨지 않는다.

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif
#define MyAppName "서논술형 채점"
#define MyAppExe "서논술형채점프로그램.exe"

[Setup]
; AppId 는 바꾸면 안 된다. 바꾸면 업데이트가 아니라 다른 프로그램으로 따로 설치된다.
AppId={{57C6A0EF-028C-4CC7-AF8C-8353F7F80009}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher=LEE KYUNG MIN
DefaultDirName={autopf}\서논술형채점
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=Output
; services\updater.py 의 SETUP_ASSET 과 같아야 한다.
OutputBaseFilename=EssayGraderSetup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExe}
Compression=lzma2
SolidCompression=yes
CloseApplications=force
RestartApplications=no
WizardStyle=modern

[Languages]
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "바탕화면에 바로가기 만들기"; GroupDescription: "바로가기 설정:"

[Files]
; 업데이트할 때 띄우는 설치 안내 창 (설치 폴더에는 넣지 않는다)
Source: "scripts\update-progress.ps1"; Flags: dontcopy
Source: "icon.ico"; Flags: dontcopy
Source: "msix\Assets\Square44x44Logo.targetsize-256_altform-unplated.png"; Flags: dontcopy
Source: "dist\{#MyAppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"; Tasks: desktopicon
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"

[Run]
; 처음 설치: 마지막 화면의 '실행' 체크. 업데이트(조용한 설치): 끝나면 바로 다시 켠다.
Filename: "{app}\{#MyAppExe}"; Description: "프로그램 실행"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#MyAppExe}"; Flags: nowait skipifnotsilent

[Code]
function GetCurrentProcessId: LongWord;
  external 'GetCurrentProcessId@kernel32.dll stdcall';

// 업데이트(조용한 설치)는 화면이 없다. 설치부터 프로그램이 다시 열릴 때까지 따로 안내 창을 띄운다.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  Dir, PowerShellPath, Parameters: string;
begin
  Result := '';
  if not WizardSilent then Exit;
  try
    // 설치가 먼저 끝나 임시 폴더가 지워져도 안내 창이 파일을 읽을 수 있게 자료 폴더로 옮긴다.
    Dir := ExpandConstant('{userappdata}\서논술형채점');
    ForceDirectories(Dir);
    ExtractTemporaryFile('update-progress.ps1');
    ExtractTemporaryFile('icon.ico');
    ExtractTemporaryFile('Square44x44Logo.targetsize-256_altform-unplated.png');
    if not FileCopy(ExpandConstant('{tmp}\update-progress.ps1'), Dir + '\update-progress.ps1', False) then
      RaiseException('업데이트 안내 파일을 준비하지 못했습니다.');
    FileCopy(ExpandConstant('{tmp}\icon.ico'), Dir + '\icon.ico', False);
    FileCopy(ExpandConstant('{tmp}\Square44x44Logo.targetsize-256_altform-unplated.png'), Dir + '\icon.png', False);
    Parameters := '-NoProfile -NonInteractive -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File ' +
      AddQuotes(Dir + '\update-progress.ps1') + ' -InstallerPid ' + IntToStr(GetCurrentProcessId) +
      ' -AppPath ' + AddQuotes(ExpandConstant('{app}\{#MyAppExe}')) + ' -Version {#MyAppVersion}';
    if IsWin64 then
      PowerShellPath := ExpandConstant('{sysnative}\WindowsPowerShell\v1.0\powershell.exe')
    else
      PowerShellPath := ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe');
    if not Exec(PowerShellPath, Parameters, '', SW_HIDE, ewNoWait, ResultCode) then
      Log('업데이트 안내 창 실행 실패: ' + IntToStr(ResultCode));
  except
    Log('업데이트 안내 창 준비 실패: ' + GetExceptionMessage);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep <> usPostUninstall) or UninstallSilent then Exit;
  // 되살릴 수 없으므로 기본 선택은 '아니요'이고, 사용자가 고를 때만 지운다.
  if MsgBox('이 컴퓨터에 남은 학생 답안, 채점 결과, 설정도 함께 지울까요?' + #13#10 + #13#10 +
      '지운 자료는 되살릴 수 없습니다. 직접 저장한 파일은 지워지지 않습니다.',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    DelTree(ExpandConstant('{userappdata}\서논술형채점'), True, True, True);
end;
