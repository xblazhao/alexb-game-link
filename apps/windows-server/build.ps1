param([string]$Version="1.3",[string]$ClientVersion="1.3")
$ErrorActionPreference='Stop'
Push-Location "$PSScriptRoot/../.."
$prev=$env:GOPATH
try {
  if($Version -notmatch '^\d+\.\d+$'){throw 'Invalid version'}
  $node=(Get-Command node.exe).Source
  if((& $node -p "process.version+' '+process.arch") -ne 'v26.15.1 x64' -or (Get-AuthenticodeSignature $node).Status -ne 'Valid'){throw 'Expected signed Node.js 26.15.1 Windows x64'}
  $tmp=New-Item -ItemType Directory -Force ".sdk/winserver/build-$([guid]::NewGuid().ToString('N').Substring(0,8))"
  $out=New-Item -ItemType Directory "$tmp/AlexB-Server"
  $runtime=New-Item -ItemType Directory "$out/runtime"
  $mods=New-Item -ItemType Directory "$out/node_modules"
  Copy-Item -LiteralPath $node -Destination "$runtime/node.exe"
  Copy-Item -LiteralPath 'dist','licenses' -Destination $out -Recurse
  Copy-Item -LiteralPath 'node_modules/ws' -Destination $mods -Recurse
  Copy-Item -LiteralPath 'server.mjs','relay.mjs','chat.mjs','social.mjs','schema.sql',"$PSScriptRoot/launcher.mjs" -Destination $out
  Copy-Item -LiteralPath "$PSScriptRoot/README.md" -Destination "$out/README.md"
  $docs=New-Item -ItemType Directory "$out/docs"
  Copy-Item 'docs/AlexB-Link.txt' "$docs/使用手册.txt"
  Copy-Item release.md "$docs/更新说明.md"
  Copy-Item "$PSScriptRoot/README.md" "$out/部署说明.txt"
  Copy-Item "$PSScriptRoot/node-LICENSE.txt" "$out/licenses/Node.js.txt"
  $downloads=New-Item -ItemType Directory "$out/downloads"
  Copy-Item "release/windows-client/AlexB-Windows-V$ClientVersion.exe" "$downloads/AlexB.exe"
  Copy-Item "release/android-client/AlexB-Android-V$ClientVersion.apk" "$downloads/AlexB.apk"
  if(!(Select-String -LiteralPath "$out/server.mjs" -SimpleMatch ('version = "'+$Version+'"'))){throw 'Version mismatch'}
  $env:GOPATH=(Resolve-Path .sdk/gopath).Path
  $go=(Resolve-Path .sdk/go/bin/go.exe).Path
  Push-Location network
  try {
    if((& $go env GOOS) -ne 'windows' -or (& $go env GOARCH) -ne 'amd64'){throw 'Run on Windows x64'}
    & $go build -trimpath -ldflags="-s -w" -o "$out/alexb-hub.exe" ./hub
    if($LASTEXITCODE){throw 'Build failed'}
  }finally{Pop-Location}
  $actions=@{'01-配置站点'='setup';'02-启动服务'='start';'03-检查状态'='status';'04-备份数据库'='backup'}
  foreach($name in $actions.Keys){
    $lines=@('@echo off','setlocal','chcp 65001 >nul','pushd "%~dp0" || exit /b 1','set "NODE_OPTIONS="',('".\runtime\node.exe" ".\launcher.mjs" '+$actions[$name]),'set "result=%errorlevel%"','popd','if not defined ALEXB_NO_PAUSE pause','exit /b %result%')
    [IO.File]::WriteAllLines("$out/$name.cmd",$lines,[Text.Encoding]::ASCII)
  }
  $zip="$PWD/release/windows-server/AlexB-Server-V$Version-Windows-x64.zip"
  New-Item -ItemType Directory -Force (Split-Path $zip) | Out-Null
  [IO.Compression.ZipFile]::CreateFromDirectory($out.FullName,"$tmp/server.zip",[IO.Compression.CompressionLevel]::Optimal,$true)
  Copy-Item "$tmp/server.zip" $zip -Force
  Get-FileHash $zip | Format-List
}finally{$env:GOPATH=$prev;Pop-Location}
