[Setup]
AppId=Focused.Desktop.App
AppName=Focused
AppVersion={#FocusedVersion}
DefaultDirName={%USERPROFILE}\Focused
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
OutputDir=..\release
OutputBaseFilename=FocusedSetup
Compression=lzma2
WizardStyle=modern
AppMutex=Local\LockInNativeRustSingleInstance
CloseApplications=no
RestartApplications=no
UninstallDisplayIcon={app}\Focused.exe

[Files]
Source: "..\src-rust\target\release\focused.exe"; DestDir: "{app}"; DestName: "Focused.exe"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\Focused"; Filename: "{app}\Focused.exe"

[Run]
Filename: "{app}\Focused.exe"; Description: "Launch Focused"; Flags: nowait postinstall skipifsilent
