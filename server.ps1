param(
  [int]$Port = 3847
)

$ErrorActionPreference = "Stop"
$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$RootWithSep = $Root.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
$DataFile = Join-Path $Root "dados.json"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$MaxBodyBytes = 2097152

$AllowedFiles = @("index.html", "styles.css", "app.js", "dados.exemplo.json")
$AllowedHosts = @("127.0.0.1:$Port", "localhost:$Port")
$AllowedOrigins = @("http://127.0.0.1:$Port", "http://localhost:$Port")

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".ico"  = "image/x-icon"
}

$Listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
try {
  $Listener.Start()
} catch {
  Write-Host "Nao foi possivel iniciar na porta $Port. Verifique se o painel ja esta aberto em http://127.0.0.1:$Port/" -ForegroundColor Yellow
  exit 1
}

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host "  Meu Dia — Painel do Assistente Antigravity" -ForegroundColor Cyan
Write-Host "  Endereco: http://127.0.0.1:$Port/" -ForegroundColor Green
Write-Host "  Dados:    $DataFile" -ForegroundColor Gray
Write-Host "  Pressione Ctrl+C para encerrar." -ForegroundColor DarkGray
Write-Host "====================================================" -ForegroundColor Cyan

function Send-HttpResponse($Stream, [int]$StatusCode, [string]$StatusText, [string]$ContentType, [byte[]]$BodyBytes) {
  $Header = "HTTP/1.1 $StatusCode $StatusText`r`n" +
            "Content-Type: $ContentType`r`n" +
            "Content-Length: $($BodyBytes.Length)`r`n" +
            "Cache-Control: no-store`r`n" +
            "X-Content-Type-Options: nosniff`r`n" +
            "X-Frame-Options: DENY`r`n" +
            "Referrer-Policy: no-referrer`r`n" +
            "Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`r`n" +
            "Connection: close`r`n`r`n"
  $HeaderBytes = [System.Text.Encoding]::ASCII.GetBytes($Header)
  $Stream.Write($HeaderBytes, 0, $HeaderBytes.Length)
  if ($BodyBytes.Length -gt 0) {
    $Stream.Write($BodyBytes, 0, $BodyBytes.Length)
  }
  $Stream.Flush()
}

function Read-ExactBytes($Stream, [int]$Count) {
  $Buffer = New-Object byte[] $Count
  $Offset = 0
  while ($Offset -lt $Count) {
    $Read = $Stream.Read($Buffer, $Offset, $Count - $Offset)
    if ($Read -le 0) { break }
    $Offset += $Read
  }
  if ($Offset -eq 0) { return [byte[]]@() }
  if ($Offset -lt $Count) {
    return $Buffer[0..($Offset - 1)]
  }
  return $Buffer
}

try {
  while ($true) {
    $Client = $Listener.AcceptTcpClient()
    $Client.ReceiveTimeout = 5000
    $Client.SendTimeout = 5000
    try {
      $Stream = $Client.GetStream()
      $HeaderMem = New-Object System.IO.MemoryStream
      $Prev = New-Object byte[] 4
      $FoundEnd = $false
      while (-not $FoundEnd) {
        $B = $Stream.ReadByte()
        if ($B -lt 0) { break }
        $HeaderMem.WriteByte([byte]$B)
        $Prev[0] = $Prev[1]; $Prev[1] = $Prev[2]; $Prev[2] = $Prev[3]; $Prev[3] = [byte]$B
        if ($Prev[0] -eq 13 -and $Prev[1] -eq 10 -and $Prev[2] -eq 13 -and $Prev[3] -eq 10) {
          $FoundEnd = $true
        }
        if ($HeaderMem.Length -gt 65536) { break }
      }
      if (-not $FoundEnd) { continue }

      $HeaderText = [System.Text.Encoding]::ASCII.GetString($HeaderMem.ToArray())
      $Lines = $HeaderText -split "`r`n"
      $RequestParts = $Lines[0] -split " "
      if ($RequestParts.Count -lt 2) { continue }

      $Method = $RequestParts[0].ToUpperInvariant()
      $RawUrl = $RequestParts[1]
      $Path = ($RawUrl -split "\?")[0]

      $ContentLength = 0
      $HostHeader = ""
      $OriginHeader = ""
      $ContentTypeHeader = ""
      for ($i = 1; $i -lt $Lines.Count; $i++) {
        if ($Lines[$i] -match "^Content-Length:\s*(\d+)") {
          $ContentLength = [int]$Matches[1]
        } elseif ($Lines[$i] -match "^Host:\s*(.+)$") {
          $HostHeader = $Matches[1].Trim().ToLowerInvariant()
        } elseif ($Lines[$i] -match "^Origin:\s*(.+)$") {
          $OriginHeader = $Matches[1].Trim().TrimEnd("/").ToLowerInvariant()
        } elseif ($Lines[$i] -match "^Content-Type:\s*(.+)$") {
          $ContentTypeHeader = $Matches[1].Trim().ToLowerInvariant()
        }
      }

      if (-not $HostHeader -or ($AllowedHosts -notcontains $HostHeader)) {
        Send-HttpResponse $Stream 403 "Forbidden" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Host nao autorizado"}'))
        continue
      }

      if ($OriginHeader -and ($AllowedOrigins -notcontains $OriginHeader)) {
        Send-HttpResponse $Stream 403 "Forbidden" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Origem nao autorizada"}'))
        continue
      }

      if ($Path -eq "/api/dados") {
        if ($Method -eq "GET") {
          $JsonText = if (Test-Path $DataFile) { [System.IO.File]::ReadAllText($DataFile, $Utf8NoBom) } else { "{}" }
          Send-HttpResponse $Stream 200 "OK" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes($JsonText))
        } elseif ($Method -eq "POST") {
          if (-not $ContentTypeHeader.StartsWith("application/json")) {
            Send-HttpResponse $Stream 415 "Unsupported Media Type" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Content-Type invalido"}'))
            continue
          }
          if ($ContentLength -lt 0 -or $ContentLength -gt $MaxBodyBytes) {
            Send-HttpResponse $Stream 413 "Payload Too Large" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Payload excede o limite"}'))
            continue
          }
          $BodyBytes = if ($ContentLength -gt 0) { Read-ExactBytes $Stream $ContentLength } else { [byte[]]@() }
          $BodyText = $Utf8NoBom.GetString($BodyBytes)
          # Validate JSON before writing so dados.json is never corrupted
          $null = $BodyText | ConvertFrom-Json
          $TempFile = "$DataFile.tmp"
          [System.IO.File]::WriteAllText($TempFile, $BodyText, $Utf8NoBom)
          Move-Item -Path $TempFile -Destination $DataFile -Force
          Send-HttpResponse $Stream 200 "OK" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"ok":true}'))
        } else {
          Send-HttpResponse $Stream 405 "Method Not Allowed" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Method not allowed"}'))
        }
        continue
      }

      if ($Path -eq "/") { $Path = "/index.html" }
      $RelPath = $Path.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
      if ($AllowedFiles -notcontains $RelPath.ToLowerInvariant()) {
        Send-HttpResponse $Stream 404 "Not Found" "text/plain; charset=utf-8" ($Utf8NoBom.GetBytes("Arquivo nao encontrado"))
        continue
      }

      $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $RelPath))
      if (-not $FullPath.StartsWith($RootWithSep, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
        Send-HttpResponse $Stream 404 "Not Found" "text/plain; charset=utf-8" ($Utf8NoBom.GetBytes("Arquivo nao encontrado"))
        continue
      }

      $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
      $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
      $FileBytes = [System.IO.File]::ReadAllBytes($FullPath)
      Send-HttpResponse $Stream 200 "OK" $ContentType $FileBytes
    } catch {
      try {
        Send-HttpResponse $Stream 500 "Internal Server Error" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Erro interno ao processar requisicao"}'))
      } catch {}
    } finally {
      $Client.Close()
    }
  }
} finally {
  $Listener.Stop()
}
