param([string]$OutputDir="downloads")
# Offline checks. This script does not connect to or modify an Android device.
$ErrorActionPreference = 'Stop'
$previousPath = $env:PATH
$previousHome = $env:JAVA_HOME
Push-Location (Join-Path $PSScriptRoot '../..')
try {
    if (-not $env:JAVA_HOME) { $env:JAVA_HOME='C:\Program Files\Java\jdk-25' }
    $env:PATH="$env:JAVA_HOME\bin;$previousPath"
    $out=New-Item -ItemType Directory -Force .sdk\android-build\tests
    & javac --release 8 -Xlint:-options -encoding UTF-8 -d $out.FullName apps\android-client\Site.java apps\android-client\SiteTest.java apps\android-client\LanDiscovery.java apps\android-client\RoomLan.java tests\RoomLanCheck.java tests\DiscoveryCheck.java tests\PeerDiscoveryCheck.java tests\RelayCheck.java
    if ($LASTEXITCODE) { throw 'Could not compile site tests' }
    & java -ea -cp $out.FullName app.alexb.lobby.SiteTest
    if ($LASTEXITCODE) { throw 'Site tests failed' }

    & java -ea -cp $out.FullName app.alexb.lobby.DiscoveryCheck
    if ($LASTEXITCODE) {throw "Port mapping failed"}
    & java -ea -cp $out.FullName app.alexb.lobby.PeerDiscoveryCheck
    if ($LASTEXITCODE) {throw "Peer discovery failed"}
    & java -ea -cp $out.FullName app.alexb.lobby.RelayCheck
    if ($LASTEXITCODE) {throw "Relay tests failed"}
    & java -ea -cp $out.FullName app.alexb.lobby.RoomLanCheck
    if ($LASTEXITCODE) {throw "LAN channel tests failed"}
    $tools = (Resolve-Path '.sdk\android-15').Path
    $apk = (Resolve-Path (Join-Path $OutputDir AlexB.apk)).Path
    & "$tools\zipalign.exe" -c 4 $apk
    if ($LASTEXITCODE) { throw 'APK alignment check failed' }
    & "$tools\apksigner.bat" verify --verbose $apk
    if ($LASTEXITCODE) { throw 'APK signature verification failed' }

    $metadata = & "$tools\aapt.exe" dump badging $apk
    if ($LASTEXITCODE) { throw 'Cannot read the APK metadata' }
    if (-not ($metadata -match "^package: name='app.alexb.lobby' versionCode='23' versionName='1.2'") -or
        -not ($metadata -match "^launchable-activity: name='app.alexb.lobby.Main'") -or
        -not ($metadata -match "^sdkVersion:'26'") -or
        -not ($metadata -match "^targetSdkVersion:'35'")) { throw 'Unexpected APK metadata' }
    $permissions = @($metadata | Where-Object { $_ -match '^uses-permission:' })
    if ($permissions.Count -ne 5 -or ($permissions |Where-Object {$_ -notmatch "^uses-permission: name='android.permission.(INTERNET|ACCESS_NETWORK_STATE|CHANGE_WIFI_MULTICAST_STATE|FOREGROUND_SERVICE|FOREGROUND_SERVICE_SPECIAL_USE)'$"})) {
        throw 'Unexpected permissions'
    }
    $zip = [IO.Compression.ZipFile]::OpenRead($apk)
    try {
        foreach($abi in 'arm64-v8a','armeabi-v7a','x86','x86_64'){
            if(!$zip.GetEntry("lib/$abi/libwg-go.so")){throw "Missing WireGuard library for $abi"}
        }
        if ($zip.GetEntry("res/raw/alexb.crt")) { throw "Unexpected bundled site certificate" }
    } finally { $zip.Dispose() }
    Write-Output 'Android package checks passed'
    Get-FileHash $apk
} finally {
    $env:JAVA_HOME = $previousHome
    $env:PATH = $previousPath
    Pop-Location
}

