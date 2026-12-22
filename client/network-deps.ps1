# Native WireGuard and WebSocket transport, verified byte-for-byte against pinned dependencies.
function Get-AndroidDependency([string]$Url,[string]$File,[string]$Digest) {
    if(!(Test-Path $File)){
        curl.exe -fLsS --retry 2 $Url -o $File
        if($LASTEXITCODE){ throw "Cannot fetch $Url" }
    }
    if((Get-FileHash $File).Hash -ne $Digest){ throw "Unexpected dependency hash: $File" }
}
$central='https://repo.maven.apache.org/maven2'
Get-AndroidDependency "$central/com/wireguard/android/tunnel/1.0.20260102/tunnel-1.0.20260102.aar" .sdk/tunnel.aar 2B9C16DB026496123E4DB695D26D03D1958A201096C7C4C89B21077DC70F3119
Get-AndroidDependency "$central/com/squareup/okhttp3/okhttp/3.14.9/okhttp-3.14.9.jar" .sdk/okhttp.jar 2570FAB55515CBF881D7A4CEEF49FC515490BC027057E666776A2832465AECA0
Get-AndroidDependency "$central/com/squareup/okio/1.17.5/okio-1.17.5.jar" .sdk/okio.jar 19A7FF48D86D3CF4497F7F250FBF295F430C13A528DD5B7B203F821802B886AD
Get-AndroidDependency 'https://dl.google.com/dl/android/maven2/androidx/collection/collection/1.1.0/collection-1.1.0.jar' .sdk/collection.jar 632A0E5407461DE774409352940E292A291037724207A787820C77DAF7D33B72
New-Item -ItemType Directory -Force .sdk/tunnel | Out-Null
tar.exe -xf .sdk/tunnel.aar -C .sdk/tunnel
Assert-Build
$libs=@('.sdk/tunnel/classes.jar','.sdk/collection.jar','.sdk/okhttp.jar','.sdk/okio.jar')
$nativeLibs=foreach($abi in 'arm64-v8a','armeabi-v7a','x86','x86_64'){
    New-Item -ItemType Directory -Force "$build/lib/$abi"|Out-Null
    Copy-Item ".sdk/tunnel/jni/$abi/libwg-go.so" "$build/lib/$abi/libwg-go.so"
    "lib/$abi/libwg-go.so"
}
