!macro customHeader
  !define MUI_LANGDLL_ALLLANGUAGES
!macroend

!macro preInit
  ; Default NSIS language picker selection to English while presenting all 6 supported languages
  StrCpy $LANGUAGE ${LANG_ENGLISH}
!macroend
