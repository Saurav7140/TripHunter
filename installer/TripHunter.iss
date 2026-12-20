; TripHunter setup wizard (Inno Setup 6). Built by `npm run installer`, which packages the app first
; and passes the version from package.json.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
; Never change the AppId: Windows uses it to find the installed app for upgrades and uninstall.
AppId={{8F1FAEAA-F2DB-4A16-BBD9-6D6B97BE7A40}
AppName=TripHunter
AppVersion={#AppVersion}
AppPublisher=Saurav7140
AppPublisherURL=https://github.com/Saurav7140/TripHunter
AppSupportURL=https://github.com/Saurav7140/TripHunter/issues
AppUpdatesURL=https://github.com/Saurav7140/TripHunter/releases
; Per-user install without admin rights; the wizard offers all users too.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DefaultDirName={autopf}\TripHunter
DisableProgramGroupPage=yes
LicenseFile=..\LICENSE
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\TripHunter.exe
UninstallDisplayName=TripHunter
OutputDir=..\out\installer
OutputBaseFilename=TripHunter-Setup-{#AppVersion}
WizardStyle=modern
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\out\TripHunter-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; An upgrade replaces the app files wholesale, so files dropped by a newer Electron don't linger.
Type: filesandordirs; Name: "{app}\resources"
Type: filesandordirs; Name: "{app}\locales"

[Icons]
Name: "{autoprograms}\TripHunter"; Filename: "{app}\TripHunter.exe"
Name: "{autodesktop}\TripHunter"; Filename: "{app}\TripHunter.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\TripHunter.exe"; Description: "{cm:LaunchProgram,TripHunter}"; Flags: nowait postinstall skipifsilent
; Update now (Settings › About) runs the installer silently: reopen the app afterwards.
Filename: "{app}\TripHunter.exe"; Flags: nowait skipifnotsilent
