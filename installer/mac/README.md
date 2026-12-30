# The Mac app

`build.sh` makes `Better-StarCraft-Remastered.dmg` out of the Windows installer of the same version. GitHub runs it for every published release (`.github/workflows/mac.yml`). To add the app to a release that is already there, run that workflow by hand with the release's tag.

## How it works

- `App.swift` is the window. It runs `launcher/menu.mjs` with the Mac's Node.js and shows its page.
- `launcher/mac.mjs` prepares the game once in `~/.sc-smooth-motion`: a copy of the installed StarCraft's data, the Windows programs from Blizzard's servers, and a folder for Wine.
- A match is `launcher/play.mjs` with the Windows Node.js, in Wine. `shieldbattery_64.dll` is the file of the Windows installer. Don't build another one for the Mac: the launchers compare it, and players with different ones can't meet.
- The programs for online matches are built for the Mac.
- `launcher/battlenet.mjs` unlocks HD: it installs Battle.net in the same Wine folder, waits until the player has signed in, lets Battle.net start StarCraft once and closes both. What that leaves counts for 15 days.

## Things that took a while to find

- StarCraft reads `system32\ntdll.dll` from the disk and runs parts of it. In an ARM64 Wine that file shows its ARM64 view, and the game ends with 0xc0000005. `x64View` in `mac.mjs` writes the x64 view there, read-only, because Wine puts its own back.
- Wine for Intel, through Rosetta, can't run this StarCraft. Mach9 can, and needs macOS 27.
- Under Wine the Windows Node.js can't write to pipes or sockets, only to files.
