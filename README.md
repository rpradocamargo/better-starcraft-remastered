<p align="center">
  <img src="docs/logo.png" width="96" alt="">
</p>

<h1 align="center">Better StarCraft Remastered</h1>

<p align="center">
  StarCraft: Remastered with units, scrolling and gas that move on every frame your monitor shows, up to 280 Hz and beyond.<br>
  Plus StarCraft II style controls, a ranked ladder for 1v1, 2v2 and 3v3, online matches with friends and the whole campaign. Free and open source.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download for Windows or Mac</b></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=7V8NP5HAPYMB6"><img src="docs/donate.svg" height="32" alt="Donate with PayPal"></a>
</p>

<p align="center">
  <img src="docs/menu.png" width="820" alt="The menu">
</p>

## Install

**Before you install:** Blizzard's license agreement forbids changing the game without permission, and read literally that includes playing offline. Decide for yourself whether to use this mod, and never use it on Battle.net.

### Windows

You need Windows 10 or 11 (64-bit) and your own copy of [StarCraft: Remastered](https://starcraft.blizzard.com/).

1. Download **`Better-StarCraft-Remastered-Setup.exe`** from the [latest release](../../releases/latest).
2. Run it. It installs for your user only, without administrator rights, and opens the menu.
3. Choose a map (filters narrow the list by players, size, terrain and folder), your race and the opponents, then press **Play**. Later, open **Better StarCraft Remastered** from the Start menu.

The menu finds StarCraft by itself, and lets you choose the folder if it can't. Your StarCraft files and settings are not changed: open StarCraft from Battle.net and it is the same as always.

> **Windows may warn you.** The installer isn't signed, so SmartScreen can say "Windows protected your PC" (*More info → Run anyway*). Antivirus programs can also object, because the mod loads its code into StarCraft while it starts. Each release has a SHA-256 checksum, and everything can be built from this repository.

**Updating:** the menu updates itself. It downloads a newer version from here on GitHub in the background, checks that it is the file GitHub has, and installs it the next time you open the menu. Your settings stay. To decide yourself, turn off *General → Automatic updates*: the menu then only tells you, and installs it when you press *Update*. Versions 1.4.0 to 1.5.4 always need that button, and older ones the newer installer once. **Uninstalling:** *Settings → Apps → Installed apps → Better StarCraft Remastered*.

### Mac

You need a Mac with Apple silicon, macOS 27 or later, and your own StarCraft: Remastered, installed with Battle.net.

1. Download **`Better-StarCraft-Remastered.dmg`** from the [latest release](../../releases/latest), open it and drag the app to *Applications*. Or use [Homebrew](https://brew.sh): `brew install --cask rpradocamargo/tap/better-starcraft-remastered`.
2. Open the app. macOS stops it the first time, because it isn't notarized by Apple. Go to *System Settings → Privacy & Security*, press *Open Anyway* next to its name, and open it again.
3. Stay connected to the internet: the first start downloads 73 MB from Blizzard. It takes about a minute, or longer on a slow connection. Then the menu opens, the same as on Windows, and **Play** starts the match. If the menu can't find StarCraft, choose the folder it is installed in.
4. For HD graphics, press **Set up** at the top of the menu. The app downloads Battle.net from Blizzard, installs it and opens it. Sign in there with the account that owns Remastered. StarCraft then opens once without the mod and closes by itself, so don't click in it. HD stays on for 15 days. If it fails, press the button again, also in *Video → HD graphics*. You type your password in Battle.net's own window. We can't promise that Blizzard accepts this.

It is the same mod, with the same file that changes the game, so Mac and Windows players meet on the ladder and in online matches. The app runs the Windows version of StarCraft with [Mach9](https://github.com/athei/mach9), a Wine for Apple silicon that it brings along. It puts that version together in `~/.sc-smooth-motion` from your own StarCraft, and downloads the Windows programs that are missing from Blizzard's servers. Your installed StarCraft is not changed.

- Keep 5 GB free: for the app and what it prepares, for Battle.net if you do step 4, and for updates. If StarCraft is on another disk, or on one that isn't APFS, it needs 6 GB more for a copy of the game's data.
- **Without step 4 the graphics are the original ones, in 4:3.** StarCraft unlocks HD graphics and the wide view with what Battle.net saved on the computer, and what it saved for the Mac's own StarCraft doesn't count for the Windows version.
- **HD has to be renewed every 15 days.** The menu says so five days before, and *Renew* does it. *Video → HD graphics* shows the date. The app closes the Battle.net it installed once HD is on. If the Mac's own Battle.net is open, close it yourself before you play.
- F1 to F12 work without Fn while StarCraft is in front, and the Command keys also work as Ctrl. Both can be turned off in *Controls*.
- If macOS asks whether the app may find devices on your local network, that is for online matches.
- **Updating** works as on Windows. **Uninstalling:** move the app to the Trash. Then choose *Go → Go to Folder* in Finder, type `~/.sc-smooth-motion`, press Return and move that folder to the Trash. That also removes your settings, your campaign progress and the Battle.net the app installed. Your own StarCraft stays. What macOS keeps for the menu's window is in folders named `io.github.rpradocamargo.better-starcraft-remastered` in `~/Library`.

## What it does

**Smooth motion.** StarCraft moves units about 24 times a second, scrolls 64 times a second and changes the picture of the gas about 12 times a second. The mod draws every frame part of the way between those steps. Game speed and rules stay the same. It follows your monitor, or a limit you choose. Units are shown without delay, so one that stops or turns can go slightly too far for a moment. *Gameplay → Unit movement → Original* brings back StarCraft's original steps.

**Smooth pictures.** Units, gas, storms, burning and bleeding buildings get pictures in between the ones StarCraft has, made on your computer from the game's own. Units turn through every angle, flying units hover evenly, and unit portraits, progress bars and the alerts on the minimap move every frame.

**Light.** Shots, explosions, lasers and spells light up the ground and the units around them. So do pylons, buildings that are warped in, and the sparks of an SCV at work.

**Selection without a limit.** Drag a box, double-click or Ctrl-click, and save control groups of any size, buildings too. Several buildings train and rally together. What you use most comes first, in StarCraft II's order: Marines before Siege Tanks before Medics, High Templar before Carriers. One that is busy or full doesn't take the buttons away from the others.

**Orders in a queue.** Hold Shift to queue moves, attacks, buildings, sieging and more. Buildings to come are shown see-through with numbers, and lines show where units will go. A worker takes new orders for later while it is building, and a right click without Shift cancels the buildings to come and gives their cost back. Buildings to come can't overlap.

**Buildings in the dark.** Order a building where nobody has looked yet. The worker goes there and starts it, or calls it off and gives the cost back if something is in the way. Your own units on the spot step aside. Terran buildings land there in the same way.

**Work that goes on by itself.** SCVs repair what is damaged near them, Shield Batteries recharge units, and Carriers and Reavers make their Interceptors and Scarabs, until you right-click that button. Lights running round the button show that it is on, and quiet corners that it is off.

**Siege Tanks with both buttons.** Siege Mode and Tank Mode are always there, so a mixed group can be sieged or unsieged at once. The one that no selected tank can use is greyed.

**Costs like StarCraft II's.** Minerals and gas are taken when you order a building, and given back if you cancel it.

**A panel with everything.** The middle of the console is one black panel for all three races. It shows all that is selected, what each building makes, and your control groups. Bases show their workers against the ideal number.

**Faster response.** Orders arrive after about 2 of the game's steps instead of 4 to 6, and units turn faster. This goes for every player in the match. *Gameplay → Unit movement → Original* turns this off, together with the shorter ways and the movement on every frame. Online matches and the ladder need it on, and *Original gameplay* off.

**Hold a key to repeat it.** Hold a unit's key to fill the queue of one building or of many, or to turn larvae into units as minerals come in. Hold M or A to move or attack where the cursor is.

**Rally points for each.** Hatcheries have one for Drones and one for everything else, and a single larva or egg can have its own. Workers can be sent to a gas building that is still going up, or to minerals nobody has seen yet, and start work by themselves. A right click on the minimap sets the rally point there, for buildings, larvae and eggs.

**Straighter ways, and room to walk.** Units take a short way around what is between them and their goal without turning back halfway, large ones too, and idle units of yours step aside for those that walk.

**Flyers over cliffs.** In StarCraft, what stands on low ground can't see what flies over higher ground, so a Spore Colony lets a Science Vessel hover right next to it. Here every unit and building sees the flyers in its sight range, as in StarCraft II, and shoots them if it can. This goes for every player in the match. Cloaked ones still have to be detected.

**One spell at a time.** With several casters or Comsat Stations selected, each use of a spell is cast by the nearest with enough energy. Use it again and the next one casts. When nobody has the energy, the spell can't be aimed and you are told so.

**Units in a queue without supply.** Order units while supply is short, and they start when there is enough, those ordered first before the others. At 200 of 200 nothing more is queued.

**Addons at once.** An addon starts next to its building when there is room. Only when there isn't, or the building is in the air, do you choose the place.

**Upgrades in a queue.** A building takes up to five upgrades and technologies, one after another. The next level of an upgrade can be ordered once the one before it is done. With several buildings selected, all that can still be researched is shown, and goes to one that is free.

**Smaller things.** The mouse wheel zooms. New workers mine when the rally point is on minerals, and the first base starts with it there. A slider sets how fast the mouse scrolls the map at the edges of the screen. One key selects the nearest idle worker, or all of them with Ctrl. Another selects the whole army, and goes to the unit that fought last when pressed twice. The two counters over the minimap do the same. Pressing a control group's key twice goes to where most of the group is. The match's menu can start the same match again. There is no limit to pauses, U resumes, and Esc in the countdown cancels the match. The loading screen shows a land like the one of the map. The keys of units, buildings and upgrades can be StarCraft II's. A Defiler's Consume can give energy by the cost of the unit eaten.

**Test mode.** A window in the match with free resources, quick building, training and upgrades, the whole map and more, to try things out.

**Opening videos.** The menu can play the opening videos of StarCraft and Brood War, from your own copy of the game, each time it opens. Turn it on in *General → Opening videos*, and press *Skip* or Esc to go past one.

Everything can be changed in the menu, which shows the chosen map with its starting places, and *Original gameplay* turns off the changes to controls and rules. Smooth motion and pictures stay on, and orders still arrive sooner. The menu is in 59 languages and starts in your computer's, if it has it.

## Play online

There is nothing to set up in a router.

**Play on the ladder.** Open **Ladder**, choose 1v1, 2v2 or 3v3 and your race, and press **Find match**. You are matched with players of about your strength who have the same version. The match is on a map from StarCraft's own ladder folder and starts by itself a few seconds after everyone is found.

- **Leagues:** Bronze, Silver, Gold, Platinum and Diamond with three tiers each, then Master, and Grandmaster for the best 50. Your first 5 matches give you a league.
- **Rating:** each of 1v1, 2v2 and 3v3 has its own, worked out with [Glicko-2](http://www.glicko.net/glicko.html). Beating stronger players brings more, and the longer you wait for a match, the wider it looks.
- **Teams:** to be on a team with friends, all of you enter the same *Team code*. Empty places are filled with players who look alone.
- **Seasons** last three months. In a new one you keep your rating and get your league after 1 match.
- **Results** come from the games of everyone in the match. Leaving is a loss, and so is a PC that goes off in the middle of a 1v1. A match its players disagree on doesn't count.

**Play with friends:**

1. One player opens **Online**, presses **Create match** and sends the invite code to the others.
2. The others paste it there and press **Join match**. They get the map by itself if they don't have it.
3. The host adds computers if wanted, and presses **Play**.

For **2v2, 3v3 or 4v4** the host chooses it under *Teams*. Players and computers are listed by team, and everyone can change sides. Teams can be uneven, and one player can set up a match with computers on both sides.

Up to eight people can play. Everyone needs the same version of the mod and of StarCraft: players with 1.8.0 can't play with players who have 1.9.0. The Mac app of a new version comes some minutes after the Windows one. The match runs through the host's PC, which on the ladder is that of the player who waited longest, so the host's connection counts most, and the match ends for the others if the host turns the PC off. If Windows asks whether `link.exe` may use the network, it works with either answer in most homes; allowing it makes a direct connection likelier.

Online, units also turn faster, take shorter ways and step aside for those of the same player, the same for everyone in the match. Otherwise StarCraft's own rules apply. Selection without a limit, queued orders, your keys, the panel and smooth motion still work. Only matches against the computer have units in a queue without supply, upgrades in a queue, paying when you order, seeing flyers over cliffs, Consume by the unit's cost, pauses without a limit, starting the same match again, and test mode.

Fast movement online is new in 1.9.0. It has been played between a Mac and a PC, but not yet with more than two people. A slow computer can make the match stutter for everyone.

The players' PCs connect to each other, so players can find out each other's internet address. That goes for players found for you too. On the ladder, everyone with the mod can see your name, league, rating, wins and losses. Choose a name that isn't your own if you don't want to be recognized. More is in the [privacy policy](PRIVACY.md).

## Campaign

All 59 missions of StarCraft and Brood War, with this mod's motion and controls. Open **Campaign** and press **Prepare campaign**: the missions are read from your own StarCraft, once, and stay on your PC. They take 420 MB. The first mission of each campaign is open, and each win unlocks the next one. The tutorial and the secret mission Dark Origin are optional, and of the two versions of Emperor's Fall one win is enough.

Missions start without the briefings and films between them, and can't be saved halfway.

## Limits

- **Not on Battle.net.** The mod never signs in, and its online matches are only with others who have it.
- StarCraft can't run in a web browser, so neither can this.
- Made for StarCraft: Remastered 1.23.10 (build 13515). An update to the game can break the mod until it is updated too.
- Pictures in between are worked out from two drawings. Where those differ a lot, such as a mutalisk folding its wings, a frame can look soft or change quickly.
- The first time a unit moves in a way that is new to your computer, it takes a moment until it is smooth. After that it is remembered.
- Replays saved with the changed gameplay don't play back correctly in unmodified StarCraft. That goes for all online matches, and for those against the computer unless *Original gameplay* is on.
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

## Support

The mod is free, with every feature, and stays that way. If you like it, you can [**donate with PayPal**](https://www.paypal.com/donate/?hosted_button_id=7V8NP5HAPYMB6). The menu also has a *Donate* button at the top of its window.

## Is this allowed?

- **Never use it on Battle.net.** Blizzard's license agreement forbids changing the game without permission. Read literally, that includes playing offline. Decide for yourself whether to use it.
- You need your own copy of the game. The mod contains none of Blizzard's files. In online matches everyone has the same mod and the same rules.
- Not affiliated with or endorsed by Blizzard Entertainment or ShieldBattery. StarCraft is a trademark of Blizzard Entertainment.

## Command line

`node.exe launcher\play.mjs` in `%USERPROFILE%\.sc-smooth-motion` starts a match without the menu. `--help` lists the options, for example `--race z --opponents 2 --fps 144`.

## Translations

Each language is a file in [`launcher/lang`](launcher/lang). To fix a translation, edit the text after the colon. To add a language, copy `en.json` to its code, such as `eu.json`. Most were written by Claude and not checked by native speakers, so corrections are welcome.

## Build

The mod is a fork of [ShieldBattery](https://github.com/ShieldBattery/ShieldBattery)'s game module, whose work on StarCraft: Remastered makes this possible. [`patches`](patches) has the changes and how to build it. Then, in `launcher`, run `npm ci`, and in `installer`:

```powershell
.\build.ps1 -ShieldBattery <folder> -RallyPoint <folder> -NodeLicense <file>
```

The Mac app is made from the Windows installer by [`installer/mac/build.sh`](installer/mac/build.sh). GitHub runs it by itself when a release is published with that installer, and adds the app to the release a few minutes later ([`mac.yml`](.github/workflows/mac.yml)).

| Folder | What it is |
| --- | --- |
| `launcher/` | The menu, and the program that starts a match |
| `link/` | Connects the players' PCs for online matches, with [iroh](https://github.com/n0-computer/iroh) |
| `match/` | The service that finds ranked matches and keeps the ladder, on Cloudflare |
| `patches/` | The changes to ShieldBattery's game module, and to its relay |
| `installer/` | The installer, and the Mac app in `mac/` |

## Licenses

This project is under the [MIT license](LICENSE), as is [ShieldBattery](LICENSE-ShieldBattery). The installer also has ShieldBattery's injector, unmodified, under [its own license](installer/SB_INIT_BINARY_LICENSE.txt): it may be shared as part of a fork that isn't sold, and never used with Battle.net. The other parts are listed in `THIRD-PARTY-LICENSES.txt`, which is installed with the mod.

The lands behind the loading screen were made with Google Gemini. They are not from StarCraft.
