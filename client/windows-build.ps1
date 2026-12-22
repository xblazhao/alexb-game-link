[CmdletBinding()]
param([switch]$SmokeTest,[switch]$CheckCloud)
$ErrorActionPreference='Stop'

# Bundle the managed SDK and native x64 loader. The Evergreen WebView2 Runtime
# remains on Microsoft Update, independently of the AlexB application.
Push-Location "$PSScriptRoot\.."
$prevGoPath=$env:GOPATH
try {
    if(Test-Path .sdk/gopath){$env:GOPATH=(Resolve-Path .sdk/gopath).Path}
    $go=if(Test-Path .sdk/go/bin/go.exe){(Resolve-Path .sdk/go/bin/go.exe).Path}else{'go'}
    Copy-Item client/res/raw/alexb.crt network/edge/cloud.crt
    Push-Location network
    try{
      & $go build -trimpath -ldflags="-s -w" -o ../.sdk/alexb-edge.exe ./edge
      if($LASTEXITCODE){throw "Network component build failed"}
    }finally{Pop-Location}
    $sdk = New-Item -ItemType Directory -Force .sdk\windows
    $version = '1.0.4402.50'
    $archive = Join-Path $sdk.FullName "webview2-$version.zip"
    $sha256 = 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
    if (!(Test-Path $archive)) {
        $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
        curl.exe --fail --location --retry 2 $url -o $archive
        if ($LASTEXITCODE) { throw 'WebView2 SDK download failed' }
    }
    if ((Get-FileHash $archive -Algorithm SHA256).Hash -ne $sha256) {
        throw "Unexpected hash. Check $archive and download it again."
    }
    tar.exe -xf $archive -C $sdk.FullName lib/net462 runtimes/win-x64/native LICENSE.txt
    if ($LASTEXITCODE) { throw 'WebView2 SDK extraction failed' }
    $certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path client/res/raw/alexb.crt).Path)
    if (!$certificate.Extensions.Where({$_.Oid.Value -eq '2.5.29.17' -and $_.Format($false) -match '\bselfhost\.example\.invalid\b'})) {
        throw 'Wrong example server certificate. Replace it with a certificate for your site.'
    }
    [IO.File]::WriteAllBytes("$sdk\alexb.der", $certificate.RawData)
    $certificate.Dispose()

    Add-Type -AssemblyName System.Drawing
    $icon = [IO.BinaryWriter]::new([IO.File]::Create("$sdk\AlexB.ico"))
    $items = @(16,24,32,48,64,128,256)
    $icon.Write([uint16]0); $icon.Write([uint16]1); $icon.Write([uint16]$items.Count)
    $offset = 6 + 16 * $items.Count
    $images = [Collections.Generic.List[byte[]]]::new()
    foreach ($size in $items) {
        $bitmap = [Drawing.Bitmap]::new($size,$size)
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        $graphics.ScaleTransform($size/76, $size/76)
        $graphics.SmoothingMode = 'AntiAlias'
        $ink = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0a1413'))
        $acid = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#c1fa61'))
        $path = [Drawing.Drawing2D.GraphicsPath]::new()
        $path.AddArc(0,0,32,32,180,90); $path.AddArc(44,0,32,32,270,90)
        $path.AddArc(44,44,32,32,0,90); $path.AddArc(0,44,32,32,90,90)
        $graphics.FillPath($ink,$path)
        $graphics.TranslateTransform(6,6)
        foreach ($polygon in @(@(1,55,38,9,53,9,62,55,47,55,42,26,19,55),@(27,50,35,40,49,40,51,50),@(2,36,11,36,26,16,17,16))) {
            $points = for ($i=0; $i -lt $polygon.Length; $i+=2) { [Drawing.Point]::new($polygon[$i],$polygon[$i+1]) }
            $graphics.FillPolygon($acid, [Drawing.Point[]]$points)
        }
        $stream = [IO.MemoryStream]::new()
        $bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
        $images.Add($stream.ToArray())
        $icon.Write([byte]($size%256)); $icon.Write([byte]($size%256)); $icon.Write([uint16]0)
        $icon.Write([uint16]1); $icon.Write([uint16]32)
        $icon.Write([int]$stream.Length); $icon.Write([int]$offset)
        $offset += $stream.Length
        foreach ($item in @($bitmap,$graphics,$ink,$acid,$path,$stream)) { $item.Dispose() }
    }
    foreach ($image in $images) { $icon.Write($image) }
    $icon.Dispose()
    New-Item -ItemType Directory -Force downloads | Out-Null
    $lib = "$sdk\lib\net462"
    $args = @(
        '/reference:System.Web.Extensions.dll', '/nologo', '/codepage:65001', '/platform:x64', '/target:winexe', '/optimize+',
        '/out:downloads\AlexB.exe', "/win32icon:$sdk\AlexB.ico", '/win32manifest:client\windows.manifest',
        "/reference:$lib\Microsoft.Web.WebView2.Core.dll", "/reference:$lib\Microsoft.Web.WebView2.WinForms.dll",
        "/resource:$lib\Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.Core.dll",
        "/resource:$lib\Microsoft.Web.WebView2.WinForms.dll,Microsoft.Web.WebView2.WinForms.dll",
        "/resource:$sdk\runtimes\win-x64\native\WebView2Loader.dll,WebView2Loader.dll",
        "/resource:$sdk\LICENSE.txt,WebView2-license.txt", "/resource:$sdk\alexb.der,alexb.der",
        '/resource:client\windows-settings.html,settings.html', '/resource:.sdk\alexb-edge.exe,alexb-edge.exe','client\WindowsWire.cs','client\Windows.cs'
    )
    if ($SmokeTest) {
        $test = New-Item -ItemType Directory -Force .sdk\windows\smoke
        $args = $args | Where-Object { $_ -notmatch '^/(target|out):' -and $_ -notmatch '\.cs$' }
        $args += @('/define:SMOKE_TEST','/main:WindowsSmoke', '/target:exe', "/out:$test\Test.exe", 'client\WindowsWire.cs','client\Windows.cs', 'client\windows-smoke.cs')
    }
    & "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @args
    if ($LASTEXITCODE) { throw 'Windows build failed' }
    if ($SmokeTest) {
        if ($CheckCloud) { & "$test\Test.exe" --cloud } else { & "$test\Test.exe" }
        if ($LASTEXITCODE) { throw 'Windows shell test failed' }
        return
    }
    Write-Output "AlexB for Windows x64: $((Get-Item downloads\AlexB.exe).Length) bytes"
} finally { $env:GOPATH=$prevGoPath; Pop-Location }



