param(
  [int]$Port = 3847
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Net.Http
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12

$Root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$RootWithSep = $Root.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
$DataFile = Join-Path $Root "dados.json"
$GoogleBridgeFile = Join-Path $Root "google-bridge.json"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$MaxBodyBytes = 2097152

$AllowedFiles = @("index.html", "styles.css", "app.js", "radar.js", "gemini-assistant.js", "assistente-local.js", "dados.exemplo.json", "google-apps-script\code.gs")
$AllowedHosts = @("127.0.0.1:$Port", "localhost:$Port")
$AllowedOrigins = @("http://127.0.0.1:$Port", "http://localhost:$Port")

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".gs"   = "text/plain; charset=utf-8"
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
  $CspValue = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://generativelanguage.googleapis.com https://remotive.com https://jobicy.com https://api.github.com http://127.0.0.1:3848; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  $Header = "HTTP/1.1 $StatusCode $StatusText`r`n" +
            "Content-Type: $ContentType`r`n" +
            "Content-Length: $($BodyBytes.Length)`r`n" +
            "Cache-Control: no-store`r`n" +
            "X-Content-Type-Options: nosniff`r`n" +
            "X-Frame-Options: DENY`r`n" +
            "Referrer-Policy: no-referrer`r`n" +
            "Content-Security-Policy: $CspValue`r`n" +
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

function Clean-JobText([string]$Raw, [int]$MaxLen = 900) {
  if ([string]::IsNullOrWhiteSpace($Raw)) { return "" }
  $Clean = $Raw -replace '<[^>]+>', ' '
  $Clean = $Clean.Replace('&nbsp;', ' ').Replace('&amp;', '&').Replace('&lt;', '<').Replace('&gt;', '>').Replace('&quot;', '"').Replace('&#39;', "'")
  $Clean = ($Clean -replace '\s+', ' ').Trim()
  if ($Clean.Length -gt $MaxLen) {
    return $Clean.Substring(0, $MaxLen)
  }
  return $Clean
}

function Invoke-RadarSearch {
  $Sources = @(
    @{ kind = "remotar";  label = "remotar:suporte";      url = "https://api.remotar.com.br/jobs?search=suporte&limit=20" },
    @{ kind = "remotar";  label = "remotar:suporte_tec";  url = "https://api.remotar.com.br/jobs?search=suporte%20tecnico&limit=20" },
    @{ kind = "remotar";  label = "remotar:help_desk";    url = "https://api.remotar.com.br/jobs?search=help%20desk&limit=15" },
    @{ kind = "remotar";  label = "remotar:qa_junior";    url = "https://api.remotar.com.br/jobs?search=qa%20junior&limit=15" },
    @{ kind = "remotar";  label = "remotar:sistemas";     url = "https://api.remotar.com.br/jobs?search=analista%20de%20sistemas&limit=15" },
    @{ kind = "jobicy";   label = "jobicy:brazil";        url = "https://jobicy.com/api/jobs?count=25&geo=brazil" },
    @{ kind = "jobicy";   label = "jobicy:support";       url = "https://jobicy.com/api/jobs?count=15&tag=support" },
    @{ kind = "jobicy";   label = "jobicy:qa";            url = "https://jobicy.com/api/jobs?count=15&tag=qa" },
    @{ kind = "remotive"; label = "remotive:support";     url = "https://remotive.com/api/remote-jobs?category=customer-support&limit=20" },
    @{ kind = "remotive"; label = "remotive:qa";          url = "https://remotive.com/api/remote-jobs?category=qa&limit=10" },
    @{ kind = "github";   label = "github:qa-brasil";     url = "https://api.github.com/repos/qa-brasil/vagas/issues?state=open&per_page=10" },
    @{ kind = "github";   label = "github:frontendbr";    url = "https://api.github.com/repos/frontendbr/vagas/issues?state=open&per_page=10" },
    @{ kind = "github";   label = "github:backend-br";    url = "https://api.github.com/repos/backend-br/vagas/issues?state=open&per_page=10" }
  )

  $Http = New-Object System.Net.Http.HttpClient
  $Http.Timeout = [TimeSpan]::FromSeconds(9)
  $Http.DefaultRequestHeaders.Add("User-Agent", "MeuDiaRadar/2.0")
  $Http.DefaultRequestHeaders.Add("Accept", "application/json")

  $Tasks = @()
  foreach ($Src in $Sources) {
    $Tasks += $Http.GetByteArrayAsync($Src.url)
  }

  try {
    [System.Threading.Tasks.Task]::WaitAll($Tasks, 11000) | Out-Null
  } catch {
    # Falhas individuais tratadas abaixo por tarefa
  }

  $SeenIds = New-Object System.Collections.Generic.HashSet[string]
  $NormalizedJobs = New-Object System.Collections.ArrayList
  $Counts = @{ remotar = 0; jobicy = 0; remotive = 0; github = 0 }
  $Errors = New-Object System.Collections.ArrayList

  for ($i = 0; $i -lt $Sources.Count; $i++) {
    $Src = $Sources[$i]
    $Task = $Tasks[$i]

    if ($Task.Status -ne [System.Threading.Tasks.TaskStatus]::RanToCompletion) {
      [void]$Errors.Add($Src.label)
      continue
    }

    try {
      $RawJson = $Utf8NoBom.GetString($Task.Result)
      $Payload = $RawJson | ConvertFrom-Json

      if ($Src.kind -eq "remotar") {
        $Items = if ($Payload.data) { $Payload.data } else { @() }
        foreach ($Item in $Items) {
          if (-not $Item -or -not $Item.id -or -not $Item.title) { continue }
          $Id = "rmt_" + [string]$Item.id
          if (-not $SeenIds.Add($Id)) { continue }

          $Link = if ($Item.externalLink) { [string]$Item.externalLink } else { "https://remotar.com.br/job/" + [string]$Item.id }
          if ($Link -notmatch '^https?://') { continue }

          $CompName = if ($Item.company -and $Item.company.name) { [string]$Item.company.name } elseif ($Item.companyDisplayName) { [string]$Item.companyDisplayName } else { "Empresa via Remotar" }
          $TypeRaw = ([string]$Item.type).ToLowerInvariant()
          $ModelLabel = if ($TypeRaw -eq "hybrid") { "Híbrido" } elseif ($TypeRaw -eq "onsite") { "Presencial" } else { "Remoto" }
          $CityState = @([string]$Item.city, [string]$Item.state) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
          $LocLabel = if ($CityState.Count -gt 0) { $CityState -join "/" } else { $ModelLabel }
          if ($ModelLabel -eq "Híbrido" -and $LocLabel -match "São Paulo|SP") { $ModelLabel = "Híbrido (SP)" }

          $Tags = New-Object System.Collections.ArrayList
          if ($Item.jobTags) {
            foreach ($Tg in $Item.jobTags) {
              if ($Tg -and $Tg.name) { [void]$Tags.Add([string]$Tg.name) }
            }
          }
          if ($Item.jobCategories) {
            foreach ($Ct in $Item.jobCategories) {
              if ($Ct -and $Ct.name) { [void]$Tags.Add([string]$Ct.name) }
            }
          }

          $Desc = Clean-JobText ([string]$Item.description + " " + [string]$Item.jobRequirements) 900
          $JobObj = [PSCustomObject]@{
            id          = $Id
            source      = "remotar"
            platform    = "Remotar"
            type        = "CLT"
            company     = $CompName.Trim()
            title       = ([string]$Item.title).Trim()
            model       = $ModelLabel
            location    = $LocLabel
            description = $Desc
            tags        = [string[]]$Tags.ToArray([string])
            salary      = if ($Item.jobSalary) { [string]$Item.jobSalary } else { "" }
            publishedAt = if ($Item.createdAt) { [string]$Item.createdAt } else { "" }
            url         = $Link
          }
          [void]$NormalizedJobs.Add($JobObj)
          $Counts.remotar++
        }
      } elseif ($Src.kind -eq "jobicy") {
        $Items = if ($Payload.jobs) { $Payload.jobs } else { @() }
        foreach ($Item in $Items) {
          if (-not $Item -or -not $Item.id -or -not $Item.jobTitle) { continue }
          $Id = "jby_" + [string]$Item.id
          if (-not $SeenIds.Add($Id)) { continue }

          $Link = [string]$Item.url
          if ($Link -notmatch '^https?://') { continue }

          $JobTypeStr = if ($Item.jobType -is [System.Array]) { $Item.jobType -join ", " } else { [string]$Item.jobType }
          $IsFreela = $JobTypeStr -match 'contract|freelance|part-time'
          $SalaryStr = ""
          if ($Item.annualSalaryMin -or $Item.annualSalaryMax) {
            $Cur = if ($Item.salaryCurrency) { [string]$Item.salaryCurrency } else { "USD" }
            $SalaryStr = "$Cur $($Item.annualSalaryMin)-$($Item.annualSalaryMax)"
          }

          $DescText = if ($Item.jobDescription) { [string]$Item.jobDescription } else { [string]$Item.jobExcerpt }
          $JobObj = [PSCustomObject]@{
            id          = $Id
            source      = "jobicy"
            platform    = "Jobicy"
            type        = if ($IsFreela) { "FREELA" } else { "CLT" }
            company     = if ($Item.companyName) { ([string]$Item.companyName).Trim() } else { "Empresa Remota" }
            title       = Clean-JobText ([string]$Item.jobTitle) 180
            model       = "Remoto"
            location    = if ($Item.jobGeo) { ([string]$Item.jobGeo).Trim() } else { "Remoto" }
            description = Clean-JobText $DescText 900
            tags        = [string[]]@(@($JobTypeStr, [string]$Item.jobLevel) | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
            salary      = $SalaryStr
            publishedAt = if ($Item.pubDate) { [string]$Item.pubDate } else { "" }
            url         = $Link
          }
          [void]$NormalizedJobs.Add($JobObj)
          $Counts.jobicy++
        }
      } elseif ($Src.kind -eq "remotive") {
        $Items = if ($Payload.jobs) { $Payload.jobs } else { @() }
        foreach ($Item in $Items) {
          if (-not $Item -or -not $Item.id -or -not $Item.title) { continue }
          $Id = "rmv_" + [string]$Item.id
          if (-not $SeenIds.Add($Id)) { continue }

          $Link = [string]$Item.url
          if ($Link -notmatch '^https?://') { continue }

          $JobTypeStr = [string]$Item.job_type
          $IsFreela = $JobTypeStr -match 'contract|freelance'
          $TagsList = New-Object System.Collections.Generic.List[string]
          if ($Item.tags) {
            foreach ($Tg in $Item.tags) {
              if (-not [string]::IsNullOrWhiteSpace([string]$Tg)) { [void]$TagsList.Add([string]$Tg) }
            }
          }

          $JobObj = [PSCustomObject]@{
            id          = $Id
            source      = "remotive"
            platform    = "Remotive"
            type        = if ($IsFreela) { "FREELA" } else { "CLT" }
            company     = if ($Item.company_name) { ([string]$Item.company_name).Trim() } else { "Empresa Remota" }
            title       = ([string]$Item.title).Trim()
            model       = "Remoto"
            location    = if ($Item.candidate_required_location) { ([string]$Item.candidate_required_location).Trim() } else { "Internacional" }
            description = Clean-JobText ([string]$Item.description) 900
            tags        = [string[]]$TagsList.ToArray()
            salary      = if ($Item.salary) { [string]$Item.salary } else { "" }
            publishedAt = if ($Item.publication_date) { [string]$Item.publication_date } else { "" }
            url         = $Link
          }
          [void]$NormalizedJobs.Add($JobObj)
          $Counts.remotive++
        }
      } elseif ($Src.kind -eq "github") {
        $Items = if ($Payload -is [System.Array]) { $Payload } else { @() }
        $RepoTag = ($Src.label -split ":")[1]
        foreach ($Item in $Items) {
          if (-not $Item -or $Item.pull_request -or -not $Item.id -or -not $Item.title) { continue }
          $Id = "gh_" + [string]$Item.id
          if (-not $SeenIds.Add($Id)) { continue }

          $Link = [string]$Item.html_url
          if ($Link -notmatch '^https?://') { continue }

          $Labels = @()
          if ($Item.labels) {
            $Labels = @($Item.labels | ForEach-Object { [string]$_.name } | Where-Object { -not [string]::IsNullOrWhiteSpace($_) })
          }
          $TitleStr = ([string]$Item.title).Trim()
          $IsRemote = ($TitleStr + " " + ($Labels -join " ")) -match 'remoto|remote|home office'
          $IsSP = ($TitleStr + " " + ($Labels -join " ")) -match 's[aã]o paulo|\bsp\b'
          $ModelLabel = if ($IsRemote) { "Remoto" } elseif ($IsSP) { "Híbrido (SP)" } else { "Brasil" }
          $IsFreela = ($TitleStr + " " + ($Labels -join " ")) -match 'freela|freelance|pj'

          $JobObj = [PSCustomObject]@{
            id          = $Id
            source      = "github"
            platform    = "GitHub ($RepoTag)"
            type        = if ($IsFreela) { "FREELA" } else { "CLT" }
            company     = "Comunidade $RepoTag"
            title       = $TitleStr
            model       = $ModelLabel
            location    = if ($IsSP) { "São Paulo" } elseif ($IsRemote) { "Remoto" } else { "Brasil" }
            description = Clean-JobText ([string]$Item.body) 900
            tags        = [string[]]$Labels
            salary      = ""
            publishedAt = if ($Item.created_at) { [string]$Item.created_at } else { "" }
            url         = $Link
          }
          [void]$NormalizedJobs.Add($JobObj)
          $Counts.github++
        }
      }
    } catch {
      [void]$Errors.Add($Src.label)
    }
  }

  $Http.Dispose()

  return [PSCustomObject]@{
    ok        = $true
    fetchedAt = [DateTimeOffset]::Now.ToString("yyyy-MM-ddTHH:mm:sszzz")
    sources   = $Counts
    errors    = @($Errors)
    jobs      = @($NormalizedJobs)
  }
}

function Get-GoogleBridgeConfig {
  if (-not (Test-Path $GoogleBridgeFile -PathType Leaf)) {
    return $null
  }
  try {
    $Raw = [System.IO.File]::ReadAllText($GoogleBridgeFile, $Utf8NoBom)
    return ($Raw | ConvertFrom-Json)
  } catch {
    return $null
  }
}

function Invoke-GoogleBridgeRequest([string]$Action, [string]$HttpMethod = "GET", [string]$JsonBody = "") {
  $Cfg = Get-GoogleBridgeConfig
  if (-not $Cfg -or [string]::IsNullOrWhiteSpace($Cfg.webAppUrl) -or [string]::IsNullOrWhiteSpace($Cfg.token)) {
    return @{ status = 400; body = '{"ok":false,"error":"Ponte Google nao configurada. Preencha URL e Token na aba Gmail & Sheets."}' }
  }

  $BaseUrl = [string]$Cfg.webAppUrl
  $Sep = if ($BaseUrl.Contains("?")) { "&" } else { "?" }
  $TargetUrl = "{0}{1}action={2}&token={3}" -f $BaseUrl, $Sep, [System.Uri]::EscapeDataString($Action), [System.Uri]::EscapeDataString([string]$Cfg.token)

  $Handler = New-Object System.Net.Http.HttpClientHandler
  $Handler.AllowAutoRedirect = $true
  $Http = New-Object System.Net.Http.HttpClient($Handler)
  $Http.Timeout = [TimeSpan]::FromSeconds(18)

  try {
    if ($HttpMethod -eq "POST") {
      $Content = New-Object System.Net.Http.StringContent($JsonBody, $Utf8NoBom, "application/json")
      $Resp = $Http.PostAsync($TargetUrl, $Content).GetAwaiter().GetResult()
    } else {
      $Resp = $Http.GetAsync($TargetUrl).GetAwaiter().GetResult()
    }
    $RespText = $Resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    if ([string]::IsNullOrWhiteSpace($RespText)) {
      return @{ status = 502; body = '{"ok":false,"error":"Resposta vazia do Google Apps Script."}' }
    }
    return @{ status = [int]$Resp.StatusCode; body = $RespText }
  } catch {
    $ErrMsg = ($_.Exception.Message -replace '"', "'")
    return @{ status = 502; body = "{`"ok`":false,`"error`":`"Falha ao conectar ao Google Apps Script: $ErrMsg`"}" }
  } finally {
    $Http.Dispose()
    $Handler.Dispose()
  }
}

try {
  while ($true) {
    $Client = $Listener.AcceptTcpClient()
    $Client.ReceiveTimeout = 5000
    $Client.SendTimeout = 25000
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

      if ($Path -eq "/api/radar/buscar") {
        if ($Method -eq "GET") {
          $Result = Invoke-RadarSearch
          $JsonOut = $Result | ConvertTo-Json -Depth 6 -Compress
          Send-HttpResponse $Stream 200 "OK" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes($JsonOut))
        } else {
          Send-HttpResponse $Stream 405 "Method Not Allowed" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Method not allowed"}'))
        }
        continue
      }

      if ($Path -eq "/api/google/config") {
        if ($Method -eq "GET") {
          $Cfg = Get-GoogleBridgeConfig
          $OutObj = [PSCustomObject]@{
            ok         = $true
            configured = [bool]($Cfg -and -not [string]::IsNullOrWhiteSpace($Cfg.webAppUrl) -and -not [string]::IsNullOrWhiteSpace($Cfg.token))
            webAppUrl  = if ($Cfg -and $Cfg.webAppUrl) { [string]$Cfg.webAppUrl } else { "" }
          }
          $JsonOut = $OutObj | ConvertTo-Json -Compress
          Send-HttpResponse $Stream 200 "OK" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes($JsonOut))
        } elseif ($Method -eq "POST") {
          if (-not $ContentTypeHeader.StartsWith("application/json")) {
            Send-HttpResponse $Stream 415 "Unsupported Media Type" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"ok":false,"error":"Content-Type invalido"}'))
            continue
          }
          if ($ContentLength -lt 0 -or $ContentLength -gt 65536) {
            Send-HttpResponse $Stream 413 "Payload Too Large" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"ok":false,"error":"Payload excede o limite"}'))
            continue
          }
          $BodyBytes = if ($ContentLength -gt 0) { Read-ExactBytes $Stream $ContentLength } else { [byte[]]@() }
          $BodyText = $Utf8NoBom.GetString($BodyBytes)
          $Parsed = $BodyText | ConvertFrom-Json
          $UrlVal = ([string]$Parsed.webAppUrl).Trim()
          $TokenVal = ([string]$Parsed.token).Trim()
          $PrevCfg = Get-GoogleBridgeConfig
          if ([string]::IsNullOrWhiteSpace($TokenVal) -and $PrevCfg -and $PrevCfg.token) {
            $TokenVal = [string]$PrevCfg.token
          }
          if ($UrlVal -notmatch '^https://') {
            Send-HttpResponse $Stream 400 "Bad Request" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"ok":false,"error":"URL do App da Web deve comecar com https://"}'))
            continue
          }
          if ([string]::IsNullOrWhiteSpace($TokenVal)) {
            Send-HttpResponse $Stream 400 "Bad Request" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"ok":false,"error":"Informe o Token Secreto definido em Code.gs."}'))
            continue
          }
          $SaveJson = ([PSCustomObject]@{ webAppUrl = $UrlVal; token = $TokenVal } | ConvertTo-Json -Compress)
          $TempBridge = "$GoogleBridgeFile.tmp"
          [System.IO.File]::WriteAllText($TempBridge, $SaveJson, $Utf8NoBom)
          Move-Item -Path $TempBridge -Destination $GoogleBridgeFile -Force
          $RespObj = ([PSCustomObject]@{ ok = $true; configured = $true; webAppUrl = $UrlVal } | ConvertTo-Json -Compress)
          Send-HttpResponse $Stream 200 "OK" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes($RespObj))
        } else {
          Send-HttpResponse $Stream 405 "Method Not Allowed" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Method not allowed"}'))
        }
        continue
      }

      if ($Path -in @("/api/google/ping", "/api/google/gmail", "/api/google/calendar")) {
        if ($Method -ne "GET") {
          Send-HttpResponse $Stream 405 "Method Not Allowed" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Method not allowed"}'))
          continue
        }
        $ActionName = $Path.Replace("/api/google/", "")
        $BridgeRes = Invoke-GoogleBridgeRequest $ActionName "GET" ""
        $StatusCode = if ($BridgeRes.status -eq 200) { 200 } else { 502 }
        $StatusText = if ($StatusCode -eq 200) { "OK" } else { "Bad Gateway" }
        Send-HttpResponse $Stream $StatusCode $StatusText "application/json; charset=utf-8" ($Utf8NoBom.GetBytes([string]$BridgeRes.body))
        continue
      }

      if ($Path -eq "/api/google/sync-sheets") {
        if ($Method -ne "POST") {
          Send-HttpResponse $Stream 405 "Method Not Allowed" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"error":"Method not allowed"}'))
          continue
        }
        if ($ContentLength -lt 0 -or $ContentLength -gt $MaxBodyBytes) {
          Send-HttpResponse $Stream 413 "Payload Too Large" "application/json; charset=utf-8" ($Utf8NoBom.GetBytes('{"ok":false,"error":"Payload excede o limite"}'))
          continue
        }
        $BodyBytes = if ($ContentLength -gt 0) { Read-ExactBytes $Stream $ContentLength } else { [byte[]]@() }
        $BodyText = $Utf8NoBom.GetString($BodyBytes)
        $null = $BodyText | ConvertFrom-Json
        $BridgeRes = Invoke-GoogleBridgeRequest "sync_sheets" "POST" $BodyText
        $StatusCode = if ($BridgeRes.status -eq 200) { 200 } else { 502 }
        $StatusText = if ($StatusCode -eq 200) { "OK" } else { "Bad Gateway" }
        Send-HttpResponse $Stream $StatusCode $StatusText "application/json; charset=utf-8" ($Utf8NoBom.GetBytes([string]$BridgeRes.body))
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
