# Pré-instalação sem Node, rede, elevação ou execução de ferramentas do Android.
function Ler-Computador {
    $maquina = Get-CimInstance -ClassName Win32_ComputerSystem -Property HypervisorPresent,TotalPhysicalMemory -ErrorAction SilentlyContinue
    $cpu = Get-CimInstance -ClassName Win32_Processor -Property VirtualizationFirmwareEnabled -ErrorAction SilentlyContinue | Select-Object -First 1
    $sistema = Get-CimInstance -ClassName Win32_OperatingSystem -Property FreePhysicalMemory -ErrorAction SilentlyContinue
    $legado = Get-Service -Name aehd,gvm -ErrorAction SilentlyContinue | Where-Object Status -eq 'Running'
    $ocupados = @(Get-Process -Name 'qemu-system-x86_64*','qemu-system-i386*','emulator' -ErrorAction SilentlyContinue)
    $node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $java = Get-Command java.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    $jdk = Test-Path -LiteralPath "$env:ProgramFiles\Android\Android Studio\jbr\bin\java.exe"
    if ($env:JAVA_HOME -and (Test-Path -LiteralPath "$env:JAVA_HOME\bin\java.exe")) { $jdk = $true }
    $arquitetura = $env:PROCESSOR_ARCHITECTURE
    if ($env:PROCESSOR_ARCHITEW6432) { $arquitetura = $env:PROCESSOR_ARCHITEW6432 }
    return @{
        x64 = $arquitetura -eq 'AMD64'
        hipervisor = $maquina.HypervisorPresent
        virtualizacao = $cpu.VirtualizationFirmwareEnabled
        aehd = [bool]$legado
        ramMb = [math]::Floor($maquina.TotalPhysicalMemory / 1MB)
        livreMb = [math]::Floor($sistema.FreePhysicalMemory / 1024)
        processosAndroid = $ocupados.Count
        node = [string]$node.Version
        java = [bool]($java -or $jdk)
        winget = [bool](Get-Command winget.exe -CommandType Application -ErrorAction SilentlyContinue)
    }
}

function Ler-Volume([string]$Caminho) {
    $letra = $Caminho.Substring(0,1)
    $tipo = 'desconhecido'
    $livre = $null
    try {
        $unidade = [IO.DriveInfo]::new($letra + ':\')
        if ($unidade.IsReady -and $unidade.DriveType -eq 'Fixed') {
            $livre = [math]::Floor($unidade.AvailableFreeSpace / 1GB)
        }
    } catch {}
    try {
        $particao = Get-Partition -DriveLetter $letra -ErrorAction Stop
        $disco = Get-PhysicalDisk -ErrorAction Stop | Where-Object DeviceId -eq $particao.DiskNumber | Select-Object -First 1
        if ($disco.MediaType -in @('HDD','SSD')) { $tipo = [string]$disco.MediaType }
    } catch {}
    return @{ unidade=$letra; tipo=$tipo; livreGb=$livre }
}

function Testar-Preparacao {
    param([string]$Raiz,[string]$Diretorio,[string]$Sdk,[string]$Emulador,[int]$Porta,[bool]$Existente,[bool]$SemTarefas)
    $bloqueios = @()
    $avisos = @()
    $pc = Ler-Computador
    $dados = Ler-Volume $Diretorio
    $volumeSdk = if ($Sdk[0] -eq $Diretorio[0]) { $dados } else { Ler-Volume $Sdk }
    $faltam = @(Listar-PacotesAusentes $Sdk $Emulador)
    $escuta = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    $ocupada = $Porta -in $escuta.Port
    $painel = $false
    if ($ocupada -and $Existente -and (Test-Path -LiteralPath "$Diretorio\dados\painel.pid")) {
        $dono = Get-NetTCPConnection -LocalPort $Porta -LocalAddress '127.0.0.1' -State Listen -ErrorAction SilentlyContinue
        $painel = $null -ne $dono -and $dono.OwningProcess -eq [int](Get-Content -LiteralPath "$Diretorio\dados\painel.pid" -Raw)
    }
    if (-not $pc.x64) { $bloqueios += 'Use Windows x64 em máquina física.' }
    if ($Porta -lt 1024 -or $Porta -gt 65535 -or $Porta -eq 5037 -or ($Porta -ge 5554 -and $Porta -le 5683) -or ($Porta -ge 9554 -and $Porta -le 9618)) {
        $bloqueios += 'Porta inválida ou reservada pelo Android. Escolha outra com -Porta.'
    }
    if ($ocupada -and -not $painel) { $bloqueios += "Porta $Porta ocupada. Escolha outra com -Porta. Não encerre o processo atual." }
    if ($pc.processosAndroid -and -not $painel) { $bloqueios += 'Já existem processos de emulador. Use uma máquina livre. Nenhum processo foi encerrado.' }
    if (-not $pc.hipervisor -and -not $pc.aehd) {
        if ($pc.virtualizacao -eq $false) { $bloqueios += 'Habilite Intel VT-x ou AMD SVM na BIOS/UEFI e depois a Plataforma do Hipervisor do Windows.' }
        elseif ($pc.hipervisor -eq $false -and 'emulator' -in $faltam) { $bloqueios += 'Abra optionalfeatures.exe, marque Plataforma do Hipervisor do Windows e reinicie antes de repetir.' }
        else { $avisos += 'Aceleração desconhecida. O diagnóstico do emulador fará a verificação final.' }
    }
    if ($pc.aehd) { $avisos += 'Driver anterior detectado. O diagnóstico confirma a compatibilidade. Prefira WHPX em máquinas novas.' }
    if ($null -eq $dados.livreGb -or $null -eq $volumeSdk.livreGb) { $bloqueios += 'Escolha discos locais fixos e disponíveis para SDK e dados.' }
    elseif ($dados.livreGb -lt 8) { $bloqueios += 'Libere pelo menos 8 GB para a reserva dos dados ou escolha outro volume.' }
    elseif ($dados.livreGb -lt 40 -or ($faltam.Count -and $volumeSdk.livreGb -lt 15)) { $avisos += 'Confira o espaço. Para o primeiro Android, planeje 40 GB livres incluindo o SDK.' }
    if ($dados.tipo -eq 'HDD') { $avisos += 'O disco de dados parece ser um HD. Prefira -Diretorio em SSD para os Androids e a lixeira.' }
    if ($pc.livreMb -lt 5548) { $avisos += 'Pouca memória livre. Pode faltar RAM para ligar o primeiro Android.' }
    if (-not $pc.winget -and (-not $pc.node -or [version]$pc.node -lt [version]'22.15.0')) { $bloqueios += 'Instale Node.js x64 22.15 ou superior e abra um novo terminal.' }
    if ($faltam.Count -and -not $pc.winget -and -not $pc.java) { $bloqueios += 'Instale JDK 21 e confira JAVA_HOME.' }
    if ($Emulador -ne (Join-Path $Sdk 'emulator\emulator.exe') -and 'emulator' -in $faltam) { $bloqueios += 'Confira o caminho do emulator.exe externo.' }
    if ($Existente -and -not (Test-Path -LiteralPath "$Diretorio\.garage-phone" -PathType Leaf)) {
        $bloqueios += 'O disco de dados original não foi encontrado. Confira a unidade e o backup antes de continuar.'
    } elseif (-not $Existente -and (Test-Path -LiteralPath $Diretorio) -and (Get-ChildItem -LiteralPath $Diretorio -Force | Select-Object -First 1)) {
        $bloqueios += 'Pasta de dados em uso. Retome pela pasta do código original ou escolha outra pasta vazia com -Diretorio.'
    }
    if (-not $SemTarefas) {
        try { Confirmar-Tarefas $Raiz } catch { $bloqueios += $_.Exception.Message }
    }
    $estado = if ($bloqueios.Count) { 'bloqueado' } elseif ($painel) { 'em_execucao' } else { 'pode_instalar' }
    return [ordered]@{
        estado=$estado; existente=$Existente; porta=$Porta; computador=$pc; dados=$dados; sdk=$volumeSdk
        pacotesAusentes=$faltam; bloqueios=$bloqueios; avisos=$avisos
    }
}
