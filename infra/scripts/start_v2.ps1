# Non-elevated startup script for Taiwan Stock Market Pro Dashboard v2 + XQ DDE Agent
# Uses explicit PID tracking (never wildcard-kills unrelated Python processes)

param(
    [int]$Port = 8765,
    [switch]$NoXqAgent
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Py = Join-Path $Root ".venv\Scripts\python.exe"
$ApiPidFile = Join-Path $Root "data_local\api.pid"
$AgentPidFile = Join-Path $Root "data_local\xq_agent.pid"

New-Item -ItemType Directory -Force -Path (Join-Path $Root "data_local") | Out-Null

function Stop-ByPidFile([string]$PidPath, [string]$Label) {
    if (Test-Path $PidPath) {
        $OldPid = Get-Content $PidPath -ErrorAction SilentlyContinue
        if ($OldPid -and (Get-Process -Id $OldPid -ErrorAction SilentlyContinue)) {
            Write-Host "Stopping existing $Label (PID $OldPid)..."
            Stop-Process -Id $OldPid -Force
        }
        Remove-Item $PidPath -Force -ErrorAction SilentlyContinue
    }
}

Stop-ByPidFile $ApiPidFile "v2 API"
Stop-ByPidFile $AgentPidFile "XQ DDE Agent"

Write-Host "Starting v2 FastAPI BFF on http://127.0.0.1:$Port (non-elevated)..."
$ApiProc = Start-Process -FilePath $Py -ArgumentList "-m", "uvicorn", "api.main:create_app", "--factory", "--host", "127.0.0.1", "--port", "$Port" -WorkingDirectory $Root -PassThru -WindowStyle Hidden
$ApiProc.Id | Set-Content -Path $ApiPidFile -Encoding ascii
Write-Host "v2 API started (PID $($ApiProc.Id)) -> http://127.0.0.1:$Port"

if (-not $NoXqAgent) {
    Write-Host "Starting non-elevated XQ DDEML Agent -> http://127.0.0.1:$Port ..."
    $AgentProc = Start-Process -FilePath $Py -ArgumentList "-m", "desktop_agent.xq_dde_agent", "$Port" -WorkingDirectory $Root -PassThru -WindowStyle Hidden
    $AgentProc.Id | Set-Content -Path $AgentPidFile -Encoding ascii
    Write-Host "XQ DDE Agent started (PID $($AgentProc.Id))"
}
