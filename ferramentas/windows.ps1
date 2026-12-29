# Funções compartilhadas pelo instalador e pela atualização local.
function Confirmar-GaragePhone([string]$Pergunta) {
    return ((Read-Host "$Pergunta [s/N]") -match '^(s|sim)$')
}

function Pedir-Pasta([string]$Pergunta, [string]$Padrao) {
    $texto = (Read-Host "$Pergunta [$Padrao]").Trim().Trim('"')
    if (-not $texto) { $texto = $Padrao }
    if ($texto -notmatch '^[A-Za-z]:[\\/].+' -or $texto -match '[&|<>^%!"\r\n]') {
        throw 'Use uma pasta em disco local, sem caracteres especiais de shell.'
    }
    return [IO.Path]::GetFullPath($texto)
}

function Obter-Node {
    $bin = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $bin -or [version](& $bin.Source -p 'process.versions.node') -lt [version]'22.15.0') {
        if ((Get-Command winget.exe -ErrorAction SilentlyContinue) -and (Confirmar-GaragePhone 'Instalar Node.js LTS pelo WinGet?')) {
            & winget.exe install --id OpenJS.NodeJS.LTS --exact --source winget | Out-Host
            if ($LASTEXITCODE -ne 0) { throw 'Não foi possível instalar o Node.js pelo WinGet.' }
            $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
            $bin = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        }
        if (-not $bin -or [version](& $bin.Source -p 'process.versions.node') -lt [version]'22.15.0') {
            throw 'Instale Node.js x64 22.15 ou superior em https://nodejs.org/ e reabra o terminal.'
        }
    }
    if ((& $bin.Source -p 'process.arch') -ne 'x64') { throw 'Instale o Node.js x64.' }
    return $bin.Source
}

function Preparar-Java {
    foreach ($candidato in @($env:JAVA_HOME, (Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'))) {
        if ($candidato -and (Test-Path -LiteralPath "$candidato\bin\java.exe")) {
            $env:JAVA_HOME = $candidato
            return
        }
    }
    if (Get-Command java.exe -CommandType Application -ErrorAction SilentlyContinue) {
        # O sdkmanager prefere JAVA_HOME mesmo se o caminho estiver quebrado.
        $env:JAVA_HOME = $null
        return
    }
    if ((Get-Command winget.exe -ErrorAction SilentlyContinue) -and (Confirmar-GaragePhone 'Instalar o Microsoft OpenJDK 21 pelo WinGet?')) {
        & winget.exe install --id Microsoft.OpenJDK.21 --exact --source winget
        if ($LASTEXITCODE -ne 0) { throw 'Não foi possível instalar o JDK.' }
        $jdk = Get-ChildItem -Path (Join-Path $env:ProgramFiles 'Microsoft\jdk-21*') -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($jdk) { $env:JAVA_HOME = $jdk.FullName; return }
    }
    throw 'Instale o JDK 21 ou indique a pasta do Java em JAVA_HOME e rode o instalador novamente.'
}

function Obter-SdkManager([string]$Sdk, [string]$ArquivoZip) {
    $destino = Join-Path $Sdk 'cmdline-tools\latest'
    $bin = Join-Path $destino 'bin\sdkmanager.bat'
    if (Test-Path -LiteralPath $bin) { return $bin }
    if (Test-Path -LiteralPath $destino) {
        throw 'A pasta cmdline-tools\latest existe, mas não contém bin\sdkmanager.bat. Revise-a sem apagar seus dados.'
    }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('gp-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
        if (-not $ArquivoZip) {
            Write-Host 'Leia os termos do Android SDK em https://developer.android.com/studio#command-line-tools-only'
            if (-not (Confirmar-GaragePhone 'Você leu e aceita os termos e quer baixar as ferramentas oficiais do Google?')) {
                throw 'Download cancelado. Também é possível fornecer um ZIP oficial com -ArquivoZip.'
            }
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            $ArquivoZip = Join-Path $tmp 'tools.zip'
            # Versão e checksum de cmdline-tools;latest publicados em repository2-3.xml.
            $repo = 'https://dl.google.com/android/repository/'
            $anterior = $ProgressPreference
            try {
                $ProgressPreference = 'SilentlyContinue'
                Write-Host 'Baixando Android Command-line Tools para Windows...'
                Invoke-WebRequest -UseBasicParsing -Uri ($repo+'commandlinetools-win-17093898_latest.zip') -OutFile $ArquivoZip
            } finally { $ProgressPreference = $anterior }
            if ((Get-Item -LiteralPath $ArquivoZip).Length -ne 148405829 -or (Get-FileHash -Algorithm SHA1 -LiteralPath $ArquivoZip).Hash -ne '967ec3b35648fec8bb5720e2745b04073767a1ce') {
                throw 'Arquivo diferente da distribuição esperada. Confira o ZIP oficial e use -ArquivoZip.'
            }
        }
        if (-not (Test-Path -LiteralPath $ArquivoZip -PathType Leaf)) { throw 'ZIP não encontrado.' }
        Expand-Archive -LiteralPath $ArquivoZip -DestinationPath "$tmp\extraido"
        if (-not (Test-Path -LiteralPath "$tmp\extraido\cmdline-tools\bin\sdkmanager.bat")) { throw 'Use o ZIP Windows de Command-line Tools do Google.' }
        New-Item -ItemType Directory -Path (Split-Path $destino) -Force | Out-Null
        Move-Item -LiteralPath "$tmp\extraido\cmdline-tools" -Destination $destino
        return $bin
    } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}

function Listar-PacotesAusentes([string]$Sdk, [string]$Emulador) {
    if (-not (Test-Path -LiteralPath "$Sdk\platform-tools\adb.exe" -PathType Leaf)) { 'platform-tools' }
    if (-not (Test-Path -LiteralPath $Emulador -PathType Leaf)) { 'emulator' }
    if (-not (Test-Path -LiteralPath "$Sdk\system-images\android-35\google_apis_playstore\x86_64\system.img" -PathType Leaf)) {
        'system-images;android-35;google_apis_playstore;x86_64'
    }
}

function Preparar-Android([string]$Sdk, [string]$ArquivoZip, [string]$Emulador) {
    $pacotes = @(Listar-PacotesAusentes $Sdk $Emulador)
    if (-not $pacotes.Count) { return }
    Write-Host ('Pacotes necessários para o Android 15: ' + ($pacotes -join ', '))
    if (-not (Confirmar-GaragePhone 'Faltam componentes do Android. Prepará-los agora?')) { throw 'Instalação interrompida antes de configurar os aparelhos.' }
    Preparar-Java
    $manager = Obter-SdkManager $Sdk $ArquivoZip
    $env:ANDROID_HOME = $Sdk
    $env:ANDROID_SDK_ROOT = $Sdk
    Write-Host 'Confira as licenças que o sdkmanager apresentar. Você escolhe quais aceitar.'
    & $manager "--sdk_root=$Sdk" --install @pacotes
    if ($LASTEXITCODE -ne 0 -or @(Listar-PacotesAusentes $Sdk $Emulador).Count) { throw 'Falha do sdkmanager. Confira o Java, o espaço e as licenças.' }
}

function Confirmar-Tarefas([string]$Raiz) {
    foreach ($nome in @('GaragePhone','GaragePhone - Partida')) {
        $existente = Get-ScheduledTask -TaskName $nome -TaskPath '\' -ErrorAction SilentlyContinue
        if ($existente -and ($existente.Actions.Count -ne 1 -or $existente.Actions[0].WorkingDirectory -ne $Raiz -or $existente.Actions[0].Arguments -notlike '*\ferramentas\tarefa.ps1*')) {
            throw "A tarefa $nome pertence a outra instalação. Nada foi substituído."
        }
    }
}

function Obter-UsuarioLocal {
    return [Security.Principal.WindowsIdentity]::GetCurrent().Name
}

function Registrar-Tarefas([string]$Raiz, [string]$NodeExe) {
    Confirmar-Tarefas $Raiz
    $usuario = Obter-UsuarioLocal
    $principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited
    $exe = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
    foreach ($tipo in @('painel','partida')) {
        $nome = 'GaragePhone'
        $entrada = New-ScheduledTaskTrigger -AtLogOn -User $usuario
        if ($tipo -eq 'partida') { $nome = 'GaragePhone - Partida'; $entrada.Delay = 'PT3M' }
        $argsTarefa = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}\ferramentas\tarefa.ps1" -NodeExe "{1}" -Tipo {2}' -f $Raiz,$NodeExe,$tipo
        $acao = New-ScheduledTaskAction -Execute $exe -Argument $argsTarefa -WorkingDirectory $Raiz
        $opcoes = @{
            AllowStartIfOnBatteries = $true
            DontStopIfGoingOnBatteries = $true
            ExecutionTimeLimit = [TimeSpan]::Zero
            MultipleInstances = 'IgnoreNew'
        }
        if ($tipo -eq 'painel') {
            $opcoes.RestartCount = 3
            $opcoes.RestartInterval = New-TimeSpan -Minutes 1
        }
        $regra = New-ScheduledTaskSettingsSet @opcoes
        Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $entrada -Settings $regra -Principal $principal -Force | Out-Null
    }
}

function Esperar-GaragePhone([int]$Porta, [string]$Versao) {
    $url = "http://127.0.0.1:$Porta"
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 750
        try {
            $estado = Invoke-RestMethod -Uri "$url/api/saude" -Headers @{'x-garage-phone'='1'} -TimeoutSec 3 -MaximumRedirection 0
            if ($estado.aplicacao -eq 'GaragePhone' -and $estado.versao -eq $Versao -and $estado.demonstracao -eq $false) {
                Write-Host "GaragePhone pronto em $url"
                return
            }
        } catch { continue }
    }
    throw 'O painel não respondeu. Consulte os logs em dados e a política de execução das tarefas.'
}

function Aguardar-Parada([string]$Dados) {
    $arquivo = Join-Path $Dados 'painel.pid'
    if (Test-Path -LiteralPath $arquivo) {
        $pedido = @{pid=[int](Get-Content -LiteralPath $arquivo -Raw);em=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}
        $sinal = Join-Path $Dados 'parar.json'
        $novo = $sinal + '.' + [guid]::NewGuid().ToString('N') + '.novo'
        [IO.File]::WriteAllText($novo,($pedido | ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
        Move-Item -LiteralPath $novo -Destination $sinal -Force
    }
    for ($i=0; $i -lt 30; $i++) {
        if (-not (Test-Path -LiteralPath $arquivo) -and (Get-ScheduledTask -TaskName 'GaragePhone' -TaskPath '\').State -notin @('Running','Queued')) {return}
        Start-Sleep -Milliseconds 500
    }
    throw 'Painel em uso. Aguarde as operações atuais e revise os logs.'
}
