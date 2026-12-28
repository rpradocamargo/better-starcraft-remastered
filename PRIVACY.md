# Privacy policy

Better StarCraft Remastered, called Star Unleashed in the Microsoft Store, collects no personal information.

- It has no telemetry, analytics, crash reports, accounts or ads.
- While the menu is open, it asks GitHub for the latest version of this mod when it starts and every 6 hours. GitHub gets your internet address, as with any website, and nothing about you or your PC is sent along. A new version is downloaded from GitHub by itself. With *Automatic updates* turned off, it is only downloaded when you press *Update*. The version from the Microsoft Store doesn't do this: Windows updates it.
- Against the computer and in the campaign, the menu and the match talk to each other only inside your computer (`127.0.0.1`). The mod never signs in to Battle.net.
- Online matches use the internet, and only while you have a match open or joined. Your PC tells a public service of [n0](https://www.iroh.computer/), who make the connection library iroh, how it can be reached, under a random code made for that match. If no direct connection can be made, the match goes through n0's relays, encrypted so that they can't read it.
- In an online match, the other players' PCs get the name you typed, your race, your internet address and, if you are the host, the map. In a co-op mission your teammate's PC also gets your hero with its level and skills. Nothing of this goes to the makers of this mod.
- When you press *Find opponent* or *Find teammate*, and only until a player is found or you cancel, your PC is connected to this mod's matchmaking service. It runs on [Cloudflare](https://www.cloudflare.com/privacypolicy/), which gets your internet address, as with any website. The service is told the version of the mod and of StarCraft, whether you want an opponent or a teammate, and the difficulty. It passes the random code of the match from one player to the other. It uses your address only to limit how often one connection may search, and keeps no record of you: it only counts the matches made. Your name and hero don't go there. A player it finds for you is a stranger, whose PC then gets what is listed above.
- To start a match with your own display, sound and mouse settings, it reads StarCraft's settings file in your Documents folder. It leaves out the sections about accounts, chat and matchmaking, and never changes that file.
- The *Donate* button opens PayPal's website in your browser. The mod sends nothing to PayPal and doesn't know whether you donated. PayPal has its own privacy policy.
- Your choices and logs are in `%USERPROFILE%\.sc-smooth-motion`. They stay on your computer, and uninstalling deletes them. After uninstalling the version from the Microsoft Store, delete that folder yourself.
- The menu's window is drawn by WebView2, a part of Windows made by Microsoft, or by Microsoft Edge on PCs without it, with a browser profile of its own. StarCraft and Edge have their own privacy policies.

Questions: open an issue at https://github.com/rpradocamargo/better-starcraft-remastered/issues

Last updated: December 27, 2026.
