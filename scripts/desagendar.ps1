# Remove a produção automática do Agendador de Tarefas do Windows.
#   powershell -ExecutionPolicy Bypass -File scripts\desagendar.ps1
param([string]$Nome = "FindFlow - Produzir o dia")
$ErrorActionPreference = "Stop"

$tarefa = Get-ScheduledTask -TaskName $Nome -ErrorAction SilentlyContinue
if (-not $tarefa) {
  Write-Host "Não há tarefa '$Nome' agendada." -ForegroundColor Yellow
  exit 0
}
Unregister-ScheduledTask -TaskName $Nome -Confirm:$false
Write-Host "Tarefa '$Nome' removida." -ForegroundColor Green
