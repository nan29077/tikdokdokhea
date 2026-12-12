param([Parameter(Mandatory)][ValidateSet('start','stop')][string]$Action)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$entry = Join-Path $root 'server\index.ts'
$url = 'http://127.0.0.1:3098'
$logDir = Join-Path $root 'tmp'

function Get-PreviewListener {
    $listener = Get-NetTCPConnection -State Listen -LocalPort 3098 -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalAddress -in @('127.0.0.1','0.0.0.0','::') } |
        Select-Object -First 1
    if (!$listener) { return }

    $ownerId = $listener.OwningProcess
    $process = Get-Process -Id $ownerId
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId"
    $conflict = "3098 포트를 다른 프로그램이 사용 중입니다 (PID $ownerId). 해당 프로그램은 그대로 두었습니다."
    if ($listener.LocalAddress -ne '127.0.0.1' -or $info.Name -ne 'node.exe') { throw $conflict }

    $command = $info.CommandLine.Replace('/', '\')
    if ($command -notmatch ('\s"?' + [regex]::Escape($entry) + '"?\s+--dev\s*$')) {
        # npm run dev uses a relative entry path. Also verify this site's public asset.
        if ($command -notmatch '\s"?server\\index\.ts"?\s+--dev\s*$') { throw $conflict }
        $icon = Invoke-WebRequest -UseBasicParsing -Uri "$url/mark.svg" -TimeoutSec 4 -MaximumRedirection 0
        $expected = [IO.File]::ReadAllBytes((Join-Path $root 'web\public\mark.svg'))
        if ([Convert]::ToBase64String($icon.RawContentStream.ToArray()) -cne [Convert]::ToBase64String($expected)) {
            throw $conflict
        }
    }
    return $process
}

function Wait-PreviewReady($Process) {
    $limit = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $limit) {
        if ($Process.HasExited) { break }
        try {
            $site = Invoke-RestMethod -Uri "$url/api/public" -UseBasicParsing -TimeoutSec 2 -MaximumRedirection 0
            if ($site.config -and !$Process.HasExited) { return }
        } catch {
            # Vite and the local database may still be starting.
        }
        Start-Sleep -Milliseconds 350
    }
    throw "미리보기가 응답하지 않습니다. $logDir\preview-3098-error.log 파일을 확인해 주세요."
}

try {
    $running = Get-PreviewListener
    if ($Action -eq 'stop') {
        if (!$running) {
            Write-Host '미리보기 서버가 이미 꺼져 있습니다.'
            exit 0
        }
        Stop-Process -InputObject $running -ErrorAction Stop
        if (!$running.WaitForExit(5000)) { throw '서버 종료를 확인하지 못했습니다.' }
        Write-Host "미리보기 서버를 종료했습니다 (PID $($running.Id))."
        exit 0
    }

    if ($running) {
        Write-Host '기존 미리보기 서버를 사용합니다.'
    } else {
        $node = Get-Command node.exe -ErrorAction SilentlyContinue
        if (!$node -or [version]((& $node.Source --version).TrimStart('v')) -lt [version]'24.12.0') {
            throw 'Node.js 24.12 이상을 설치해 주세요.'
        }
        if (!(Test-Path -LiteralPath (Join-Path $root 'node_modules\vite\package.json'))) {
            throw "프로젝트 폴더에서 npm ci 명령으로 패키지를 설치한 뒤 다시 실행해 주세요."
        }
        [IO.Directory]::CreateDirectory($logDir) | Out-Null
        $env:PORT = '3098'
        $env:NODE_ENV = 'development'
        $env:ORIGIN = 'http://localhost:3098'
        Write-Host '미리보기 서버를 시작합니다...'
        $running = Start-Process -WindowStyle Hidden -FilePath $node.Source -WorkingDirectory $root -PassThru `
            -ArgumentList '--env-file-if-exists=.env', ('"' + $entry + '"'), '--dev' `
            -RedirectStandardOutput (Join-Path $logDir 'preview-3098.log') `
            -RedirectStandardError (Join-Path $logDir 'preview-3098-error.log')
    }
    Wait-PreviewReady $running
    Write-Host "미리보기 준비 완료  $url  (PID $($running.Id))"
    exit 0
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
