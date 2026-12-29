!include LogicLib.nsh

!ifdef MAINBINARYNAME
  !define MILLIDA_MAIN_NAME "${MAINBINARYNAME}"
!else
  !define MILLIDA_MAIN_NAME "millida-launcher"
!endif
!define MILLIDA_MAIN_EXE "${MILLIDA_MAIN_NAME}.exe"

!define MILLIDA_ASIDE ".millida-old"
!define MILLIDA_STAGED ".millida-setup"

Var MillidaAttempt
Var MillidaProbe
Var MillidaAside
Var MillidaExitCode
Var MillidaReopen
Var MillidaGameRoot
Var MillidaIndex
Var MillidaName
Var MillidaPrefix
Var MillidaLen
Var MillidaWipe
Var MillidaFind
Var MillidaEntry
Var MillidaWv2
Var MillidaWv2Find
Var MillidaWv2Entry

; NSIS aborts the install with "Error opening file for writing" whenever the
; target is still held: the app running from the tray, an elevated instance the
; per-user installer may not terminate, a virus scanner reading the previous
; build, or a read-only attribute left by one of them. Retrying opens the same
; handle and fails again, so the file is freed here instead: attributes cleared,
; the app asked to quit, then forced, and as a last resort the locked file is
; renamed aside — Windows allows renaming a running image — and removed on the
; next reboot. The installer writes a fresh binary either way.
;
; Updates are silent (/S), and the launcher keeps its own update screen until this very request
; to close (selfupdate.rs, outlive_installer). A copy that was running here comes back after the
; install: when the player pressed the button, /R does it; a launcher opened by hand while the
; update of the last quit was still going in has nobody else to open it again.
!macro MillidaFreeFile _file
  ${If} ${FileExists} "${_file}"
    SetFileAttributes "${_file}" NORMAL
    StrCpy $MillidaAttempt 0
    ${Do}
      ClearErrors
      FileOpen $MillidaProbe "${_file}" a
      ${IfNot} ${Errors}
        FileClose $MillidaProbe
        ${Break}
      ${EndIf}
      ${If} $MillidaAttempt == 0
        nsExec::Exec 'taskkill /IM "${MILLIDA_MAIN_EXE}"'
        Pop $MillidaExitCode
        ${If} $MillidaExitCode == 0
          StrCpy $MillidaReopen "1"
        ${EndIf}
      ${ElseIf} $MillidaAttempt == 6
        nsExec::Exec 'taskkill /F /IM "${MILLIDA_MAIN_EXE}"'
        Pop $MillidaExitCode
      ${ElseIf} $MillidaAttempt == 12
        StrCpy $MillidaAside "${_file}${MILLIDA_ASIDE}"
        Delete "$MillidaAside"
        ClearErrors
        Rename "${_file}" "$MillidaAside"
        ${IfNot} ${Errors}
          Delete /REBOOTOK "$MillidaAside"
          ${Break}
        ${EndIf}
      ${ElseIf} $MillidaAttempt == 15
        StrCpy $MillidaAside "${_file}${MILLIDA_ASIDE}2"
        Delete "$MillidaAside"
        ClearErrors
        Rename "${_file}" "$MillidaAside"
        ${IfNot} ${Errors}
          Delete /REBOOTOK "$MillidaAside"
        ${EndIf}
        ${Break}
      ${EndIf}
      Sleep 200
      IntOp $MillidaAttempt $MillidaAttempt + 1
    ${Loop}
  ${EndIf}
!macroend

!macro MillidaFreeInstallDir
  !insertmacro MillidaFreeFile "$INSTDIR\${MILLIDA_MAIN_EXE}"
  !insertmacro MillidaFreeFile "$INSTDIR\WebView2Loader.dll"
  !insertmacro MillidaFreeFile "$INSTDIR\uninstall.exe"
!macroend

; WebView2 Runtime. Tauri's own section (webviewInstallMode) looked at one registry
; value only and aborted the WHOLE install when it could not download or run
; Microsoft's installer: players with a working runtime whose registration was
; trimmed (Edge removal scripts, «lite» Windows builds, cleaners) got «Failed to
; install WebView2» and no launcher at all. It is off (tauri.conf.json: skip) and
; done here: any registration naming a real version counts, files on disk save a
; failed repair from a false alarm, and a failure never stops the install. A
; launcher that then cannot open its window says so itself (engine/core/crash.rs).
!define MILLIDA_WV2_GUID "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
!define MILLIDA_WV2_CLIENT "Microsoft\EdgeUpdate\Clients\${MILLIDA_WV2_GUID}"
!define MILLIDA_WV2_URL "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
!define MILLIDA_WV2_PAGE "https://developer.microsoft.com/microsoft-edge/webview2/"

; A version in the registration; «0.0.0.0» is what Microsoft writes for «not installed».
!macro MillidaWv2Version _root _key
  ${If} $MillidaWv2 == ""
  ${OrIf} $MillidaWv2 == "0.0.0.0"
    ReadRegStr $MillidaWv2 ${_root} "${_key}" "pv"
  ${EndIf}
!macroend

; $MillidaWv2Entry = "1" when msedgewebview2.exe is in a version folder under _dir.
!macro MillidaWv2Files _dir
  ${If} $MillidaWv2Entry != "1"
    ClearErrors
    FindFirst $MillidaWv2Find $MillidaWv2 "${_dir}\*"
    ${DoUntil} ${Errors}
      ${If} $MillidaWv2 != "."
      ${AndIf} $MillidaWv2 != ".."
      ${AndIf} ${FileExists} "${_dir}\$MillidaWv2\msedgewebview2.exe"
        StrCpy $MillidaWv2Entry "1"
        ${Break}
      ${EndIf}
      ClearErrors
      FindNext $MillidaWv2Find $MillidaWv2
    ${Loop}
    FindClose $MillidaWv2Find
  ${EndIf}
!macroend

!macro MillidaEnsureWebView2
  ${If} $UpdateMode <> 1
    StrCpy $MillidaWv2 ""
    !insertmacro MillidaWv2Version HKLM "SOFTWARE\WOW6432Node\${MILLIDA_WV2_CLIENT}"
    !insertmacro MillidaWv2Version HKLM "SOFTWARE\${MILLIDA_WV2_CLIENT}"
    !insertmacro MillidaWv2Version HKCU "SOFTWARE\${MILLIDA_WV2_CLIENT}"
    ${If} $MillidaWv2 == ""
    ${OrIf} $MillidaWv2 == "0.0.0.0"
      DetailPrint "WebView2 Runtime is not registered, installing it"
      InitPluginsDir
      Delete "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
      ; urlmon speaks HTTPS and follows the system proxy; NSISdl is the fallback.
      System::Call 'urlmon::URLDownloadToFileW(p 0, w "${MILLIDA_WV2_URL}", w "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe", i 0, p 0) i .s'
      Pop $MillidaExitCode
      ${IfNot} ${FileExists} "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        NSISdl::download "${MILLIDA_WV2_URL}" "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        Pop $MillidaExitCode
      ${EndIf}
      StrCpy $MillidaExitCode "1"
      ${If} ${FileExists} "$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe"
        ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $MillidaExitCode
      ${EndIf}
      ${If} $MillidaExitCode = 0
        DetailPrint "WebView2 Runtime installed"
      ${Else}
        DetailPrint "WebView2 Runtime was not installed (code $MillidaExitCode), the launcher install goes on"
        StrCpy $MillidaWv2Entry ""
        !insertmacro MillidaWv2Files "$PROGRAMFILES32\Microsoft\EdgeWebView\Application"
        !insertmacro MillidaWv2Files "$PROGRAMFILES64\Microsoft\EdgeWebView\Application"
        !insertmacro MillidaWv2Files "$LOCALAPPDATA\Microsoft\EdgeWebView\Application"
        ; The runtime is on disk: the repair failed, the launcher will most likely open anyway.
        ${If} $MillidaWv2Entry != "1"
        ${AndIfNot} ${Silent}
        ${AndIf} $PassiveMode <> 1
          ${If} $LANGUAGE = 1049
            MessageBox MB_YESNO|MB_ICONEXCLAMATION "Не удалось установить компонент Microsoft WebView2 — без него окно лаунчера не откроется. Установка лаунчера продолжится.$\n$\nОткрыть страницу WebView2, чтобы поставить его вручную?" IDNO millida_wv2_done
          ${Else}
            MessageBox MB_YESNO|MB_ICONEXCLAMATION "Microsoft WebView2 could not be installed, and the launcher window will not open without it. The launcher install goes on.$\n$\nOpen the WebView2 page to install it by hand?" IDNO millida_wv2_done
          ${EndIf}
          ExecShell "open" "${MILLIDA_WV2_PAGE}"
          millida_wv2_done:
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; Tauri's own File instruction opens the installed exe for writing first and fills it
; only after the whole archive is unpacked: for 6 seconds on a fast machine, much longer
; on an HDD, the launcher on disk is a 0-byte file. Updates go in when the player quits,
; often right before the PC is turned off, and an installer killed in that window leaves
; an exe Windows refuses to start («Невозможно запустить это приложение на вашем ПК»,
; reports of 10.10-24.11.2026). So the new exe is written under another name while the
; old one stays whole, is flushed to disk, and takes the name in one rename. The same
; source named twice costs no size: NSIS stores equal data once.
!macro MillidaStageMainExe
  !ifdef MAINBINARYSRCPATH
    SetOverwrite try
    ClearErrors
    File "/oname=${MILLIDA_MAIN_EXE}${MILLIDA_STAGED}" "${MAINBINARYSRCPATH}"
    ${If} ${Errors}
      ; Another installer holds the file. The installed launcher works: an update leaves it alone.
      ${If} $UpdateMode = 1
      ${AndIf} ${FileExists} "$INSTDIR\${MILLIDA_MAIN_EXE}"
        SetErrorLevel 2
        Quit
      ${EndIf}
    ${Else}
      System::Call 'kernel32::CreateFileW(w "$INSTDIR\${MILLIDA_MAIN_EXE}${MILLIDA_STAGED}", i 0x40000000, i 7, p 0, i 3, i 0x80, p 0) p .s'
      Pop $MillidaProbe
      ${If} $MillidaProbe <> -1
        System::Call 'kernel32::FlushFileBuffers(p $MillidaProbe)'
        System::Call 'kernel32::CloseHandle(p $MillidaProbe)'
      ${EndIf}
    ${EndIf}
  !endif
!macroend

; 9 = MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH. A scanner may still be reading
; the fresh file, hence the retries. The file keeps the time stamp of the packed exe, so
; «ifdiff» makes Tauri's own File skip it; if the rename never worked, the stamps differ
; and File writes the exe the old way.
!macro MillidaPlaceMainExe
  !ifdef MAINBINARYSRCPATH
    ${If} ${FileExists} "$INSTDIR\${MILLIDA_MAIN_EXE}${MILLIDA_STAGED}"
      StrCpy $MillidaAttempt 0
      ${Do}
        System::Call 'kernel32::MoveFileExW(w "$INSTDIR\${MILLIDA_MAIN_EXE}${MILLIDA_STAGED}", w "$INSTDIR\${MILLIDA_MAIN_EXE}", i 9) i .s'
        Pop $MillidaExitCode
        ${If} $MillidaExitCode <> 0
          ${Break}
        ${EndIf}
        IntOp $MillidaAttempt $MillidaAttempt + 1
        ${If} $MillidaAttempt >= 10
          ${Break}
        ${EndIf}
        Sleep 500
      ${Loop}
    ${EndIf}
    SetOverwrite ifdiff
  !endif
!macroend

; What an update without the installer keeps beside the exe: the previous one, one that did not open, one half laid.
!macro MillidaDropSwapFiles
  Delete "$INSTDIR\${MILLIDA_MAIN_NAME}.prev.exe"
  Delete "$INSTDIR\${MILLIDA_MAIN_NAME}.bad.exe"
  Delete "$INSTDIR\${MILLIDA_MAIN_EXE}.millida-prev"
  Delete "$INSTDIR\${MILLIDA_MAIN_EXE}.millida-new"
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro MillidaStageMainExe
  !insertmacro MillidaFreeInstallDir
  !insertmacro MillidaPlaceMainExe
  !insertmacro MillidaEnsureWebView2
!macroend

; Update mode only: a silent install by a package manager opens nothing. With /R the template starts the launcher.
!macro MillidaReopenLauncher
  ${If} ${Silent}
  ${AndIf} $UpdateMode = 1
  ${AndIf} $MillidaReopen == "1"
    ${GetParameters} $MillidaEntry
    ClearErrors
    ${GetOptions} $MillidaEntry "/R" $MillidaName
    ${If} ${Errors}
      nsis_tauri_utils::RunAsUser "$INSTDIR\${MILLIDA_MAIN_EXE}" ""
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Delete /REBOOTOK "$INSTDIR\*${MILLIDA_ASIDE}*"
  Delete "$INSTDIR\${MILLIDA_MAIN_EXE}${MILLIDA_STAGED}"
  !insertmacro MillidaDropSwapFiles
  !insertmacro MillidaReopenLauncher
!macroend

; The game folder the player picked lives in game-root.txt inside the app data,
; read before the uninstall removes anything.
!macro MillidaReadGameRoot
  SetShellVarContext current
  StrCpy $MillidaGameRoot ""
  ClearErrors
  FileOpen $MillidaProbe "$APPDATA\net.millida.launcher\game-root.txt" r
  ${IfNot} ${Errors}
    FileRead $MillidaProbe $MillidaGameRoot
    FileClose $MillidaProbe
  ${EndIf}
  ; Trim the line break.
  ${Do}
    StrCpy $MillidaName $MillidaGameRoot 1 -1
    ${If} $MillidaName == "$\r"
    ${OrIf} $MillidaName == "$\n"
      StrCpy $MillidaGameRoot $MillidaGameRoot -1
    ${Else}
      ${Break}
    ${EndIf}
  ${Loop}
!macroend

; Graphics card choices the launcher wrote for its own java (engine/game/gpu.rs) are
; values named by the java path under UserGpuPreferences: remove the ones under
; _prefix only. Deleting shifts the index, so it only moves on a kept value.
!macro MillidaDropGpuPrefs _prefix
  StrCpy $MillidaPrefix "${_prefix}"
  StrLen $MillidaLen $MillidaPrefix
  ${If} $MillidaLen > 3
    StrCpy $MillidaIndex 0
    ${Do}
      ClearErrors
      EnumRegValue $MillidaName HKCU "Software\Microsoft\DirectX\UserGpuPreferences" $MillidaIndex
      ${If} ${Errors}
      ${OrIf} $MillidaName == ""
        ${Break}
      ${EndIf}
      StrCpy $MillidaProbe $MillidaName $MillidaLen
      ${If} $MillidaProbe == $MillidaPrefix
        DeleteRegValue HKCU "Software\Microsoft\DirectX\UserGpuPreferences" $MillidaName
      ${Else}
        IntOp $MillidaIndex $MillidaIndex + 1
      ${EndIf}
    ${Loop}
  ${EndIf}
!macroend

; Empties _dir except the entries named _keep1/_keep2/_keep3 («-» keeps nothing more).
!macro MillidaWipeDirExcept _dir _keep1 _keep2 _keep3
  ClearErrors
  FindFirst $MillidaFind $MillidaEntry "${_dir}\*"
  ${DoUntil} ${Errors}
    ${If} $MillidaEntry != "."
    ${AndIf} $MillidaEntry != ".."
    ${AndIf} $MillidaEntry != "${_keep1}"
    ${AndIf} $MillidaEntry != "${_keep2}"
    ${AndIf} $MillidaEntry != "${_keep3}"
      ${If} ${FileExists} "${_dir}\$MillidaEntry\*"
        RmDir /r "${_dir}\$MillidaEntry"
      ${Else}
        Delete "${_dir}\$MillidaEntry"
      ${EndIf}
    ${EndIf}
    ClearErrors
    FindNext $MillidaFind $MillidaEntry
  ${Loop}
  FindClose $MillidaFind
!macroend

; The «delete app data» box stands for accounts, settings and caches, but Tauri's own
; handling removes the whole app data folder, and with it the default game folder:
; a player reinstalling the launcher lost builds and worlds played for weeks. The
; box is taken over before Tauri acts on it and the same folders are emptied here,
; keeping the builds (minecraft\profiles), their list and the pointer to a game
; folder picked by hand. The launcher adopts kept build folders on the next start.
!macro MillidaWipeKeepingBuilds _roaming _local
  RmDir /r "${_local}"
  !insertmacro MillidaWipeDirExcept "${_roaming}" "minecraft" "profiles.json" "game-root.txt"
  !insertmacro MillidaWipeDirExcept "${_roaming}\minecraft" "profiles" "-" "-"
  RmDir "${_roaming}\minecraft"
  RmDir "${_roaming}"
!macroend

; What the uninstaller always removes, «delete app data» box or not: the WebView2
; caches (never the page's own storage), the autostart entries, the millida:// link
; if it still points here and the GPU choices for our java. Accounts and settings
; stay unless the player ticks the box; builds and worlds stay always. The page keeps the
; account list, the statistics opt-out and its other settings in WebView2's Local
; Storage and IndexedDB, so those folders are left alone here. A game folder picked
; by hand is never removed — it may be shared with another launcher. Updates
; (/UPDATE) keep everything.
!macro MillidaCleanTraces
  ${If} $UpdateMode <> 1
    SetShellVarContext current
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\Default\Cache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\Default\Code Cache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\Default\GPUCache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\Default\DawnGraphiteCache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\Default\DawnWebGPUCache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\Default\Service Worker\CacheStorage"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\GrShaderCache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\GraphiteDawnCache"
    RmDir /r "$LOCALAPPDATA\net.millida.launcher\EBWebView\ShaderCache"
    RmDir /r "$APPDATA\net.millida.launcher\tmp"
    ; The notification id the launcher registers for toasts when there is no Start menu shortcut.
    DeleteRegKey HKCU "Software\Classes\AppUserModelId\net.millida.launcher"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Millida Launcher"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "Millida Launcher"
    ReadRegStr $MillidaName HKCU "Software\Classes\millida\shell\open\command" ""
    StrCpy $MillidaPrefix "$\"$INSTDIR\${MILLIDA_MAIN_EXE}$\""
    StrLen $MillidaLen $MillidaPrefix
    StrCpy $MillidaProbe $MillidaName $MillidaLen
    ${If} $MillidaProbe == $MillidaPrefix
      DeleteRegKey HKCU "Software\Classes\millida"
    ${EndIf}
    !insertmacro MillidaDropGpuPrefs "$APPDATA\net.millida.launcher\"
    ${If} $MillidaGameRoot != ""
      ; Only the launcher's own java folder: a shared root such as D:\Games\ holds
      ; other launchers' java too, and their graphics choices are not ours to drop.
      !insertmacro MillidaDropGpuPrefs "$MillidaGameRoot\runtime\"
    ${EndIf}
  ${EndIf}
!macroend

; The report runs after the running launcher is closed: a heartbeat sent later
; would mark the install alive again on the server. The timeout keeps a hung
; network from holding the uninstall.
!macro NSIS_HOOK_PREUNINSTALL
  StrCpy $MillidaWipe 0
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
    StrCpy $DeleteAppDataCheckboxState 0
    StrCpy $MillidaWipe 1
  ${EndIf}
  !insertmacro MillidaReadGameRoot
  !insertmacro MillidaFreeInstallDir
  !insertmacro MillidaDropSwapFiles
  ${If} ${FileExists} "$INSTDIR\${MILLIDA_MAIN_EXE}"
    nsExec::Exec /TIMEOUT=10000 '"$INSTDIR\${MILLIDA_MAIN_EXE}" --report-uninstall'
    Pop $MillidaExitCode
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete /REBOOTOK "$INSTDIR\*${MILLIDA_ASIDE}*"
  Delete "$INSTDIR\${MILLIDA_MAIN_EXE}${MILLIDA_STAGED}"
  !insertmacro MillidaCleanTraces
  ${If} $MillidaWipe = 1
    SetShellVarContext current
    !insertmacro MillidaWipeKeepingBuilds "$APPDATA\net.millida.launcher" "$LOCALAPPDATA\net.millida.launcher"
  ${EndIf}
!macroend
