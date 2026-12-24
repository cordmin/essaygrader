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
Source: "dist\{#MyAppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"; Tasks: desktopicon
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"

[Run]
; 처음 설치: 마지막 화면의 '실행' 체크. 업데이트(조용한 설치): 끝나면 바로 다시 켠다.
Filename: "{app}\{#MyAppExe}"; Description: "프로그램 실행"; Flags: nowait postinstall skipifsilent
Filename: "{app}\{#MyAppExe}"; Flags: nowait skipifnotsilent

[Code]
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep <> usPostUninstall) or UninstallSilent then Exit;
  // 되살릴 수 없으므로 기본 선택은 '아니요'이고, 사용자가 고를 때만 지운다.
  if MsgBox('이 컴퓨터에 남은 학생 답안, 채점 결과, 설정도 함께 지울까요?' + #13#10 + #13#10 +
      '지운 자료는 되살릴 수 없습니다. 직접 저장한 파일은 지워지지 않습니다.',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    DelTree(ExpandConstant('{userappdata}\서논술형채점'), True, True, True);
end;
