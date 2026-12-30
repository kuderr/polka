; Tauri's default Restart Manager check only sees the destination executable.
; The desktop singleton is shared with portable copies in other directories.
; --mcp is handled before the single-instance plugin and owns no such mutex.
!define /ifndef POLKA_APP_ID "local.polka.library"
!define MUI_CUSTOMFUNCTION_GUIINIT PolkaCheckRunning

Function PolkaCheckRunning
  Push $0
  Push $1
  Push $2
  StrCpy $2 0
  ; The user explicitly started this wizard from Settings. The old instance
  ; may still be saving the last folder snapshot during its normal exit.
  ${GetParameters} $0
  ${GetOptions} $0 "/FROMPOLKA" $1
  IfErrors +2
  StrCpy $2 50
  polka_check:
    ; SYNCHRONIZE only. Never take ownership of or keep the mutex open.
    System::Call 'kernel32::OpenMutexW(i 0x00100000, i 0, w "${POLKA_APP_ID}-sim") p .r0 ?e'
    Pop $1
    StrCmp $0 0 polka_missing
    System::Call 'kernel32::CloseHandle(p r0)'
    Goto polka_busy
  polka_missing:
    ; ERROR_FILE_NOT_FOUND. An inaccessible active session is still busy.
    StrCmp $1 2 polka_ready
  polka_busy:
    IfSilent polka_block
    IntCmp $2 0 polka_waited
    IntOp $2 $2 - 1
    Sleep 100
    Goto polka_check
  polka_waited:
    ${GetParameters} $0
    ${GetOptions} $0 "/P" $1
    IfErrors +2
    Goto polka_block
    ${GetOptions} $0 "/UPDATE" $1
    IfErrors +2
    Goto polka_block
    StrCmp $LANGUAGE 1049 polka_ru
    StrCpy $0 "Polka is running, possibly from another folder.$\r$\n$\r$\nSave your changes and choose Settings → Quit Polka, or Quit from the tray icon. Closing the window keeps the app running.$\r$\n$\r$\nChoose Retry when Polka has exited. After installation, open Polka from the Start menu."
    Goto polka_prompt
  polka_ru:
    StrCpy $0 "Polka уже запущена, возможно, из другой папки.$\r$\n$\r$\nСохраните изменения и выберите «Настройки → Выйти из Polka» или «Выйти» в меню значка в трее. Крестик только прячет окно.$\r$\n$\r$\nПосле выхода нажмите «Повторить». После установки откройте Polka через меню «Пуск»."
  polka_prompt:
    MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "$0" IDRETRY polka_check
    SetErrorLevel 1602
    Quit
  polka_block:
    SetErrorLevel 1618
    Quit
  polka_ready:
    ClearErrors
    Pop $2
    Pop $1
    Pop $0
FunctionEnd

; Check again if Polka started while the wizard was open. This also covers
; silent installs, which have no GUI initialization callback.
!macro NSIS_HOOK_PREINSTALL
  !if "${BUNDLEID}" != "${POLKA_APP_ID}"
    !error "The Polka desktop identifier changed. Verify the single-instance mutex."
  !endif
  Call PolkaCheckRunning
!macroend
