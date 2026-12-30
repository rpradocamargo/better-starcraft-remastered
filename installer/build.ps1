# Builds the installer: Better-StarCraft-Remastered-Setup.exe and its .sha256, in installer\out.
#
# Needs Rust, the C++ build tools of Visual Studio, Node.js, Python, and the sources of ShieldBattery
# and rally-point2 at the commits in patches\README.md with the patches applied. The launcher's packages
# must be installed first: npm ci in launcher.
param(
    [Parameter(Mandatory)] [string] $ShieldBattery,
    [Parameter(Mandatory)] [string] $RallyPoint,
    # Node.js' license, which its own installer leaves out.
    [Parameter(Mandatory)] [string] $NodeLicense,
    [string] $NodeModules = "$PSScriptRoot\..\launcher\node_modules",
    # Use what was built before of the module, or of the programs for online matches.
    [switch] $SkipModule,
    [switch] $SkipOnline
)
$ErrorActionPreference = 'Stop'
$project = Resolve-Path "$PSScriptRoot\.."
$game = Resolve-Path "$ShieldBattery\game"
$target = 'x86_64-pc-windows-msvc'
$work = "$PSScriptRoot\build"
$out = "$PSScriptRoot\out"
# The menu compares its own version with the latest on GitHub, so both have to be right.
$version = (Get-Content "$project\launcher\package.json" -Raw | ConvertFrom-Json).version
if (-not (Select-String -Path "$PSScriptRoot\SmoothMotion.cs" -SimpleMatch "AssemblyFileVersion(`"$version.0`")" -Quiet)) {
    throw "launcher\package.json says version $version, and installer\SmoothMotion.cs another."
}
$relay = Resolve-Path $RallyPoint
# Built outside the project folder, which can be in a synced one.
$link = "$relay\target\link"
New-Item -ItemType Directory -Force $work, $out | Out-Null

# No folder names of this PC in the programs. These flags replace the ones in ShieldBattery's config.
$env:CARGO_ENCODED_RUSTFLAGS = '-Ctarget-feature=+crt-static', "--remap-path-prefix=$env:USERPROFILE\.cargo=cargo",
    "--remap-path-prefix=$game=game", "--remap-path-prefix=$relay=relay", "--remap-path-prefix=$project=project",
    "--remap-path-prefix=$env:USERPROFILE\.rustup=rustup" -join [char]0x1f
if (-not $SkipOnline) {
    cargo build --release --locked --target $target --manifest-path "$relay\Cargo.toml" -p rally-point-relay -p rally-point-coordinator
    if ($LASTEXITCODE) { throw 'The relay did not build.' }
    cargo build --release --locked --target $target --manifest-path "$project\link\Cargo.toml" --target-dir $link
    if ($LASTEXITCODE) { throw 'The link did not build.' }
}
if (-not $SkipModule) {
    $env:CARGO_PROFILE_RELEASE_LTO = 'off'
    $env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
    $env:CARGO_PROFILE_RELEASE_DEBUG = '0'
    Push-Location $game
    cargo build --release --locked --target $target
    $failed = $LASTEXITCODE
    Pop-Location
    if ($failed) { throw 'The module did not build.' }
}

python "$PSScriptRoot\licenses.py" $game $relay "$project\link" (Split-Path $NodeModules) $NodeLicense "$work\THIRD-PARTY-LICENSES.txt"
if ($LASTEXITCODE) { throw 'The licenses could not be collected.' }

$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$options = '-nologo', '-target:winexe', '-platform:x64', '-optimize+', "-win32icon:$PSScriptRoot\icon.ico", "-win32manifest:$PSScriptRoot\app.manifest",
    '-r:System.IO.Compression.dll', '-r:Microsoft.CSharp.dll'
& $csc $options "-out:$work\launcher.exe" "$PSScriptRoot\SmoothMotion.cs" "$PSScriptRoot\Window.cs"
if ($LASTEXITCODE) { throw 'The launcher program did not build.' }

# What goes where in the player's folder.
$files = [ordered]@{
    'Better StarCraft Remastered.exe' = "$work\launcher.exe"
    'node.exe' = (Get-Command node).Source
    'shieldbattery_64.dll' = "$game\target\$target\release\shieldbattery.dll"
    'sb_init_64.dll' = "$ShieldBattery\tools\sb_init_64.dll"
    'online/link.exe' = "$link\$target\release\better-starcraft-link.exe"
    'online/relay.exe' = "$relay\target\$target\release\rally-point-relay.exe"
    'online/coordinator.exe' = "$relay\target\$target\release\rally-point-coordinator.exe"
    'SB_INIT_BINARY_LICENSE.txt' = "$ShieldBattery\tools\SB_INIT_BINARY_LICENSE.txt"
    'LICENSE.txt' = "$project\LICENSE"
    'LICENSE-ShieldBattery.txt' = "$ShieldBattery\LICENSE"
    'THIRD-PARTY-LICENSES.txt' = "$work\THIRD-PARTY-LICENSES.txt"
}
foreach ($x in 'menu.mjs', 'menu.html', 'play.mjs', 'folder.mjs', 'maps.mjs', 'casc.mjs', 'terrain.mjs', 'online.mjs', 'relay.mjs', 'campaign.mjs', 'ladder.mjs', 'mpq.mjs', 'update.mjs', 'package.json') { $files["launcher/$x"] = "$project\launcher\$x" }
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
& $csc $options "-out:$setup" "-resource:$work\files.zip,files.zip" "$PSScriptRoot\SmoothMotion.cs" "$PSScriptRoot\Window.cs"
if ($LASTEXITCODE) { throw 'The installer did not build.' }
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$setup.sha256", "$hash  Better-StarCraft-Remastered-Setup.exe`n")
"{0:n1} MB  {1}" -f ((Get-Item $setup).Length / 1MB), $hash
