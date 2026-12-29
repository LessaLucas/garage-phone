# Executar com pwsh -NoProfile -File testes/windows.ps1
# Não registra tarefas, não usa a rede e não abre emuladores.
$ErrorActionPreference = 'Stop'
$codigo = Split-Path $PSScriptRoot -Parent
foreach ($arquivo in Get-ChildItem -LiteralPath "$codigo\ferramentas" -Filter '*.ps1') {
    $erros = $null
    $tokens = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile($arquivo.FullName,[ref]$tokens,[ref]$erros)
    if ($erros) { throw $erros[0] }
    Write-Host "Sintaxe OK | $($arquivo.Name)"
}

function Testar-Atualizacao([bool]$Quebrar) {
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
    $atual = Join-Path $tmp 'painel antigo'
    $novo = Join-Path $tmp 'versao nova'
    try {
        foreach ($pasta in @($atual,$novo)) {
            $versao = if ($pasta -eq $atual) {'1.0.0'} else {'2.0.0'}
            foreach ($sub in @('src','publico','testes','docs','ferramentas')) {
                $dir = Join-Path $pasta $sub
                New-Item -ItemType Directory -Path $dir -Force | Out-Null
                Set-Content -LiteralPath "$dir\versao.txt" -Value $versao
            }
            foreach ($item in @('package-lock.json','Instalar.cmd','LICENSE','README.md','SECURITY.md','CONTRIBUTING.md','eslint.config.js','local.exemplo.json')) {
                Set-Content -LiteralPath "$pasta\$item" -Value $versao
            }
            @{name='garage-phone';version=$versao} | ConvertTo-Json | Set-Content -LiteralPath "$pasta\package.json" -Encoding ASCII
        }
        Set-Content -LiteralPath "$atual\local.json" -Value '{"diretorio":"intacto","porta":8793}' -Encoding ASCII
        Set-Content -LiteralPath "$novo\ferramentas\verificar.mjs" -Value 'process.exitCode=0;' -Encoding ASCII
        Set-Content -LiteralPath "$novo\testes\exemplo.test.mjs" -Value 'import test from "node:test"; test("arquivo de teste",()=>{});' -Encoding ASCII
        Copy-Item -LiteralPath "$codigo\ferramentas\atualizar.ps1" -Destination "$atual\ferramentas"
        # Substituir todas as integrações com o Windows em uma pasta descartável.
        @'
function Confirmar-GaragePhone { return $true }
function Obter-Node { return (Get-Command node -CommandType Application | Select-Object -First 1).Source }
function Confirmar-Tarefas {}
function Get-ScheduledTask { return $true }
function Start-ScheduledTask {}
function Aguardar-Parada {}
function Esperar-GaragePhone([int]$Porta,[string]$Versao) {
  if ($Quebrar -and $Versao -eq '2.0.0') { throw 'Falha de teste' }
}
'@ | Set-Content -LiteralPath "$atual\ferramentas\windows.ps1" -Encoding ASCII
        $falhou = $false
        try { & "$atual\ferramentas\atualizar.ps1" -Origem $novo }
        catch {
            if ($_.Exception.Message -notlike '*anterior foi restaurado*Falha de teste*') { throw }
            $falhou = $true
        }
        if ($falhou -ne $Quebrar) { throw 'Resultado de atualização inesperado.' }
        $esperado = if ($Quebrar) {'1.0.0'} else {'2.0.0'}
        foreach ($sub in @('src','publico','testes','docs','ferramentas')) {
            if ((Get-Content -LiteralPath "$atual\$sub\versao.txt") -ne $esperado) { throw "Versão incorreta em $sub" }
        }
        if ((Get-Content -LiteralPath "$atual\local.json" | ConvertFrom-Json).diretorio -ne 'intacto') { throw 'Configuração alterada.' }
        Write-Host "OK | versão final $esperado, configuração preservada"
    } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force } }
}
Testar-Atualizacao $false
Testar-Atualizacao $true

function Testar-Tarefas {
    . "$codigo\ferramentas\windows.ps1"
    $tarefas = @{}
    function Obter-UsuarioLocal { return 'operador' }
    function Get-ScheduledTask { param($TaskName) return $tarefas[$TaskName] }
    function New-ScheduledTaskPrincipal { param($UserId,$LogonType,$RunLevel) return @{Conta=$UserId;Nivel=$RunLevel;Logon=$LogonType} }
    function New-ScheduledTaskTrigger { param([switch]$AtLogOn,$User) return @{Login=$AtLogOn;Conta=$User} }
    function New-ScheduledTaskAction { param($Execute,$Argument,$WorkingDirectory) return @{Arguments=$Argument;WorkingDirectory=$WorkingDirectory} }
    function New-ScheduledTaskSettingsSet { param($RestartCount) return @{Reiniciar=$RestartCount} }
    function Register-ScheduledTask {
        param($TaskName,$Action,$Trigger,$Settings,$Principal)
        $tarefas[$TaskName] = @{Actions=@($Action);Gatilho=$Trigger;Regra=$Settings;Conta=$Principal}
    }
    $projeto = 'D:\Apps locais\GaragePhone'
    $bin = 'C:\Program Files\nodejs\node.exe'
    Registrar-Tarefas $projeto $bin
    Registrar-Tarefas $projeto $bin
    if ($tarefas.Count -ne 2) { throw 'Quantidade de tarefas incorreta.' }
    $painel = $tarefas['GaragePhone']
    $partida = $tarefas['GaragePhone - Partida']
    if ($painel.Conta.Nivel -ne 'Limited' -or $painel.Conta.Logon -ne 'Interactive' -or $painel.Regra.Reiniciar -ne 3) { throw 'Conta ou reinício incorretos.' }
    if ($partida.Gatilho.Delay -ne 'PT3M' -or $partida.Actions[0].Arguments -notlike '*-Tipo partida') { throw 'Partida incorreta.' }
    if ($painel.Actions[0].Arguments -notlike '*"C:\Program Files\nodejs\node.exe" -Tipo painel') { throw 'Caminho com espaços incorreto.' }
    $recusa = $false
    try { Registrar-Tarefas 'D:\Outro' $bin } catch { $recusa = $_.Exception.Message -like '*outra instalação*' }
    if (-not $recusa) { throw 'Tarefas de terceiros não podem ser substituídas.' }
    Write-Host 'OK | tarefas simuladas, caminhos com espaços e proteção de outra instalação'
}
Testar-Tarefas

function Testar-FerramentasAndroid {
    . "$codigo\ferramentas\windows.ps1"
    function Confirmar-GaragePhone { throw 'Este teste não deve solicitar downloads.' }
    function Invoke-WebRequest { throw 'Rede proibida nos testes.' }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
    $sdk = Join-Path $tmp 'Android SDK'
    $zip = Join-Path $tmp 'ferramentas de teste.zip'
    $fonte = Join-Path $tmp 'cmdline-tools'
    try {
        New-Item -ItemType Directory -Path "$fonte\bin" -Force | Out-Null
        Set-Content -LiteralPath "$fonte\bin\leia.txt" -Value 'incompleto'
        Compress-Archive -LiteralPath $fonte -DestinationPath $zip
        $bloqueado = $false
        try { Obter-SdkManager $sdk $zip } catch { $bloqueado = $_.Exception.Message -like '*ZIP Windows*' }
        if (-not $bloqueado -or (Test-Path -LiteralPath "$sdk\cmdline-tools\latest")) { throw 'ZIP incompleto aceito.' }
        Set-Content -LiteralPath "$fonte\bin\sdkmanager.bat" -Value 'ferramenta fictícia'
        Compress-Archive -LiteralPath $fonte -DestinationPath $zip -Force
        $gerente = Obter-SdkManager $sdk $zip
        if ((Get-Content -LiteralPath $gerente) -ne 'ferramenta fictícia') { throw 'Extração do SDK falhou.' }
        Set-Content -LiteralPath $gerente -Value 'versão do operador'
        $repetido = Obter-SdkManager $sdk $zip
        if ((Get-Content -LiteralPath $repetido) -ne 'versão do operador') { throw 'A reinstalação substituiu o SDK.' }
        $emulador = Join-Path $sdk 'emulator\emulator.exe'
        foreach ($arq in @($emulador,(Join-Path $sdk 'platform-tools\adb.exe'),(Join-Path $sdk 'system-images\android-35\google_apis_playstore\x86_64\system.img'))) {
            New-Item -ItemType Directory -Path (Split-Path $arq -Parent) -Force | Out-Null
            Set-Content -LiteralPath $arq -Value 'simulado'
        }
        Preparar-Android $sdk '' $emulador
        Write-Host 'OK | ZIP do SDK, rejeição de pacote incompleto e reutilização sem downloads'
    } finally {
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
    }
}
Testar-FerramentasAndroid

function Testar-Preparo {
    . "$codigo\ferramentas\windows.ps1"
    . "$codigo\ferramentas\preparacao.ps1"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
    $dados = Join-Path $tmp 'Dados'
    $sdk = Join-Path $tmp 'Android SDK'
    $externo = Join-Path $tmp 'Fora\emulator.exe'
    $pc = @{ x64=$true; hipervisor=$true; virtualizacao=$true; aehd=$false; processosAndroid=0; winget=$true; livreMb=9000 }
    $disco = @{tipo='SSD'; livreGb=80}
    function Ler-Computador { return $pc }
    function Ler-Volume { return $disco }
    function Confirmar-Tarefas {}
    function Consultar-Plano([bool]$Retomar=$false,[string]$Binario=(Join-Path $sdk 'emulator\emulator.exe')) {
        $plano = Testar-Preparacao $tmp $dados $sdk $Binario $porta $Retomar $false
        return ($plano | ConvertTo-Json -Depth 5 -Compress | ConvertFrom-Json)
    }
    $servidor = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    $servidor.Start()
    $porta = $servidor.LocalEndpoint.Port
    try {
        if ((Consultar-Plano).estado -ne 'bloqueado') { throw 'Ignorou porta de outro aplicativo.' }
        $servidor.Stop()
        $r = Consultar-Plano
        if ($r.estado -ne 'pode_instalar' -or $r.pacotesAusentes.Count -ne 3 -or (Test-Path -LiteralPath $tmp)) { throw "Verificação inicial alterou disco ou falhou. $($r.bloqueios)" }
        $pc.processosAndroid = 1
        if ((Consultar-Plano).estado -ne 'bloqueado') { throw 'Ignorou emulador ativo.' }
        $pc.processosAndroid = 0
        $pc.hipervisor = $false
        if ((Consultar-Plano).estado -ne 'bloqueado') { throw 'Não avisou sobre hipervisor.' }
        $pc.aehd = $true
        $disco.tipo = 'HDD'
        $r = Consultar-Plano
        if ($r.estado -ne 'pode_instalar' -or $r.avisos.Count -ne 2) { throw 'Faltou aviso de disco ou driver.' }
        $disco.livreGb = 5
        if ((Consultar-Plano).estado -ne 'bloqueado') { throw 'Ignorou falta de espaço.' }
        $disco.livreGb = 80
        if ((Consultar-Plano $true).estado -ne 'bloqueado') { throw 'Aceitou dados ausentes.' }
        if ((Consultar-Plano $false $externo).estado -ne 'bloqueado') { throw 'Aceitou emulador inexistente.' }
        New-Item -ItemType Directory -Path (Split-Path $externo -Parent),$dados -Force | Out-Null
        Set-Content -LiteralPath $externo -Value 'simulado'
        $r = Consultar-Plano $false $externo
        if ($r.estado -ne 'pode_instalar' -or $r.pacotesAusentes.Count -ne 2 -or 'emulator' -in $r.pacotesAusentes) { throw 'Emulador separado ignorado.' }
        Set-Content -LiteralPath "$dados\.garage-phone" -Value 'existente'
        if ((Consultar-Plano).estado -ne 'bloqueado') { throw 'Adotou dados de outra instalação.' }
        if ((Consultar-Plano $true).estado -ne 'pode_instalar') { throw 'Falha ao retomar instalação.' }
        Write-Host 'OK | pré-instalação sem escrita, conflitos, disco, aceleração, SDK separado e retomada'
    } finally {
        $servidor.Stop()
        if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
    }
}
Testar-Preparo
