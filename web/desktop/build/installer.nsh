; File Explorer previews of .vsp3 files: the thumbnail handler in thumbnails/dll, which has the app's own vspthumb
; (thumbnails/vspthumb.cjs) draw each model. Registered for this Windows account only, removed with the app.
!define THUMBS_CLSID "{F330165B-8E4F-4384-9F37-46CC1F961CB5}"
!define THUMBS_HANDLER "{e357fccd-a995-4576-b01f-234630154e96}" ; IThumbnailProvider
!define THUMBS_DIR "$LOCALAPPDATA\WebVSP\thumbnails"

!macro customInstall
  ; Explorer keeps a handler it has used loaded, so each version's copy has a name of its own, and the app's own copy
  ; is never the one loaded: an update can always replace it.
  CreateDirectory "${THUMBS_DIR}"
  CopyFiles /SILENT "$INSTDIR\resources\thumbnails\webvsp_thumbs.dll" "${THUMBS_DIR}\webvsp_thumbs-${VERSION}.dll"
  WriteRegStr HKCU "Software\Classes\CLSID\${THUMBS_CLSID}" "" "WebVSP Thumbnails"
  WriteRegStr HKCU "Software\Classes\CLSID\${THUMBS_CLSID}" "App" "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  WriteRegStr HKCU "Software\Classes\CLSID\${THUMBS_CLSID}" "Script" "$INSTDIR\resources\thumbnails\vspthumb.cjs"
  WriteRegStr HKCU "Software\Classes\CLSID\${THUMBS_CLSID}\InprocServer32" "" "${THUMBS_DIR}\webvsp_thumbs-${VERSION}.dll"
  WriteRegStr HKCU "Software\Classes\CLSID\${THUMBS_CLSID}\InprocServer32" "ThreadingModel" "Apartment"
  ; Whichever app opens .vsp3 files
  WriteRegStr HKCU "Software\Classes\SystemFileAssociations\.vsp3\ShellEx\${THUMBS_HANDLER}" "" "${THUMBS_CLSID}"
  ; Earlier versions' copies, unless Explorer still has one loaded (then next time)
  FindFirst $0 $1 "${THUMBS_DIR}\webvsp_thumbs-*.dll"
  ${DoWhile} $1 != ""
    ${If} $1 != "webvsp_thumbs-${VERSION}.dll"
      Delete "${THUMBS_DIR}\$1"
    ${EndIf}
    FindNext $0 $1
  ${Loop}
  FindClose $0
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)' ; SHCNE_ASSOCCHANGED
!macroend

!macro customUnInstall
  ; An update uninstalls the old version first: the previews stay
  ${IfNot} ${isUpdated}
    DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.vsp3\ShellEx\${THUMBS_HANDLER}"
    DeleteRegKey HKCU "Software\Classes\CLSID\${THUMBS_CLSID}"
    RMDir /r /REBOOTOK "${THUMBS_DIR}"
    RMDir "$LOCALAPPDATA\WebVSP"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
!macroend
