param([switch]$AndroidOnly,[string]$OutputDir="downloads")
$ErrorActionPreference = 'Stop'

function Assert-Build {
    if ($LASTEXITCODE -ne 0) { throw "Build failed ($LASTEXITCODE)" }
}

$originalHome = $env:JAVA_HOME
$originalPath = $env:PATH
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (-not $AndroidOnly) {
        & "$PSScriptRoot\windows-build.ps1" -OutputDir $OutputDir
    }
    if (-not $env:JAVA_HOME) { $env:JAVA_HOME='C:\Program Files\Java\jdk-25' }
    $env:PATH="$env:JAVA_HOME\bin;$originalPath"
    $bt=(Resolve-Path '.sdk\android-15').Path
    $jar=(Resolve-Path '.sdk\android-35\android.jar').Path
    $output=(New-Item -ItemType Directory -Force $OutputDir).FullName
    $build=(New-Item -ItemType Directory -Force '.sdk\android-build').FullName
    . "$PSScriptRoot/network-deps.ps1"
    $source=(New-Item -ItemType Directory -Force "$build\generated").FullName
    $classDir=(New-Item -ItemType Directory -Force "$build\classes").FullName
    Get-ChildItem "$classDir\app\alexb\lobby" -Filter '*.class' -ErrorAction SilentlyContinue |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName }

    & "$bt\aapt.exe" package -f -S client\res -M client\AndroidManifest.xml -I $jar -F "$build\base.apk" -J $source
    Assert-Build
    & javac --release 8 -Xlint:-options -encoding UTF-8 -classpath "$jar;$($libs -join ';')" -d $classDir client\Main.java client\GameNetwork.java client\LanDiscovery.java client\Site.java "$source\R.java"
    Assert-Build
    $classes=(Get-ChildItem "$classDir\app\alexb\lobby\*.class").FullName
    & "$bt\d8.bat" --lib $jar --min-api 26 --output $build $classes $libs
    Assert-Build
    Push-Location $build
    try {
        & "$bt\aapt.exe" add base.apk classes.dex $nativeLibs
        Assert-Build
        & "$bt\zipalign.exe" -f 4 base.apk aligned.apk
        Assert-Build
    } finally { Pop-Location }

    New-Item -ItemType Directory -Force data | Out-Null
    if (!(Test-Path data\android.jks)) {
        if (Test-Path data\android-pass.txt) { throw 'Missing data\android.jks. Restore the signing key before rebuilding.' }
        $env:ALEX_SIGN=[guid]::NewGuid().ToString('N')
        & keytool -genkeypair -keystore data\android.jks -storepass:env ALEX_SIGN -alias alexb -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=AlexB'
        Assert-Build
        Set-Content data\android-pass.txt $env:ALEX_SIGN
    }
    $env:ALEX_SIGN=Get-Content data\android-pass.txt
    & "$bt\apksigner.bat" sign --ks data\android.jks --ks-pass env:ALEX_SIGN --out "$build\AlexB.apk" "$build\aligned.apk"
    Assert-Build
    & "$bt\apksigner.bat" verify --verbose "$build\AlexB.apk"
    Assert-Build
    Copy-Item "$build\AlexB.apk" -Destination $output -Force
    if (Test-Path "$build\AlexB.apk.idsig") { Copy-Item "$build\AlexB.apk.idsig" -Destination $output -Force }
} finally {
    Remove-Item Env:\ALEX_SIGN -ErrorAction SilentlyContinue
    $env:JAVA_HOME = $originalHome
    $env:PATH = $originalPath
    Pop-Location
}

