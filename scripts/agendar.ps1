# Agenda a produção automática diária no Agendador de Tarefas do Windows.
#   powershell -ExecutionPolicy Bypass -File scripts\agendar.ps1 -Hora 03:00
#   (opcional) -Noite     → modo noite: tudo no seu PC (ComfyUI); hiberna/desliga ao terminar se configurado
#   (opcional) -Teste     → agenda no Modo teste (produtos de exemplo, sem GPU), para conferir o agendamento
#
# A tarefa roda "node src/produzir.js --auto" na pasta do projeto, com o SEU usuário
# (é onde o Claude Code está logado). O PC precisa estar ligado ou em suspensão
# (a tarefa acorda o PC) e com você logado — a tela pode estar bloqueada.
param(
  [string]$Hora = "03:00",
  [switch]$Teste,
  [switch]$Noite,
  [string]$Nome = "FindFlow - Produzir o dia"
)
$ErrorActionPreference = "Stop"

if ($Hora -notmatch '^\d{1,2}:\d{2}$') { throw "Hora inválida: '$Hora'. Use HH:MM, ex.: 03:00" }

$raiz = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw "Node.js não encontrado no PATH. Instale o Node e abra um novo PowerShell." }

$argumentos = if ($Noite) { "src/produzir.js --noite" } else { "src/produzir.js --auto" }
if ($Teste) { $argumentos += " --teste" }

$acao = New-ScheduledTaskAction -Execute $node -Argument $argumentos -WorkingDirectory $raiz
$gatilho = New-ScheduledTaskTrigger -Daily -At $Hora
$config = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 6) -MultipleInstances IgnoreNew
$usuario = New-ScheduledTaskPrincipal -UserId ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name) `
  -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $Nome -Action $acao -Trigger $gatilho -Settings $config -Principal $usuario `
  -Description "FindFlow: minera, gera roteiros, imagens, clipes e monta os vídeos do dia (node src/produzir.js --auto)." `
  -Force | Out-Null

Write-Host ""
Write-Host "Agendado: '$Nome' todo dia às $Hora$(if ($Noite) { ' (modo noite)' })$(if ($Teste) { ' (MODO TESTE)' })." -ForegroundColor Green
Write-Host "  Pasta:   $raiz"
Write-Host "  Comando: $node $argumentos"
Write-Host ""
Write-Host "Para testar agora:  Start-ScheduledTask -TaskName '$Nome'"
Write-Host "Resultado:          saida\<dia>\relatorio.txt  e  logs\<dia>.log"
Write-Host "Para remover:       powershell -ExecutionPolicy Bypass -File scripts\desagendar.ps1"
