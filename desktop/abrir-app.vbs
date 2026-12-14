Option Explicit

Dim fso, shell, desktopDir, localAppData, electronExe, cmd
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")

desktopDir = fso.GetParentFolderName(WScript.ScriptFullName)
localAppData = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
electronExe = fso.BuildPath(localAppData, "MeuDiaApp\node_modules\electron\dist\electron.exe")

If Not fso.FileExists(electronExe) Then
  MsgBox "O aplicativo Meu Dia ainda nao foi instalado." & vbCrLf & vbCrLf & _
         "Execute o script desktop\instalar-app.ps1 para concluir a instalacao.", vbExclamation, "Meu Dia"
  WScript.Quit 1
End If

cmd = """" & electronExe & """ """ & desktopDir & """"
shell.CurrentDirectory = desktopDir
shell.Run cmd, 0, False
