$ErrorActionPreference = 'Stop'
if (-not (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue)) {
    throw 'Instale o Node.js 22.15+ ou execute instalar-windows.ps1.'
}
& node.exe "$PSScriptRoot\diagnostico.mjs"
if ($LASTEXITCODE -ne 0) { throw 'Há pendências no diagnóstico.' }
