# Use uma cópia local, extraída e revisada. Nunca executa git pull nem baixa uma versão.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Origem)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\windows.ps1"
$raiz = Split-Path $PSScriptRoot -Parent
$origemNova = (Resolve-Path -LiteralPath $Origem).Path.TrimEnd('\')
if ($origemNova -eq $raiz -or $origemNova.StartsWith($raiz+'\',[StringComparison]::OrdinalIgnoreCase)) {
    throw 'Extraia o novo código fora da instalação atual.'
}
$nodeExe = Obter-Node
$local = Get-Content -Raw -Encoding UTF8 -LiteralPath "$raiz\local.json" | ConvertFrom-Json
$pacote = Get-Content -Raw -Encoding UTF8 -LiteralPath "$origemNova\package.json" | ConvertFrom-Json
if ($pacote.name -ne 'garage-phone' -or -not $pacote.version) { throw 'Pacote incompatível.' }
Confirmar-Tarefas $raiz
if (-not (Get-ScheduledTask -TaskName 'GaragePhone' -TaskPath '\' -ErrorAction SilentlyContinue)) {
    throw 'Use a atualização manual para a instalação sem tarefas.'
}
if (-not (Confirmar-GaragePhone "Conferiu a origem, fez backup e quer testar e aplicar a versão $($pacote.version)?")) { return }
Push-Location -LiteralPath $origemNova
try {
    & $nodeExe (Join-Path 'ferramentas' 'verificar.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Pacote incompleto ou com dados privados.' }
    & $nodeExe --test 'testes/*.test.mjs'
    if ($LASTEXITCODE -ne 0) { throw 'Os testes falharam. A instalação não foi alterada.' }
} finally { Pop-Location }

$itens = @('src','publico','testes','docs','package.json','package-lock.json','Instalar.cmd','LICENSE','README.md','SECURITY.md','CONTRIBUTING.md','eslint.config.js','local.exemplo.json','ferramentas')
foreach ($item in $itens) {
    if (-not (Test-Path -LiteralPath "$origemNova\$item")) { throw "Pacote sem $item." }
}
$antes = (Get-Content -Raw -Encoding UTF8 -LiteralPath "$raiz\package.json" | ConvertFrom-Json).version
$backup = Join-Path (Split-Path $raiz -Parent) ('GaragePhone-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
Aguardar-Parada "$($local.diretorio)\dados"
$alterados = @()
try {
    foreach ($item in $itens) {
        if (Test-Path -LiteralPath "$raiz\$item") { Move-Item -LiteralPath "$raiz\$item" -Destination $backup }
        $alterados += $item
        Copy-Item -LiteralPath "$origemNova\$item" -Destination "$raiz\$item" -Recurse
    }
    Start-ScheduledTask -TaskName 'GaragePhone' -TaskPath '\'
    Esperar-GaragePhone $local.porta $pacote.version
} catch {
    $motivo = $_.Exception.Message
    Aguardar-Parada "$($local.diretorio)\dados"
    $falha = Join-Path $backup 'incompleto'
    New-Item -ItemType Directory -Path $falha | Out-Null
    foreach ($item in $alterados) {
        if (Test-Path -LiteralPath "$raiz\$item") { Move-Item -LiteralPath "$raiz\$item" -Destination $falha }
        if (Test-Path -LiteralPath "$backup\$item") { Move-Item -LiteralPath "$backup\$item" -Destination $raiz }
    }
    Start-ScheduledTask -TaskName 'GaragePhone' -TaskPath '\'
    Esperar-GaragePhone $local.porta $antes
    throw "O código anterior foi restaurado. Motivo: $motivo"
}
Write-Host "Atualização concluída. Backup do código em $backup."
