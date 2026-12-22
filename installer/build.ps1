# Builds the installer: Better-StarCraft-Remastered-Setup.exe and its .sha256, in installer\out.
#
# Needs Rust, the C++ build tools of Visual Studio, Node.js, Python, and ShieldBattery's source at the
# commit in patches\README.md with the patch applied. The launcher's packages must be installed first:
# npm ci in launcher.
param(
    [Parameter(Mandatory)] [string] $ShieldBattery,
    # Node.js' license, which its own installer leaves out.
    [Parameter(Mandatory)] [string] $NodeLicense,
    [string] $NodeModules = "$PSScriptRoot\..\launcher\node_modules",
    [switch] $SkipModule
)
$ErrorActionPreference = 'Stop'
$project = Resolve-Path "$PSScriptRoot\.."
$game = Resolve-Path "$ShieldBattery\game"
$target = 'x86_64-pc-windows-msvc'
$work = "$PSScriptRoot\build"
$out = "$PSScriptRoot\out"
New-Item -ItemType Directory -Force $work, $out | Out-Null

if (-not $SkipModule) {
    # No folder names of this PC in the module. These flags replace the ones in ShieldBattery's config.
    $env:RUSTFLAGS = "-Ctarget-feature=+crt-static --remap-path-prefix=$env:USERPROFILE\.cargo=cargo --remap-path-prefix=$game=game --remap-path-prefix=$env:USERPROFILE\.rustup=rustup"
    $env:CARGO_PROFILE_RELEASE_LTO = 'off'
    $env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
    $env:CARGO_PROFILE_RELEASE_DEBUG = '0'
    Push-Location $game
    cargo build --release --locked --target $target
    $failed = $LASTEXITCODE
    Pop-Location
    if ($failed) { throw 'The module did not build.' }
}

python "$PSScriptRoot\licenses.py" $game (Split-Path $NodeModules) $NodeLicense "$work\THIRD-PARTY-LICENSES.txt"
if ($LASTEXITCODE) { throw 'The licenses could not be collected.' }

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$options = '-nologo', '-target:winexe', '-platform:x64', '-optimize+', "-win32icon:$PSScriptRoot\icon.ico",
    '-r:System.IO.Compression.dll', '-r:Microsoft.CSharp.dll'
& $csc $options "-out:$work\launcher.exe" "$PSScriptRoot\SmoothMotion.cs"
if ($LASTEXITCODE) { throw 'The launcher program did not build.' }

# What goes where in the player's folder.
$files = [ordered]@{
    'Better StarCraft Remastered.exe' = "$work\launcher.exe"
    'node.exe' = (Get-Command node).Source
    'shieldbattery_64.dll' = "$game\target\$target\release\shieldbattery.dll"
    'sb_init_64.dll' = "$ShieldBattery\tools\sb_init_64.dll"
    'SB_INIT_BINARY_LICENSE.txt' = "$ShieldBattery\tools\SB_INIT_BINARY_LICENSE.txt"
    'LICENSE.txt' = "$project\LICENSE"
    'LICENSE-ShieldBattery.txt' = "$ShieldBattery\LICENSE"
    'THIRD-PARTY-LICENSES.txt' = "$work\THIRD-PARTY-LICENSES.txt"
}
foreach ($x in 'menu.mjs', 'menu.html', 'play.mjs', 'folder.mjs', 'maps.mjs', 'package.json') { $files["launcher/$x"] = "$project\launcher\$x" }
foreach ($x in Get-ChildItem "$project\launcher\lang" -Filter *.json) { $files["launcher/lang/$($x.Name)"] = $x.FullName }
foreach ($x in Get-ChildItem "$game\files\fonts\dynamic" -File) { $files["fonts/$($x.Name)"] = $x.FullName }
$modules = (Resolve-Path $NodeModules).Path
foreach ($x in Get-ChildItem $modules -Recurse -File) {
    if ($x.Name -like '.package-lock*') { continue }
    $files["launcher/node_modules/" + $x.FullName.Substring($modules.Length + 1).Replace('\', '/')] = $x.FullName
}
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
Remove-Item "$work\files.zip" -ErrorAction Ignore
$zip = [IO.Compression.ZipFile]::Open("$work\files.zip", 'Create')
foreach ($x in $files.GetEnumerator()) {
    [void] [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $x.Value, $x.Key, 'Optimal')
}
$zip.Dispose()

$setup = "$out\Better-StarCraft-Remastered-Setup.exe"
& $csc $options "-out:$setup" "-resource:$work\files.zip,files.zip" "$PSScriptRoot\SmoothMotion.cs"
if ($LASTEXITCODE) { throw 'The installer did not build.' }
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$setup.sha256", "$hash  Better-StarCraft-Remastered-Setup.exe`n")
"{0:n1} MB  {1}" -f ((Get-Item $setup).Length / 1MB), $hash
