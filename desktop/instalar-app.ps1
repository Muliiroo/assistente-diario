$ErrorActionPreference = "Stop"

$DesktopAppDir = $PSScriptRoot
$RuntimeDir = Join-Path $env:LOCALAPPDATA "MeuDiaApp"
$ElectronExe = Join-Path $RuntimeDir "node_modules\electron\dist\electron.exe"
$IconScript = Join-Path $DesktopAppDir "scripts\generate-icon.js"
$IconIco = Join-Path $DesktopAppDir "assets\icon.ico"

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "  Instalador do App Desktop - Meu Dia" -ForegroundColor Cyan
Write-Host "====================================================" -ForegroundColor Cyan

$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
$NpmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $NpmCmd) {
  $NpmCmd = Get-Command npm -ErrorAction SilentlyContinue
}
if (-not $NodeCmd -or -not $NpmCmd) {
  Write-Host "Erro: Node.js e npm precisam estar instalados e no PATH." -ForegroundColor Red
  exit 1
}

if (-not (Test-Path $IconIco -PathType Leaf)) {
  Write-Host "Gerando icones do aplicativo..." -ForegroundColor Yellow
  & node $IconScript
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Erro ao gerar os icones do aplicativo." -ForegroundColor Red
    exit 1
  }
}

if (-not (Test-Path $RuntimeDir -PathType Container)) {
  New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null
}

$RuntimePkg = Join-Path $RuntimeDir "package.json"
if (-not (Test-Path $RuntimePkg -PathType Leaf)) {
  $PkgObj = [PSCustomObject]@{
    name = "meu-dia-runtime"
    version = "1.0.0"
    private = $true
  } | ConvertTo-Json
  [System.IO.File]::WriteAllText($RuntimePkg, $PkgObj, (New-Object System.Text.UTF8Encoding($false)))
}

if (-not (Test-Path $ElectronExe -PathType Leaf)) {
  Write-Host "Instalando runtime do Electron em $RuntimeDir (fora do OneDrive)..." -ForegroundColor Yellow
  Push-Location $RuntimeDir
  try {
    & $NpmCmd.Source install --no-audit --no-fund --foreground-scripts electron
    if ($LASTEXITCODE -ne 0) {
      Write-Host "Falha ao instalar Electron via npm." -ForegroundColor Red
      exit 1
    }
    $InstallJs = Join-Path $RuntimeDir "node_modules\electron\install.js"
    if (-not (Test-Path $ElectronExe -PathType Leaf) -and (Test-Path $InstallJs -PathType Leaf)) {
      & node $InstallJs
      if ($LASTEXITCODE -ne 0) {
        Write-Host "Falha ao baixar o binario do Electron." -ForegroundColor Red
        exit 1
      }
    }
  } finally {
    Pop-Location
  }
} else {
  Write-Host "Runtime do Electron ja instalado em $RuntimeDir." -ForegroundColor Green
}

if (-not (Test-Path $ElectronExe -PathType Leaf)) {
  Write-Host "Erro: electron.exe nao encontrado em $ElectronExe" -ForegroundColor Red
  exit 1
}

$DesktopDir = [Environment]::GetFolderPath("Desktop")
$ProgramsDir = [Environment]::GetFolderPath("Programs")

$ShortcutTargets = @(
  (Join-Path $DesktopDir "Meu Dia.lnk"),
  (Join-Path $ProgramsDir "Meu Dia.lnk")
)

$WshShell = New-Object -ComObject WScript.Shell
foreach ($LnkPath in $ShortcutTargets) {
  $LnkDir = Split-Path -Parent $LnkPath
  if (-not (Test-Path $LnkDir -PathType Container)) {
    New-Item -ItemType Directory -Path $LnkDir -Force | Out-Null
  }
  $Shortcut = $WshShell.CreateShortcut($LnkPath)
  $Shortcut.TargetPath = $ElectronExe
  $Shortcut.Arguments = "`"$DesktopAppDir`""
  $Shortcut.WorkingDirectory = $DesktopAppDir
  $Shortcut.IconLocation = "$IconIco,0"
  $Shortcut.Description = "Meu Dia - Assistente Diario"
  $Shortcut.Save()
  Write-Host "Atalho criado: $LnkPath" -ForegroundColor Green
}

Write-Host ""
Write-Host "Instalacao concluida! Voce ja pode abrir o 'Meu Dia' pela Area de Trabalho ou Menu Iniciar." -ForegroundColor Cyan
