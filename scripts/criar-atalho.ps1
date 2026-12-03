# Cria o atalho "FindFlow" na Área de Trabalho (abre o app de desktop: Electron + painel).
#   powershell -ExecutionPolicy Bypass -File scripts\criar-atalho.ps1
$raiz = Split-Path -Parent $PSScriptRoot
$electron = Join-Path $raiz 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $electron)) { Write-Error 'Electron não encontrado. Rode "npm install" (ou node node_modules/electron/install.js) antes.'; exit 1 }
$destino = Join-Path ([Environment]::GetFolderPath('Desktop')) 'FindFlow.lnk'
$atalho = (New-Object -ComObject WScript.Shell).CreateShortcut($destino)
$atalho.TargetPath = $electron
$atalho.Arguments = "`"$raiz`""
$atalho.WorkingDirectory = $raiz
$atalho.IconLocation = (Join-Path $raiz 'electron\icone.ico')
$atalho.Description = 'FindFlow — vídeos de afiliado'
$atalho.Save()
Write-Output "Atalho criado: $destino"
