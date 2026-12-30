# Privacy policy

Better StarCraft Remastered, called Star Unleashed in the Microsoft Store, collects nothing about you unless you play on its ladder.

- It has no telemetry, analytics, crash reports, sign-in or ads.
- While the menu is open, it asks GitHub for the latest version of this mod when it starts and every 6 hours. GitHub gets your internet address, as with any website, and nothing about you or your PC is sent along. A new version is downloaded from GitHub by itself. With *Automatic updates* turned off, it is only downloaded when you press *Update*. The version from the Microsoft Store doesn't do this: Windows updates it.
- Against the computer and in the campaign, the menu and the match talk to each other only inside your computer (`127.0.0.1`). The mod itself never signs in to Battle.net.
- Online matches use the internet, and only while you have a match open or joined. Your PC tells a public service of [n0](https://www.iroh.computer/), who make the connection library iroh, how it can be reached, under a random code made for that match. If no direct connection can be made, the match goes through n0's relays, encrypted so that they can't read it.
- In an online match, the other players' PCs get the name you typed, your race, your internet address and, if you are the host, the map. In a match with friends nothing of this goes to the makers of this mod.
- The ladder is a service of this mod on [Cloudflare](https://www.cloudflare.com/privacypolicy/), which gets your internet address, as with any website, and uses it only to limit how often one connection may ask. It is asked when you open *Ladder*, and while you look for a match or finish one. What it gets:
  - a random number that your PC made up, by which it knows you again. It keeps only a hash of it.
  - the name you typed, your team code if you entered one, and the version of the mod and of StarCraft
  - how each ranked match ended.
- The ladder keeps your name, rating, wins and losses, and when you last played, for up to a year after your last ranked match. **Everyone with this mod can see your name, league, rating, wins and losses.** Choose a name that isn't your own if you don't want to be recognized. What each player reported about a match is deleted after two days. To have your line removed, open an issue at the address below.
- The players a ranked match finds for you are strangers, whose PCs then get what is listed above for online matches.
- To start a match with your own display, sound and mouse settings, it reads StarCraft's settings file in your Documents folder. It leaves out the sections about accounts, chat and matchmaking, and never changes that file.
- The *Donate* button opens PayPal's website in your browser. The mod sends nothing to PayPal and doesn't know whether you donated. PayPal has its own privacy policy.
- On a Mac, the app downloads StarCraft's Windows programs from Blizzard's servers when it first starts and after an update of StarCraft. Blizzard gets your internet address, as with any website, and nothing else is sent along. StarCraft's settings file and replays are in `~/Library/Application Support/Blizzard`.
- On a Mac, *Set up* and *Renew* for HD graphics download Battle.net from Blizzard and open it, and you sign in there yourself. Your password goes to Battle.net's own window, not to the mod. Battle.net keeps you signed in in `~/.sc-smooth-motion/wine`, and Blizzard's privacy policy applies to it. To remove that, delete the folder.
- Your choices and logs are in `%USERPROFILE%\.sc-smooth-motion`, and on a Mac in `~/.sc-smooth-motion`. They stay on your computer. On Windows uninstalling deletes them. On a Mac, delete that folder yourself. After uninstalling the version from the Microsoft Store, delete that folder yourself.
- The menu's window is drawn by WebView2, a part of Windows made by Microsoft, or by Microsoft Edge on PCs without it, with a browser profile of its own. On a Mac it is drawn by WebKit, a part of macOS. StarCraft and Edge have their own privacy policies.

Questions: open an issue at https://github.com/rpradocamargo/better-starcraft-remastered/issues

Last updated: December 29, 2026.
