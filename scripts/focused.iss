[Setup]
AppId=Focused.Desktop.App
AppName=Focused
AppVersion={#FocusedVersion}
VersionInfoVersion={#FocusedVersion}.0
SetupIconFile=..\assets\focused.ico
DefaultDirName={%USERPROFILE}\Focused
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
DisableWelcomePage=yes
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputDir=..\release
OutputBaseFilename=FocusedSetup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
AppMutex=Local\LockInNativeRustSingleInstance
CloseApplications=no
RestartApplications=no
UninstallDisplayIcon={app}\Focused.exe

[Messages]
ReadyLabel1=Install Focused for this Windows account.
ReadyLabel2b=Setup adds Focused to your Start menu and keeps your tasks and settings.
FinishedHeadingLabel=Focused is ready
FinishedLabel=You can open Focused from the Start menu.
SetupAppRunningError=Focused is still running. When your session is over, quit Focused from the system tray and click OK to continue.

[Files]
Source: "..\src-rust\target\setup-tools\MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy
Source: "..\src-rust\target\release\focused.exe"; DestDir: "{app}"; DestName: "Focused.exe"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\Focused"; Filename: "{app}\Focused.exe"

[Run]
Filename: "{app}\Focused.exe"; Description: "Launch Focused"; Flags: nowait postinstall skipifsilent

[Code]
function HasWebView2(Root: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root,
    'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function WebView2Installed: Boolean;
begin
  Result := HasWebView2(HKLM32) or HasWebView2(HKCU);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExitCode: Integer;
begin
  Result := '';
  if WebView2Installed then Exit;

  WizardForm.PreparingLabel.Caption := 'Installing Microsoft Edge WebView2...';
  ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
  if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install',
      '', SW_HIDE, ewWaitUntilTerminated, ExitCode) or not WebView2Installed then
    Result := 'Focused needs Microsoft Edge WebView2. Check your internet connection and retry setup.';
end;
