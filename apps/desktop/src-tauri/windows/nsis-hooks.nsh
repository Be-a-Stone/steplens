; StepLens NSIS installer hooks.
; Always create the desktop shortcut after files are installed, instead of
; relying on the optional finish-page checkbox. CreateOrUpdateDesktopShortcut
; still honors /NS (NoShortcutMode) and skips recreating shortcuts during updates.

!macro NSIS_HOOK_POSTINSTALL
  Call CreateOrUpdateDesktopShortcut
  ; 写入安装形态标记，供应用区分安装版与便携版（支持自定义安装目录）。
  FileOpen $0 "$INSTDIR\install-mode.txt" w
  FileWrite $0 "installer"
  FileClose $0
!macroend

; The desktop shortcut is automatic now; drop the optional finish-page checkbox
; so the installer UI matches the actual behavior.
!macro NSIS_HOOK_PREFINISHPAGE
  !undef MUI_FINISHPAGE_SHOWREADME
  !undef MUI_FINISHPAGE_SHOWREADME_TEXT
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
!macroend
