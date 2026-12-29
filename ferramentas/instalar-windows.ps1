# Execute na conta que vai operar o painel.
[CmdletBinding()]
param(
    [string]$Diretorio,
    [string]$Sdk,
    [string]$Emulador,
    [int]$Porta,
    [string]$ArquivoZip,
    [ValidateRange(1,15)][int]$MaximoAbertos,
    [switch]$SemTarefas,
    [switch]$Rapido,
    [switch]$Abrir,
    [switch]$Verificar,
    [switch]$Json
)
$ErrorActionPreference = 'Stop'
$raiz = Split-Path $PSScriptRoot -Parent
. "$PSScriptRoot\windows.ps1"
. "$PSScriptRoot\preparacao.ps1"

if ($Json -and -not $Verificar) { throw 'Use -Json com -Verificar.' }
try {
    if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) { throw 'A instalação dos emuladores requer Windows x64.' }
    if ($raiz -match '[&|<>^%!"\r\n]') { throw 'Extraia o código para um caminho sem caracteres especiais.' }
    $arquivo = Join-Path $raiz 'local.json'
    $existente = Test-Path -LiteralPath $arquivo
    $perguntar = -not ($Rapido -or $Verificar)
    if ($existente) {
        $config = Get-Content -LiteralPath $arquivo -Raw -Encoding UTF8 | ConvertFrom-Json
        $binario = if ($config.emulador) { $config.emulador } else { Join-Path $config.sdk 'emulator\emulator.exe' }
        if (($Diretorio -and $Diretorio -ne $config.diretorio) -or ($Sdk -and $Sdk -ne $config.sdk) -or
            ($Porta -and $Porta -ne $config.porta) -or ($Emulador -and $Emulador -ne $binario)) {
            throw 'Parâmetros diferentes de local.json. A configuração atual foi preservada.'
        }
        $Diretorio = $config.diretorio
        $Sdk = $config.sdk
        $Porta = $config.porta
        $Emulador = $binario
    } else {
        if (-not $Diretorio) {
            $Diretorio = Join-Path $env:LOCALAPPDATA 'GaragePhoneDados'
            if ($perguntar) { $Diretorio = Pedir-Pasta 'Pasta exclusiva para os Androids e os dados' $Diretorio }
        }
        if (-not $Sdk) {
            $Sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
            if ($env:ANDROID_HOME) { $Sdk = $env:ANDROID_HOME }
            if ($perguntar) { $Sdk = Pedir-Pasta 'Pasta do Android SDK' $Sdk }
        }
        if (-not $Porta) { $Porta = 8793 }
        if (-not $MaximoAbertos) {
            $MaximoAbertos = 1
            if ($perguntar) {
                $escolha = Read-Host 'Limite de Androids ligados ao mesmo tempo (1 a 15) [1]'
                if ($escolha) {
                    if ($escolha -notmatch '^([1-9]|1[0-5])$') { throw 'Escolha um limite de 1 a 15.' }
                    $MaximoAbertos = [int]$escolha
                }
            }
        }
    }
    foreach ($caminho in @($Sdk,$Diretorio)) {
        if ($caminho -notmatch '^[a-z]:[\\/].+' -or $caminho -match '[&|<>^%!"\r\n]') { throw 'Use caminhos absolutos em disco local, sem caracteres especiais de shell.' }
    }
    $Sdk = [IO.Path]::GetFullPath($Sdk).TrimEnd('\','/')
    $Diretorio = [IO.Path]::GetFullPath($Diretorio).TrimEnd('\','/')
    if (-not $Emulador) { $Emulador = Join-Path $Sdk 'emulator\emulator.exe' }
    if ($Emulador -notmatch '^[a-z]:[\\/].*[\\/]emulator\.exe$' -or $Emulador -match '[&|<>^%!"\r\n]') {
        throw 'Indique o caminho absoluto de emulator.exe.'
    }
    $pastas = @($raiz,$Diretorio,$Sdk)
    foreach ($pasta in $pastas) {
        if ($pasta.Length -le 2 -or @($pastas | Where-Object { ($_+'\').StartsWith($pasta+'\',[StringComparison]::OrdinalIgnoreCase) }).Count -ne 1) {
            throw 'Escolha pastas separadas para código, SDK e dados, fora da raiz do volume.'
        }
    }
    $plano = Testar-Preparacao $raiz $Diretorio $Sdk $Emulador $Porta $existente $SemTarefas.IsPresent
} catch {
    if (-not $Json) { throw }
    $plano = @{ estado='bloqueado'; bloqueios=@($_.Exception.Message); avisos=@() }
}
if ($Json) {
    $plano | ConvertTo-Json -Depth 5 -Compress
    return
}
Write-Host 'GaragePhone | Preparação do Windows'
Write-Host "Dados em $Diretorio ($($plano.dados.tipo), $($plano.dados.livreGb) GB livres)"
Write-Host "SDK em $Sdk"
Write-Host "Painel em http://127.0.0.1:$Porta"
if ($plano.pacotesAusentes.Count) { Write-Host ('Faltam no SDK: ' + ($plano.pacotesAusentes -join ', ')) }
foreach ($aviso in $plano.avisos) { Write-Warning $aviso }
if ($plano.bloqueios.Count) { throw ($plano.bloqueios -join [Environment]::NewLine) }
if ($Verificar) { Write-Host "Resultado: $($plano.estado). Nenhuma alteração realizada."; return }

$versao = (Get-Content -LiteralPath "$raiz\package.json" -Encoding UTF8 -Raw | ConvertFrom-Json).version
if ($plano.estado -eq 'em_execucao') {
    Esperar-GaragePhone $Porta $versao
    if ($Abrir) { Start-Process "http://127.0.0.1:$Porta/" }
    return
}
if ($Rapido -and $plano.avisos.Count -and -not (Confirmar-GaragePhone 'Continuar com os avisos acima?')) { throw 'Instalação cancelada antes de alterar o computador.' }
$nodeExe = Obter-Node
$opcoes = @('--sdk', $Sdk, '--diretorio', $Diretorio, '--porta', $Porta)
if ($Emulador -ne (Join-Path $Sdk 'emulator\emulator.exe')) { $opcoes += @('--emulador', $Emulador) }
if (-not $existente) { $opcoes += @('--maximo', $MaximoAbertos) }
& $nodeExe (Join-Path $PSScriptRoot 'configurar.mjs') @opcoes
if ($LASTEXITCODE -ne 0) { throw 'Não foi possível preparar a pasta de dados.' }
Preparar-Android $Sdk $ArquivoZip $Emulador
if (-not (Test-Path -LiteralPath "$Diretorio\dados\auth.json")) {
    Write-Host 'Defina a senha do administrador. Ela não aparecerá na tela.'
    & $nodeExe (Join-Path $PSScriptRoot 'senha.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Defina a senha antes de iniciar o painel.' }
}
& $nodeExe (Join-Path $PSScriptRoot 'diagnostico.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Revise as pendências e repita a instalação. Os dados existentes serão mantidos.' }
if ($SemTarefas) {
    Write-Host 'Configuração concluída. Na pasta do código, execute node src/servidor.mjs.'
    return
}
Registrar-Tarefas $raiz $nodeExe
Start-ScheduledTask -TaskName 'GaragePhone' -TaskPath '\'
Esperar-GaragePhone $Porta $versao
Write-Host 'O painel abrirá a cada login. Ligar Androids no login é opcional e começa desativado.'
if ($Abrir) { Start-Process "http://127.0.0.1:$Porta/" }
