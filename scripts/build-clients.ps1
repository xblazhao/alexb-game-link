param([string]$OutputDir="downloads")
$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot
& "$root/apps/windows-client/build.ps1" -OutputDir $OutputDir
& "$root/apps/android-client/build.ps1" -OutputDir $OutputDir
