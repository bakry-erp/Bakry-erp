#define AppName "Bakry ERP"
#define AppVersion "9.4.18.62"
#define AppPublisher "Bakry ERP"
#define AppExeName "BakryERP.exe"
#ifndef TargetArch
  #define TargetArch "x64"
#endif
#ifndef TargetOS
  #define TargetOS "modern"
#endif

; PyInstaller's COLLECT directory differs between modern Windows and Win7.
; Keep the installer source aligned with the output directory of each spec.
#if TargetOS == "win7"
  #define AppDistDir "..\\dist\\BakryERP-Windows7"
#else
  #define AppDistDir "..\\dist\\BakryERP"
#endif

#if TargetOS == "win7"
  #if TargetArch == "x86"
    #define SetupBaseName "BakryERP-Setup-Windows7-x86-V9.4.18-R6.2"
  #else
    #define SetupBaseName "BakryERP-Setup-Windows7-x64-V9.4.18-R6.2"
  #endif
#else
  #if TargetArch == "x86"
    #define SetupBaseName "BakryERP-Setup-x86-V9.4.18-R6.2"
  #else
    #define SetupBaseName "BakryERP-Setup-x64-V9.4.18-R6.2"
  #endif
#endif

[Setup]
AppId={{2D6A89A8-7C01-4CC1-A0B9-B4C0B7CE9485}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\Bakry ERP
DefaultGroupName=Bakry ERP
DisableProgramGroupPage=yes
OutputDir=output
OutputBaseFilename={#SetupBaseName}
SetupIconFile=..\icons\bakry-erp.ico
UninstallDisplayIcon={app}\{#AppExeName}
; A 32-bit application installer remains compatible with both x86 and x64 Windows.
; Restrict only the x64 package and install it in native 64-bit mode.
#if TargetArch == "x64"
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif
PrivilegesRequired=admin
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
Uninstallable=yes
#if TargetOS == "win7"
MinVersion=6.1sp1
#else
MinVersion=10.0
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"; Flags: checkedonce

[Dirs]
Name: "{app}\_internal"; Attribs: hidden system
Name: "{app}\_internal\resources"; Attribs: hidden system
Name: "{app}\resources"; Attribs: hidden system
Name: "{app}\database"; Attribs: hidden system
Name: "{app}\database\sqlite"; Attribs: hidden system

[Files]
Source: "{#AppDistDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\runtime\NDP48-x86-x64-AllOS-ENU.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall
Source: "..\runtime\MicrosoftEdgeWebView2RuntimeInstaller.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{group}\Bakry ERP"; Filename: "{app}\{#AppExeName}"; WorkingDir: "{app}"
Name: "{autodesktop}\Bakry ERP"; Filename: "{app}\{#AppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{tmp}\NDP48-x86-x64-AllOS-ENU.exe"; Parameters: "/q /norestart"; StatusMsg: "Preparing Microsoft .NET Framework 4.8..."; Flags: waituntilterminated runhidden; Check: not IsNet48Installed; AfterInstall: VerifyNet48Installed
#if TargetOS == "win7"
Filename: "{tmp}\MicrosoftEdgeWebView2RuntimeInstaller.exe"; Parameters: "--msedgewebview --system-level --verbose-logging --do-not-launch-msedge"; StatusMsg: "Installing Windows 7 compatible Microsoft Edge WebView2 Runtime 109..."; Flags: waituntilterminated runhidden; Check: not IsWebView2RuntimeInstalled; AfterInstall: VerifyWebView2Installed
#else
Filename: "{tmp}\MicrosoftEdgeWebView2RuntimeInstaller.exe"; Parameters: "/silent /install"; StatusMsg: "Installing Microsoft Edge WebView2 Runtime..."; Flags: waituntilterminated runhidden; Check: not IsWebView2RuntimeInstalled; AfterInstall: VerifyWebView2Installed
#endif
Filename: "{app}\{#AppExeName}"; Description: "Launch Bakry ERP"; Flags: nowait postinstall skipifsilent

[Code]
function IsNet48Installed: Boolean;
var
  Release: Cardinal;
begin
  Result := RegQueryDWordValue(HKLM, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Release', Release) and (Release >= 528040);
  if (not Result) and IsWin64 then
    Result := RegQueryDWordValue(HKLM64, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Release', Release) and (Release >= 528040);
  if (not Result) and IsWin64 then
    Result := RegQueryDWordValue(HKLM32, 'SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full', 'Release', Release) and (Release >= 528040);
end;

procedure VerifyNet48Installed;
begin
  if not IsNet48Installed then
    RaiseException('تعذر تثبيت .NET Framework 4.8. أعد تشغيل Windows ثم أعد تشغيل ملف التثبيت.');
end;

function IsWebView2RuntimeInstalled: Boolean;
var
  Version: String;
begin
  Result := False;
  if RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) then
    Result := (Version <> '') and (Version <> '0.0.0.0');
  if (not Result) and IsWin64 then
    if RegQueryStringValue(HKLM64, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) then
      Result := (Version <> '') and (Version <> '0.0.0.0');
  if (not Result) and IsWin64 then
    if RegQueryStringValue(HKLM32, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) then
      Result := (Version <> '') and (Version <> '0.0.0.0');
  if not Result then
    if RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Version) then
      Result := (Version <> '') and (Version <> '0.0.0.0');
end;

procedure VerifyWebView2Installed;
begin
  if not IsWebView2RuntimeInstalled then
    RaiseException('تعذر تثبيت Microsoft Edge WebView2 Runtime. لم يتم تشغيل البرنامج.');
end;
