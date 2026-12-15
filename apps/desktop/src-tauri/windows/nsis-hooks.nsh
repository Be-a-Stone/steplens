; StepLens NSIS installer hooks.
; Always create the desktop shortcut after files are installed, instead of
; relying on the optional finish-page checkbox. CreateOrUpdateDesktopShortcut
; still honors /NS (NoShortcutMode) and skips recreating shortcuts during updates.

!macro NSIS_HOOK_POSTINSTALL
  Call CreateOrUpdateDesktopShortcut
!macroend

; The desktop shortcut is automatic now; drop the optional finish-page checkbox
; so the installer UI matches the actual behavior.
!macro NSIS_HOOK_PREFINISHPAGE
  !undef MUI_FINISHPAGE_SHOWREADME
  !undef MUI_FINISHPAGE_SHOWREADME_TEXT
  !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
!macroend
