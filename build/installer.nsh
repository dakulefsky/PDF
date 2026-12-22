; Preserve the assisted wizard for ordinary installs. Older app versions invoke
; the installer with --updated --force-run but no /S. Make that upgrade silent
; as well, while preserving the original installation directory and scope.
!macro customInit
  ${if} ${isUpdated}
    SetSilent silent
  ${endif}
!macroend
