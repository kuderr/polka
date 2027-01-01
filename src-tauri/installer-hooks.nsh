; Tauri's default Restart Manager check only sees the destination executable.
; The desktop singleton is shared with portable copies in other directories.
; --mcp is handled before the single-instance plugin and owns no such mutex.
!define /ifndef POLKA_APP_ID "local.polka.library"
!define MUI_CUSTOMFUNCTION_GUIINIT PolkaCheckRunning

!macro PolkaGuard ACTION
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  StrCpy $2 0
  !if "${ACTION}" == "uninstall"
    ${un.GetParameters} $3
  !else
    ; The user explicitly started this wizard from Settings. The old instance
    ; may still be saving the last folder snapshot during its normal exit.
    ${GetParameters} $3
    ${GetOptions} $3 "/FROMPOLKA" $1
    IfErrors +2
    StrCpy $2 50
  !endif
  polka_check:
    StrCpy $4 ""
    ; SYNCHRONIZE only. Never take ownership of or keep the mutex open.
    System::Call 'kernel32::OpenMutexW(i 0x00100000, i 0, w "${POLKA_APP_ID}-sim") p .r0 ?e'
    Pop $1
    StrCmp $0 0 polka_missing
    System::Call 'kernel32::CloseHandle(p r0)'
    Goto polka_busy
  polka_missing:
    ; ERROR_FILE_NOT_FOUND. An inaccessible active session is still busy.
    StrCmp $1 2 0 polka_busy
    !if "${ACTION}" == "startup"
      Goto polka_ready
    !else
      ; The final path is known only in the install/uninstall section.
      ; An MCP worker or an app still starting can hold this EXE without
      ; the singleton. Query Restart Manager without requesting shutdown.
      IfFileExists "$INSTDIR\${MAINBINARYNAME}.exe" 0 polka_ready
      !insertmacro RestartManager_StartSession $4
      StrCmp $4 "" polka_locked
      !insertmacro RestartManager_RegisterFile $4 "$INSTDIR\${MAINBINARYNAME}.exe"
      StrCmp $0 0 0 polka_end_session
      System::Call 'RSTRTMGR::RmGetList(i $4, *i .r1, *i 0, p 0, *i 0) i .r0'
    polka_end_session:
      !insertmacro RestartManager_EndSession $4
      StrCmp $0 0 polka_ready
    polka_locked:
      StrCpy $4 "file"
    !endif
  polka_busy:
    IfSilent polka_block
    IntCmp $2 0 polka_waited
    IntOp $2 $2 - 1
    Sleep 100
    Goto polka_check
  polka_waited:
    ${GetOptions} $3 "/P" $1
    IfErrors +2
    Goto polka_block
    ${GetOptions} $3 "/UPDATE" $1
    IfErrors +2
    Goto polka_block
    StrCmp $4 "file" 0 polka_running
    StrCmp $LANGUAGE 1049 polka_locked_ru
    StrCpy $0 "The Polka executable is busy or unavailable. Save your changes, quit Polka and close any clients using its MCP server. Then choose Retry."
    Goto polka_prompt
  polka_locked_ru:
    StrCpy $0 "Файл Polka занят или недоступен. Сохраните изменения, выйдите из Polka и закройте клиенты, использующие её сервер MCP. Затем нажмите «Повторить»."
    Goto polka_prompt
  polka_running:
    StrCmp $LANGUAGE 1049 polka_ru
    StrCpy $0 "Polka is running, possibly from another folder.$\r$\n$\r$\nSave your changes and choose Settings → Quit Polka, or Quit from the tray icon. Closing the window keeps the app running.$\r$\n$\r$\nChoose Retry when Polka has exited."
    Goto polka_prompt
  polka_ru:
    StrCpy $0 "Polka уже запущена, возможно, из другой папки.$\r$\n$\r$\nСохраните изменения и выберите «Настройки → Выйти из Polka» или «Выйти» в меню значка в трее. Крестик только прячет окно.$\r$\n$\r$\nПосле выхода нажмите «Повторить»."
  polka_prompt:
    !if "${ACTION}" != "uninstall"
      StrCmp $LANGUAGE 1049 polka_after_ru
      StrCpy $0 "$0 After installation, open Polka from the Start menu."
      Goto polka_confirm
    polka_after_ru:
      StrCpy $0 "$0 После установки откройте Polka через меню «Пуск»."
    polka_confirm:
    !endif
    MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "$0" IDRETRY polka_check
    SetErrorLevel 1602
    Quit
  polka_block:
    SetErrorLevel 1618
    Quit
  polka_ready:
    ClearErrors
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0
!macroend

Function PolkaCheckRunning
  !insertmacro PolkaGuard "startup"
FunctionEnd

; Check again if Polka started while the wizard was open. This also covers
; silent installs, which have no GUI initialization callback.
!macro NSIS_HOOK_PREINSTALL
  !if "${BUNDLEID}" != "${POLKA_APP_ID}"
    !error "The Polka desktop identifier changed. Verify the single-instance mutex."
  !endif
  !insertmacro PolkaGuard "install"
!macroend

; Upgrades can also run the previous uninstaller. Check here before Tauri's
; Restart Manager step, including for a standalone uninstall or /UPDATE.
!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro PolkaGuard "uninstall"
!macroend
