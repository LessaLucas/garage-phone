param(
    [Parameter(Mandatory=$true)][string]$NodeExe,
    [Parameter(Mandatory=$true)][ValidateSet('painel','partida')][string]$Tipo
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $raiz
if ($Tipo -eq 'partida') {
    & $NodeExe 'ferramentas\comando.mjs' 'partida'
    exit $LASTEXITCODE
}
$local = Get-Content -Raw -Encoding UTF8 -LiteralPath "$raiz\local.json" | ConvertFrom-Json
$dados = Join-Path $local.diretorio 'dados'
$p = Start-Process -FilePath $NodeExe -ArgumentList 'src\servidor.mjs' -WorkingDirectory $raiz -WindowStyle Hidden -RedirectStandardOutput "$dados\painel.log" -RedirectStandardError "$dados\erros.log" -PassThru
$p.WaitForExit()
exit $p.ExitCode
