param([string]$Version="1.3",[string]$ClientVersion="1.3")
$ErrorActionPreference='Stop'
Push-Location "$PSScriptRoot/../.."
$previousGoPath=$env:GOPATH
$previousGoOS=$env:GOOS
$previousGoArch=$env:GOARCH
$previousCGO=$env:CGO_ENABLED
try {
    if($Version -notmatch '^\d+\.\d+$'){throw 'Invalid version'}
    $stage=New-Item -ItemType Directory -Force ".sdk/linuxserver/build-$([guid]::NewGuid().ToString('N').Substring(0,8))"
    $out=New-Item -ItemType Directory "$stage/AlexB-Server"
    Copy-Item -LiteralPath 'dist','licenses' -Destination $out -Recurse
    Copy-Item -LiteralPath 'server.mjs','relay.mjs','chat.mjs','social.mjs','schema.sql' -Destination $out
    Copy-Item -LiteralPath "$PSScriptRoot/start.sh","$PSScriptRoot/README.md" -Destination $out
    Copy-Item -LiteralPath "$PSScriptRoot/alexb.service" -Destination "$out/alexb.service.example"
    Copy-Item -LiteralPath "$PSScriptRoot/Caddyfile" -Destination "$out/Caddyfile.example"
    $mods=New-Item -ItemType Directory "$out/node_modules"
    Copy-Item -LiteralPath 'node_modules/ws' -Destination $mods -Recurse
    $docs=New-Item -ItemType Directory "$out/docs"
    Copy-Item 'docs/AlexB-Link.txt' "$docs/使用手册.txt"
    Copy-Item release.md "$docs/更新说明.md"
    $downloads=New-Item -ItemType Directory "$out/downloads"
    Copy-Item "release/windows-client/AlexB-Windows-V$ClientVersion.exe" "$downloads/AlexB.exe"
    Copy-Item "release/android-client/AlexB-Android-V$ClientVersion.apk" "$downloads/AlexB.apk"
    if(!(Select-String -LiteralPath "$out/server.mjs" -SimpleMatch ('version = "'+$Version+'"'))){throw 'Version mismatch'}
    if(Test-Path .sdk/gopath){$env:GOPATH=(Resolve-Path .sdk/gopath).Path}
    $go=if(Test-Path .sdk/go/bin/go.exe){(Resolve-Path .sdk/go/bin/go.exe).Path}else{'go'}
    $env:GOOS='linux'
    $env:GOARCH='amd64'
    $env:CGO_ENABLED='0'
    Push-Location network
    try {
        & $go build -trimpath -ldflags="-s -w" -o "$out/alexb-hub" ./hub
        if($LASTEXITCODE){throw 'Linux relay build failed'}
    } finally { Pop-Location }
    $destination=New-Item -ItemType Directory -Force release/linux-server
    [IO.Compression.ZipFile]::CreateFromDirectory($out.FullName,"$stage/server.zip",[IO.Compression.CompressionLevel]::Optimal,$true)
    $zip=Join-Path $destination "AlexB-Server-V$Version-Linux-x64.zip"
    Copy-Item "$stage/server.zip" $zip -Force
    Get-FileHash $zip | Format-List
} finally {
    $env:GOPATH=$previousGoPath
    $env:GOOS=$previousGoOS
    $env:GOARCH=$previousGoArch
    $env:CGO_ENABLED=$previousCGO
    Pop-Location
}
