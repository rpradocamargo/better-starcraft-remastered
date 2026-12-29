#!/bin/bash
# Builds the Mac app: Better-StarCraft-Remastered.dmg and its .sha256, in the folder given last.
#
# The Windows programs come out of the Windows installer of the same version, so that both have the very
# same game module: players can only meet with the same one. Needs Xcode, Rust, Python and Node.js, and
# rally-point2 at the commit in patches/README.md with its patch applied.
set -euo pipefail
if [ $# -ne 6 ]; then
  echo "build.sh <Windows installer> <rally-point2> <Mach9 wine-*-macos-arm64.tar.xz> <node-*-darwin-arm64.tar.gz> <work folder> <out folder>"
  exit 1
fi
project=$(cd "$(dirname "$0")/../.." && pwd)
installer=$(realpath "$1") relay=$(realpath "$2") mach9=$(realpath "$3") node=$(realpath "$4")
mkdir -p "$5" "$6"
work=$(cd "$5" && pwd) out=$(cd "$6" && pwd)
name='Better StarCraft Remastered'
version=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["version"])' "$project/launcher/package.json")
app="$work/$name.app" files="$work/$name.app/Contents/Resources"
rm -rf "$app" "$work/payload" "$work/disk" "$work/icon.iconset"
mkdir -p "$app/Contents/MacOS" "$files/online" "$work/payload" "$work/disk"

# The installer has a zip file inside.
python3 - "$installer" "$work/payload" "$version" <<'PY'
import io, json, struct, sys, zipfile
data = open(sys.argv[1], 'rb').read()
end = data.rindex(b'PK\5\6')
size, start = struct.unpack_from('<II', data, end + 12)
zip = zipfile.ZipFile(io.BytesIO(data[end - size - start:end + 22]))
built = json.loads(zip.read('launcher/package.json'))['version']
if built != sys.argv[3]: sys.exit(f'The Windows installer is version {built}, not {sys.argv[3]}.')
zip.extractall(sys.argv[2])
PY

export MACOSX_DEPLOYMENT_TARGET=14.0
export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=$HOME/.cargo=cargo"$'\x1f'"--remap-path-prefix=$relay=relay"$'\x1f'"--remap-path-prefix=$project=project"
rust=aarch64-apple-darwin
cargo build --release --locked --target $rust --manifest-path "$relay/Cargo.toml" -p rally-point-relay -p rally-point-coordinator
cargo build --release --locked --target $rust --manifest-path "$project/link/Cargo.toml" --target-dir "$relay/target/link"
cp "$relay/target/$rust/release/rally-point-relay" "$files/online/relay"
cp "$relay/target/$rust/release/rally-point-coordinator" "$files/online/coordinator"
cp "$relay/target/link/$rust/release/better-starcraft-link" "$files/online/link"

for x in node.exe shieldbattery_64.dll sb_init_64.dll fonts SB_INIT_BINARY_LICENSE.txt LICENSE.txt LICENSE-ShieldBattery.txt THIRD-PARTY-LICENSES.txt; do
  cp -R "$work/payload/$x" "$files/"
done
mkdir "$files/launcher"
cp -R "$project"/launcher/{*.mjs,menu.html,package.json,lang} "$files/launcher/"
cp -R "$work/payload/launcher/node_modules" "$files/launcher/"
tar -xzf "$node" -C "$files" --strip-components 2 '*/bin/node'
tar -xzf "$node" -C "$work" --strip-components 1 '*/LICENSE'
# The list of licenses is made without the network.
for x in "$relay" "$project/link"; do cargo fetch --locked --target $rust --manifest-path "$x/Cargo.toml"; done
LICENSES_TARGET=$rust python3 "$project/installer/licenses.py" - "$relay" "$project/link" - "$work/LICENSE" "$files/THIRD-PARTY-LICENSES-Mac.txt"
# Wine, with its own licenses in share/licenses. Its files are signed as they are.
tar -xJf "$mach9" -C "$files"

mkdir "$work/icon.iconset"
for size in 16 32 128 256; do
  sips -z $size $size "$project/docs/logo.png" --out "$work/icon.iconset/icon_${size}x$size.png" > /dev/null
done
cp "$work/icon.iconset/icon_32x32.png" "$work/icon.iconset/icon_16x16@2x.png"
cp "$work/icon.iconset/icon_256x256.png" "$work/icon.iconset/icon_128x128@2x.png"
iconutil -c icns "$work/icon.iconset" -o "$files/icon.icns"
sed "s/VERSION/$version/" "$project/installer/mac/Info.plist" > "$app/Contents/Info.plist"
swiftc -O -target arm64-apple-macos14.0 "$project/installer/mac/App.swift" -o "$app/Contents/MacOS/$name"

for x in node online/link online/relay online/coordinator; do codesign --force --sign - "$files/$x"; done
codesign --force --sign - "$app"
codesign --verify --strict "$app"

mv "$app" "$work/disk/"
ln -s /Applications "$work/disk/Applications"
dmg="$out/Better-StarCraft-Remastered.dmg"
hdiutil create -quiet -ov -volname "$name" -srcfolder "$work/disk" -fs APFS -format ULMO "$dmg"
(cd "$out" && shasum -a 256 Better-StarCraft-Remastered.dmg > Better-StarCraft-Remastered.dmg.sha256)
ls -lh "$dmg"
cat "$dmg.sha256"
