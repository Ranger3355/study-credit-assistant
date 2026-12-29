Unicode True
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "LogicLib.nsh"
Name "学分助手"
Caption "学分助手"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\StudyCreditAssistant"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\StudyCreditAssistant"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\学分助手.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!define MUI_WELCOMEPAGE_TITLE "安装学分助手"
!define MUI_WELCOMEPAGE_TEXT "将为当前 Windows 用户安装学分助手 ${VERSION}。$\r$\n$\r$\n安装后默认手动启动。基本功能无需微信、Office 或模型账号。$\r$\n$\r$\n操作前请完全退出旧版，个人记录和作品会保留。"
VIProductVersion "${WINVERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "FileDescription" "学分助手"
VIAddVersionKey "ProductName" "学分助手"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 学分助手 Contributors"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Function .onInit
 SetShellVarContext current
 ${IfNot} ${RunningX64}
 MessageBox MB_OK|MB_ICONSTOP "需要 64 位 Windows 10 或 Windows 11。" /SD IDOK
 Abort
 ${EndIf}
 ReadRegStr $0 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentBuildNumber"
 ${If} $0 < 17763
 MessageBox MB_OK|MB_ICONSTOP "需要 Windows 10 1809（17763）或更高版本。" /SD IDOK
 Abort
 ${EndIf}
FunctionEnd
!macro CheckClosed
 IfFileExists "$INSTDIR\学分助手.exe" 0 free
 ClearErrors
 FileOpen $0 "$INSTDIR\学分助手.exe" a
 IfErrors busy
 FileClose $0
 Goto free
 busy:
 MessageBox MB_OK|MB_ICONSTOP "无法写入安装目录。请从托盘完全退出学分助手，并检查权限。" /SD IDOK
 Abort
 free:
!macroend
Section
 SetShellVarContext current
 !insertmacro CheckClosed
 IfFileExists "$APPDATA\学分助手\个人数据\records.json" 0 next
 ClearErrors
 CopyFiles /SILENT "$APPDATA\学分助手\个人数据\records.json" "$APPDATA\学分助手\个人数据\安装前备份.json"
 ${If} ${Errors}
 MessageBox MB_OK|MB_ICONSTOP "无法备份原始记录，已停止安装。" /SD IDOK
 Abort
 ${EndIf}
 next:
 SetOutPath "$INSTDIR"
 Delete "$INSTDIR\resources\app\dist\probe.ps1"
 File /r "${STAGE}\*.*"
 WriteUninstaller "$INSTDIR\卸载学分助手.exe"
 CreateShortCut "$SMPROGRAMS\学分助手.lnk" "$INSTDIR\学分助手.exe"
 CreateShortCut "$DESKTOP\学分助手.lnk" "$INSTDIR\学分助手.exe"
 WriteRegStr HKCU "${KEY}" "DisplayName" "学分助手"
 WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
 WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\学分助手.exe"
 WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
 WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\卸载学分助手.exe"'
 WriteRegDWORD HKCU "${KEY}" "NoModify" 1
 WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd
Section "Uninstall"
 SetShellVarContext current
 !insertmacro CheckClosed
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "学分助手"
 DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "学分助手"
 DeleteRegKey HKCU "${KEY}"
 Delete "$SMPROGRAMS\学分助手.lnk"
 Delete "$DESKTOP\学分助手.lnk"
 !include "..\release\remove.nsh"
 Delete "$INSTDIR\卸载学分助手.exe"
 RMDir "$INSTDIR"
 IfSilent keep
 MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONEXCLAMATION "是否同时永久删除学分助手的个人记录、手册和素材？默认保留。" IDNO keep
 MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONSTOP "此操作不可撤销。确认删除当前用户的学分助手个人数据？" IDNO keep
 RMDir /r "$APPDATA\学分助手\个人数据"
 keep:
SectionEnd
