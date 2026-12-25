param([string]$Version="1.2",[string]$ClientVersion="1.2")
$ErrorActionPreference='Stop'
Push-Location "$PSScriptRoot/.."
try {
    $expectedVersion=(Get-Content package.json -Raw | ConvertFrom-Json).version
    if($Version -notmatch '^\d+\.\d+$' -or "$Version.0" -ne $expectedVersion){throw 'Version must match package.json'}
    & npm run build
    if($LASTEXITCODE){throw 'Web build failed'}
    foreach($platform in 'windows-client','android-client','windows-server','linux-server','docs'){
        New-Item -ItemType Directory -Force "release/$platform" | Out-Null
    }
    Copy-Item downloads/AlexB.exe "release/windows-client/AlexB-Windows-V$ClientVersion.exe" -Force
    Copy-Item downloads/AlexB.apk "release/android-client/AlexB-Android-V$ClientVersion.apk" -Force
    & "$PWD/apps/windows-server/build.ps1" -Version $Version -ClientVersion $ClientVersion
    & "$PWD/apps/linux-server/build.ps1" -Version $Version -ClientVersion $ClientVersion

    $stage=New-Item -ItemType Directory -Force ".sdk/docs/build-$([guid]::NewGuid().ToString('N').Substring(0,8))"
    Copy-Item README.md,release.md "$stage/"
    Copy-Item docs "$stage/docs" -Recurse
    New-Item -ItemType Directory "$stage/network","$stage/apps/windows-server","$stage/apps/linux-server" -Force | Out-Null
    Copy-Item network/README.md "$stage/network/README.md"
    Copy-Item apps/windows-server/README.md "$stage/apps/windows-server/README.md"
    Copy-Item apps/linux-server/README.md "$stage/apps/linux-server/README.md"
    Compress-Archive -Path "$stage/*" -DestinationPath "release/docs/AlexB-Link-docs-V$Version.zip" -Force
    $files=@(
        "windows-client/AlexB-Windows-V$ClientVersion.exe",
        "android-client/AlexB-Android-V$ClientVersion.apk",
        "windows-server/AlexB-Server-V$Version-Windows-x64.zip",
        "linux-server/AlexB-Server-V$Version-Linux-x64.zip",
        "docs/AlexB-Link-docs-V$Version.zip"
    )
    $lines=foreach($file in $files){
        $hash=(Get-FileHash -LiteralPath "release/$file" -Algorithm SHA256).Hash.ToLowerInvariant()
        # GitHub flattens asset names, so checksums use the release filenames.
        "$hash  $(Split-Path $file -Leaf)"
    }
    [IO.File]::WriteAllLines("$PWD/release/SHA256SUMS.txt",[string[]]$lines,[Text.UTF8Encoding]::new($false))
    Write-Output "V$Version 四端发行文件已生成于 release/"
} finally { Pop-Location }
