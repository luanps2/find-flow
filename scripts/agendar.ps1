# Agenda a produção automática diária no Agendador de Tarefas do Windows.
#   powershell -ExecutionPolicy Bypass -File scripts\agendar.ps1 -Noite -Hora 01:00
#   -Noite     → agenda noturna (node src/noite.js): mineração na janela dela e depois a produção,
#                com o PC acordado; os horários ficam em "agenda" no config.json (ou no painel)
#   sem -Noite → só a produção (node src/produzir.js --auto) na hora indicada
#   -Teste     → Modo teste (produtos de exemplo, sem GPU), para conferir o agendamento
#
# A tarefa roda na pasta do projeto, com o SEU usuário (é onde o Claude Code está logado).
# O PC precisa estar ligado ou em suspensão (a tarefa acorda o PC) e com você logado — a tela pode estar bloqueada.
param(
  [string]$Hora = "01:00",
  [switch]$Teste,
  [switch]$Noite,
  [string]$Nome = "FindFlow - Produzir o dia"
)
$ErrorActionPreference = "Stop"

if ($Hora -notmatch '^\d{1,2}:\d{2}$') { throw "Hora inválida: '$Hora'. Use HH:MM, ex.: 01:00" }

$raiz = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js não encontrado no PATH. Instale o Node e abra um novo PowerShell." }

$argumentos = if ($Noite) { "src/noite.js" } else { "src/produzir.js --auto" }
if ($Teste) { $argumentos += " --teste" }

$acao = New-ScheduledTaskAction -Execute $node -Argument $argumentos -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -Daily -At $Hora
$config = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 12) -MultipleInstances IgnoreNew
$usuario = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) `
  -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilho -Settings $config -Principal $usuario `
  -Description "FindFlow: mineração das lojas oficiais e produção dos vídeos ($argumentos)." `
  -Force | Out-Null

Write-Host ""
Write-Host "Agendado: '$Nome' todo dia às $Hora$(if ($Noite) { ' (agenda noturna)' })$(if ($Teste) { ' (MODO TESTE)' })." -ForegroundColor Green
Write-Host "  Pasta:   $raiz"
Write-Host "  Comando: $node $argumentos"
Write-Host ""
Write-Host "Para testar agora:  Start-ScheduledTask -TaskName '$Nome'"
Write-Host "Resultado:          <pasta do dia>\relatorio_noite.txt  e  logs\<dia>.log"
Write-Host "Para remover:       powershell -ExecutionPolicy Bypass -File scripts\desagendar.ps1"
