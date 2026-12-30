# The game module and the relay

`0001-smooth-motion-and-offline-tweaks.patch` holds every change to [ShieldBattery](https://github.com/ShieldBattery/ShieldBattery)'s game module, for its commit `eceefc27990d3374a1f410ac4489ead91a9e5465`.

```
git clone https://github.com/ShieldBattery/ShieldBattery.git
cd ShieldBattery
git checkout eceefc27990d3374a1f410ac4489ead91a9e5465
git apply --binary <this folder>/0001-smooth-motion-and-offline-tweaks.patch
cd game
cargo test --locked --target x86_64-pc-windows-msvc --lib
cargo test --locked --target x86_64-pc-windows-msvc -p smooth-motion
cargo build --release --locked --target x86_64-pc-windows-msvc
```

Where things are, in `game/src/bw_scr`:

| File | What it does |
| --- | --- |
| `sprite_motion.rs`, and the crate `game/smooth-motion` | Works out where to draw everything between StarCraft's steps. The simulation is untouched |
| `offline_tweaks.rs` and its folder | Selection, buildings, orders in a queue, costs, spells, keys, response, test mode |
| `picture_motion.rs`, and `smooth-motion/src/pictures.rs` | Makes the pictures in between, from the ones the game loads |
| `lights.rs` | The light that shots, spells, pylons and more cast |
| `counters.rs`, `draw_overlay/tweaks_hud.rs` | The console's black panel, the time, actions a minute and control groups |
| `offline_tweaks/self_test.rs` | Matches that play themselves to test all of this, in debug builds |

Changes to the rules run only when a match has nobody else in it and isn't a replay. Please keep that limit: with other people they would put the players' games out of step. With others, only what turns into StarCraft's own commands is on, and one change to the rules: fast turning, shorter ways and stepping aside. Those give the same result on every player's computer. A way depends only on what was asked, is used exactly 8 steps later, and what movement remembers is saved and restored with the rollback snapshots.

## The relay for online matches

`0002-relay-without-cloud.patch` is for [rally-point2](https://github.com/ShieldBattery/rally-point2), ShieldBattery's network programs, at commit `39d4af51dd602c98b7abcadf89c27cf3206b80dd`. It leaves out what only a cloud server needs. `installer/build.ps1` builds its relay and coordinator, and `link`.
