# Builds the package for the Microsoft Store out of what build.ps1 built, so run that first.
# Needs the Windows SDK. The three names are the ones Partner Center shows under Product identity.
param(
    [string] $Identity = 'StarUnleashed.Test',
    [string] $Publisher = 'CN=Star Unleashed Test',
    [string] $PublisherName = 'Star Unleashed Test'
)
$ErrorActionPreference = 'Stop'
$project = Resolve-Path "$PSScriptRoot\.."
$name = 'Star Unleashed'
$version = (Get-Content "$project\launcher\package.json" -Raw | ConvertFrom-Json).version
$tools = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" | Sort-Object FullName | Select-Object -Last 1 | Split-Path
if (-not $tools) { throw 'The Windows SDK is not here.' }

# Outside the project folder, which can be in a synced one.
$work = Join-Path ([IO.Path]::GetTempPath()) "star-unleashed-$PID"
New-Item -ItemType Directory "$work\files\Assets" | Out-Null
try {
    Add-Type -AssemblyName System.IO.Compression.FileSystem, System.Drawing
    [IO.Compression.ZipFile]::ExtractToDirectory("$PSScriptRoot\build\files.zip", "$work\files")
    $built = (Get-Content "$work\files\launcher\package.json" -Raw | ConvertFrom-Json).version
    if ($built -ne $version) { throw "build.ps1 last built version $built, not $version." }
    Remove-Item "$work\files\Better StarCraft Remastered.exe"
    & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" -nologo -target:winexe -platform:x64 -optimize+ -define:STORE `
        "-win32icon:$PSScriptRoot\icon.ico" "-win32manifest:$PSScriptRoot\app.manifest" -r:System.IO.Compression.dll -r:Microsoft.CSharp.dll "-out:$work\files\$name.exe" `
        "$PSScriptRoot\SmoothMotion.cs" "$PSScriptRoot\Window.cs"
    if ($LASTEXITCODE) { throw 'The program did not build.' }

    $logo = [Drawing.Image]::FromFile("$project\docs\logo.png")
    $sizes = @{ 'Store.png' = 50; 'Square150.png' = 150; 'Square44.png' = 44 }
    foreach ($x in 16, 24, 32, 48, 256) { $sizes["Square44.targetsize-${x}_altform-unplated.png"] = $x }
    foreach ($x in $sizes.GetEnumerator()) {
        $picture = New-Object Drawing.Bitmap $x.Value, $x.Value
        $canvas = [Drawing.Graphics]::FromImage($picture)
        $canvas.InterpolationMode = 'HighQualityBicubic'
        $canvas.PixelOffsetMode = 'HighQuality'
        $canvas.DrawImage($logo, 0, 0, $x.Value, $x.Value)
        $canvas.Dispose()
        $picture.Save("$work\files\Assets\$($x.Key)", [Drawing.Imaging.ImageFormat]::Png)
        $picture.Dispose()
    }
    $logo.Dispose()

    $escape = { param($text) [Security.SecurityElement]::Escape($text) }
    [IO.File]::WriteAllText("$work\files\AppxManifest.xml", @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities" IgnorableNamespaces="uap rescap">
  <Identity Name="$(& $escape $Identity)" Publisher="$(& $escape $Publisher)" Version="$version.0" ProcessorArchitecture="x64"/>
  <Properties><DisplayName>$name</DisplayName><PublisherDisplayName>$(& $escape $PublisherName)</PublisherDisplayName><Logo>Assets\Store.png</Logo></Properties>
  <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0"/></Dependencies>
  <Resources><Resource Language="en-us"/></Resources>
  <Applications><Application Id="App" Executable="$name.exe" EntryPoint="Windows.FullTrustApplication">
    <uap:VisualElements DisplayName="$name" Description="Smooth motion and modern controls for StarCraft: Remastered. Needs your own copy of the game." BackgroundColor="transparent" Square150x150Logo="Assets\Square150.png" Square44x44Logo="Assets\Square44.png"/>
  </Application></Applications>
  <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
"@)
    & "$tools\makepri.exe" createconfig /cf "$work\pri.xml" /dq en-US /o | Out-Null
    # One file of resources, not one for each scale.
    $config = [xml] (Get-Content "$work\pri.xml")
    $packaging = $config.resources.SelectSingleNode('packaging')
    if ($packaging) { [void] $config.resources.RemoveChild($packaging) }
    $config.Save("$work\pri.xml")
    & "$tools\makepri.exe" new /pr "$work\files" /cf "$work\pri.xml" /mn "$work\files\AppxManifest.xml" /of "$work\files\resources.pri" /o | Out-Null
    if ($LASTEXITCODE) { throw 'The resources did not build.' }
    $out = "$PSScriptRoot\out\Star-Unleashed-$version.msix"
    & "$tools\makeappx.exe" pack /o /d "$work\files" /p $out | Select-Object -Last 1
    if ($LASTEXITCODE) { throw 'The package did not build.' }
    "{0:n1} MB  {1}" -f ((Get-Item $out).Length / 1MB), $out
} finally {
    Remove-Item $work -Recurse -Force
}
