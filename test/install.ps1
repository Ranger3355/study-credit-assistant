param([Parameter(Mandatory=$true)][string] $Installer,[string] $Previous)
$ErrorActionPreference = 'Stop'
$installerPath=(Resolve-Path -LiteralPath $Installer).Path
$desk=Join-Path ([Environment]::GetFolderPath('Desktop')) '学分助手.lnk'
$menu=Join-Path ([Environment]::GetFolderPath('Programs')) '学分助手.lnk'
$key='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\StudyCreditAssistant'
$runKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$approved='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run'
$testHome=Join-Path $PWD ('runs\安装 测试-'+[guid]::NewGuid().ToString('N'))
$folder=Join-Path $env:LOCALAPPDATA 'Programs\StudyCreditAssistant'
$exe=Join-Path $folder '学分助手.exe'
$uninstaller=Join-Path $folder '卸载学分助手.exe'
function Test-CleanState {
 foreach($target in @($desk,$menu,$folder,$key)){
 if(Test-Path -LiteralPath $target){throw '安装入口已存在，中止测试'}
 }
 if((Get-ItemProperty $runKey).'学分助手' -or (Get-ItemProperty $approved -ErrorAction SilentlyContinue).'学分助手'){throw '启动入口已存在'}
}
function Install-TestBuild {
 $p=Start-Process -FilePath $installerPath -ArgumentList '/S' -PassThru -Wait -WindowStyle Hidden
 if($p.ExitCode -ne 0){throw "安装失败 $($p.ExitCode)"}
 if((Get-ItemProperty $key).DisplayName -ne '学分助手'){throw '卸载名称不符'}
 foreach($target in @($exe,$uninstaller,$desk,$menu)){if(!(Test-Path -LiteralPath $target)){throw '缺少入口'}}
 Write-Output 'PASS install, shortcuts, uninstall entry'
}
function Uninstall-TestBuild {
 if((Test-Path -LiteralPath $uninstaller) -and ((Get-ItemProperty $key).InstallLocation -eq $folder)){
 $proc=Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
 Start-Sleep -Seconds 2
 if ($proc.ExitCode -ne 0){throw "卸载失败 $($proc.ExitCode)"}
 Test-CleanState
 Write-Output 'PASS uninstall and cleanup'
 }}
function Test-InstalledApp([string] $Mode){
 node test/installed.mjs $exe $testHome $Mode
 if ($LASTEXITCODE -ne 0){throw "应用测试失败 $Mode"}
}
Test-CleanState
if(Test-Path -LiteralPath (Join-Path $env:APPDATA '学分助手')){throw '已有用户档案，跳过实机安装'}
New-Item -ItemType Directory -Path $testHome | Out-Null
try{
 $candidate=$installerPath
 if($Previous){$installerPath=(Resolve-Path -LiteralPath $Previous).Path}
 Install-TestBuild
 Test-InstalledApp 'install'
 if ((Get-ItemProperty $runKey).'学分助手' -notlike '*学分助手.exe*--background*'){throw '启动项路径或参数不符'}
 Write-Output 'PASS current user login command contains --background'
 $installerPath=$candidate
 Install-TestBuild
 if($Previous){ Write-Output 'PASS upgrade from previous candidate'; Test-InstalledApp 'upgrade'; Install-TestBuild }
 Test-InstalledApp 'upgrade'
 Uninstall-TestBuild
 Install-TestBuild
 Test-InstalledApp 'reinstall'
}finally{Uninstall-TestBuild}
