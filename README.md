<p align="center">
  <img src="docs/logo.png" width="96" alt="">
</p>

<h1 align="center">Better StarCraft Remastered</h1>

<p align="center">
  StarCraft: Remastered with units, scrolling and gas that move on every frame your monitor shows, up to 280 Hz and beyond.<br>
  Plus StarCraft II style controls, for matches against the computer. Free and open source.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download the installer</b></a>
</p>

<p align="center">
  <img src="docs/menu.png" width="820" alt="The menu">
</p>

## Install

You need Windows 10 or 11 (64-bit) and your own copy of [StarCraft: Remastered](https://starcraft.blizzard.com/).

1. Download **`Better-StarCraft-Remastered-Setup.exe`** from the [latest release](../../releases/latest).
2. Run it. It installs for your user only, without administrator rights, and opens the menu.
3. Choose a map (filters narrow the list by players, size, terrain and folder), your race and the opponents, then press **Play**. Later, open **Better StarCraft Remastered** from the Start menu.

The menu finds StarCraft by itself, and lets you choose the folder if it can't. Your StarCraft files and settings are not changed: open StarCraft from Battle.net and it is the same as always.

> **Windows may warn you.** The installer isn't signed, so SmartScreen can say "Windows protected your PC" (*More info → Run anyway*). Antivirus programs can also object, because the mod loads its code into StarCraft while it starts. Each release has a SHA-256 checksum, and everything can be built from this repository.

**Updating:** run the newer installer. **Uninstalling:** *Settings → Apps → Installed apps → Better StarCraft Remastered*.

## What it does

**Smooth motion.** StarCraft moves units about 24 times a second, scrolls 64 times a second and changes the picture of the gas about 12 times a second. The mod draws every frame part of the way between those steps. Game speed and rules stay the same. It follows your monitor, or a limit you choose.

**Smooth pictures.** Units, gas, storms, burning and bleeding buildings get pictures in between the ones StarCraft has, made on your computer from the game's own. Units turn through every angle, flying units hover evenly, and unit portraits and progress bars move every frame.

**Light.** Shots, explosions, lasers and spells light up the ground and the units around them. So do pylons, buildings that are warped in, and the sparks of an SCV at work.

**Selection without a limit.** Drag a box, double-click, and save control groups of any size, buildings too. Several buildings train and rally together.

**Orders in a queue.** Hold Shift to queue moves, attacks, buildings, sieging and more. Buildings to come are shown see-through with numbers, and lines show where units will go. A worker takes new orders for later while it is building, and a right click without Shift cancels the buildings to come and gives their cost back. Buildings to come can't overlap.

**Costs like StarCraft II's.** Minerals and gas are taken when you order a building, and given back if you cancel it.

**A panel with everything.** The middle of the console is one black panel for all three races. It shows all that is selected, what each building makes, and your control groups. Bases show their workers against the ideal number.

**Faster response.** Orders arrive after about 2 of the game's steps instead of 4 to 6, and units turn faster. This goes for every player in the match.

**Hold a key to repeat it.** Hold a unit's key to fill the queue of one building or of many, or A to attack with every click.

**Straighter ways, and room to walk.** Units take a short way around what is between them and their goal, and idle units of yours step aside for those that walk.

**One spell at a time.** With several casters or Comsat Stations selected, each use of a spell is cast by the nearest with enough energy. Use it again and the next one casts.

**Upgrades in a queue.** A building takes up to five upgrades and technologies, one after another. The next level of an upgrade can be ordered once the one before it is done. With several buildings selected, all that can still be researched is shown, and goes to one that is free.

**Smaller things.** The mouse wheel zooms. New workers mine when the rally point is on minerals. One key selects idle workers, another the whole army, and so do the two counters over the minimap. The unit keys can be StarCraft II's. A Defiler's Consume can give energy by the cost of the unit eaten.

**Test mode.** A window in the match with free resources, quick building, training and upgrades, the whole map and more, to try things out.

Everything can be changed in the menu, and *Original gameplay* turns off all but the smooth motion and pictures. The menu is in 59 languages and starts in the one Windows uses.

## Limits

- **Only matches against the computer.** The mod never signs in to Battle.net, and there is no online play.
- Made for StarCraft: Remastered 1.23.10 (build 13515). An update to the game can break the mod until it is updated too.
- Pictures in between are worked out from two drawings. Where those differ a lot, such as a mutalisk folding its wings, a frame can look soft or change quickly.
- The first time a unit moves in a way that is new to your computer, it takes a moment until it is smooth. After that it is remembered.
- Replays saved with the changed gameplay don't play back correctly in unmodified StarCraft.
- During a match, the labels of the mod's own windows are in English.

## Measured

On an RTX 4070 with a 1920×1080 monitor at 280 Hz, in offline matches:

| What | Result |
| --- | --- |
| Frame rate | 275 to 300 FPS, also with 40 extra zerglings on screen |
| Moving units | A new position on 100% of frames |
| Scrolling | 2 to 9 pixels a frame, instead of jumps of 32 |
| Vespene gas | A new look on 88% of frames |
| Burning and bleeding buildings | A new look on 98% of frames |
| Flying units that hover | A new height on over 99% of frames, instead of 3 positions |

## Is this allowed?

- **Never use it on Battle.net.** Blizzard's license agreement forbids changing the game without permission. Read literally, that includes playing offline. Decide for yourself whether to use it.
- You need your own copy of the game. The mod contains none of Blizzard's files, and gives no advantage over other people, since there are none in the match.
- Not affiliated with or endorsed by Blizzard Entertainment or ShieldBattery. StarCraft is a trademark of Blizzard Entertainment.

## Command line

`node.exe launcher\play.mjs` in `%USERPROFILE%\.sc-smooth-motion` starts a match without the menu. `--help` lists the options, for example `--race z --opponents 2 --fps 144`.

## Translations

Each language is a file in [`launcher/lang`](launcher/lang). To fix a translation, edit the text after the colon. To add a language, copy `en.json` to its code, such as `eu.json`. Most were written by Claude and not checked by native speakers, so corrections are welcome.

## Build

The mod is a fork of [ShieldBattery](https://github.com/ShieldBattery/ShieldBattery)'s game module, whose work on StarCraft: Remastered makes this possible. [`patches`](patches) has the changes and how to build it. Then, in `launcher`, run `npm ci`, and in `installer`:

```powershell
.\build.ps1 -ShieldBattery <folder> -NodeLicense <file>
```

| Folder | What it is |
| --- | --- |
| `launcher/` | The menu, and the program that starts a match |
| `patches/` | The changes to ShieldBattery's game module |
| `installer/` | The installer |

## Licenses

This project is under the [MIT license](LICENSE), as is [ShieldBattery](LICENSE-ShieldBattery). The installer also has ShieldBattery's injector, unmodified, under [its own license](installer/SB_INIT_BINARY_LICENSE.txt): it may be shared as part of a fork that isn't sold, and never used with Battle.net. The other parts are listed in `THIRD-PARTY-LICENSES.txt`, which is installed with the mod.
