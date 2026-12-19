!macro customHeader
  !define MUI_LANGDLL_ALLLANGUAGES

  !ifndef BUILD_UNINSTALLER
    ; Called in the outer (un-elevated) instance by the UAC inner instance to inherit the chosen language
    Function KapsulGetOuterLanguage
      StrCpy $0 $LANGUAGE
    FunctionEnd
  !endif
!macroend

!macro preInit
  !ifndef BUILD_UNINSTALLER
    ${If} ${UAC_IsInnerInstance}
      ; Elevated UAC child instance: inherit language chosen in outer instance without showing a second dialog
      StrCpy $0 ""
      !insertmacro UAC_AsUser_Call function KapsulGetOuterLanguage ${UAC_SYNCREGISTERS}
      ${If} $0 != ""
        StrCpy $LANGUAGE $0
      ${Else}
        ReadRegStr $0 HKCU "Software\Kapsul" "SetupLang"
        ${If} $0 != ""
          StrCpy $LANGUAGE $0
        ${Else}
          StrCpy $LANGUAGE ${LANG_ENGLISH}
        ${EndIf}
      ${EndIf}
    ${Else}
      ; Outer instance: default to English and display language selector once (skip in /S silent installs)
      StrCpy $LANGUAGE ${LANG_ENGLISH}
      ${IfNot} ${Silent}
        !insertmacro MUI_LANGDLL_DISPLAY
      ${EndIf}
      WriteRegStr HKCU "Software\Kapsul" "SetupLang" "$LANGUAGE"
    ${EndIf}
  !endif
!macroend
