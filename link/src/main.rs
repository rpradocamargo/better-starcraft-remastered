//! Joins the PCs of an online match without anything to set up in a router. Each PC makes a
//! connection of its own to the others with iroh, which gets through routers by itself, and passes
//! on what the game sends to the relay on the host's PC. What the players' launchers tell each
//! other goes along.
//!
//! `host <port of the relay>` or `join <who> <folder for the map>`. It is spoken to in lines:
//!
//! in:  `to <guest> <text>`, `file <guest> <path>`, `drop <guest>`
//! out: `id <who>`, `port <port>`, `joined <guest>`, `from <guest> <text>`, `file <path>`,
//!      `path <guest> <direct|relayed> <milliseconds>`, `left <guest>`, `error <text>`

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use anyhow::{Context, Result, anyhow, bail};
use bytes::Bytes;
use iroh::endpoint::{Connection, presets};
use iroh::{Endpoint, EndpointId};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::net::UdpSocket;
use tokio::sync::mpsc;

const ALPN: &[u8] = b"better-starcraft/1";
/// The host and seven others.
const MOST_GUESTS: usize = 7;
const LONGEST_LINE: usize = 64 * 1024;
const LARGEST_MAP: u64 = 64 * 1024 * 1024;
/// The sockets of its own a guest's game may use, one after the other.
const MOST_SOCKETS: usize = 16;
const LARGEST_PACKET: usize = 2048;
/// Socket, number of the packet, part and count of parts.
const HEAD: usize = 5;

fn say(text: &str) {
    use std::io::Write;
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{text}");
    let _ = out.flush();
}

/// A packet in as many datagrams as it takes: it can be larger than one of the connection's.
fn split(packet: &[u8], socket: u8, number: u16, largest: usize) -> Vec<Bytes> {
    let room = largest.saturating_sub(HEAD).max(1);
    let count = packet.len().div_ceil(room).max(1);
    let [a, b] = number.to_le_bytes();
    (0..count)
        .map(|i| {
            let part = &packet[(i * room).min(packet.len())..((i + 1) * room).min(packet.len())];
            let mut out = vec![socket, a, b, i as u8, count as u8];
            out.extend_from_slice(part);
            out.into()
        })
        .collect()
}

/// Puts packets together again. Those that miss a part are lost, as they may be on any network.
#[derive(Default)]
struct Joiner {
    parts: HashMap<(u8, u16), Vec<Option<Bytes>>>,
}

impl Joiner {
    fn take(&mut self, datagram: Bytes) -> Option<(u8, Bytes)> {
        let [socket, a, b, part, count] = *datagram.first_chunk::<HEAD>()?;
        let rest = datagram.slice(HEAD..);
        if count == 1 && part == 0 {
            return Some((socket, rest));
        }
        if count == 0 || part >= count || usize::from(count) > LARGEST_PACKET {
            return None;
        }
        if self.parts.len() > 64 {
            self.parts.clear();
        }
        let key = (socket, u16::from_le_bytes([a, b]));
        let parts = self
            .parts
            .entry(key)
            .or_insert_with(|| vec![None; count.into()]);
        *parts.get_mut(usize::from(part))? = Some(rest);
        if parts.iter().any(Option::is_none) {
            return None;
        }
        let whole = self.parts.remove(&key)?.into_iter().flatten().flatten();
        Some((socket, whole.collect::<Vec<u8>>().into()))
    }
}

struct Sender {
    connection: Connection,
    number: std::sync::atomic::AtomicU16,
}

impl Sender {
    fn new(connection: Connection) -> Arc<Sender> {
        Arc::new(Sender {
            connection,
            number: Default::default(),
        })
    }

    fn send(&self, socket: u8, packet: &[u8]) {
        let Some(largest) = self.connection.max_datagram_size() else {
            return;
        };
        let number = self
            .number
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        for part in split(packet, socket, number, largest) {
            // What can't be sent now is lost, and what sent it notices.
            let _ = self.connection.send_datagram(part);
        }
    }
}

/// The host's end of one guest: a socket to the relay for each of the guest's.
async fn carry_for_guest(connection: Connection, relay: SocketAddr) -> Result<()> {
    let sender = Sender::new(connection.clone());
    let mut sockets: HashMap<u8, Arc<UdpSocket>> = HashMap::new();
    let mut joiner = Joiner::default();
    let mut tasks = tokio::task::JoinSet::new();
    loop {
        let datagram = connection.read_datagram().await?;
        let Some((number, packet)) = joiner.take(datagram) else {
            continue;
        };
        if !sockets.contains_key(&number) {
            if sockets.len() >= MOST_SOCKETS {
                continue;
            }
            let socket = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
            socket.connect(relay).await?;
            sockets.insert(number, socket.clone());
            let sender = sender.clone();
            tasks.spawn(async move {
                let mut packet = [0; LARGEST_PACKET];
                loop {
                    match socket.recv(&mut packet).await {
                        Ok(len) => sender.send(number, &packet[..len]),
                        // Windows says so when nothing listened to the packet before.
                        Err(_) => tokio::time::sleep(Duration::from_millis(20)).await,
                    }
                }
            });
        }
        let _ = sockets[&number].send(&packet).await;
    }
}

/// The guest's end: a port of this PC that stands for the relay.
async fn carry_for_game(connection: Connection, socket: Arc<UdpSocket>) -> Result<()> {
    let games: Arc<Mutex<Vec<SocketAddr>>> = Default::default();
    let sender = Sender::new(connection.clone());
    let out = {
        let (socket, games) = (socket.clone(), games.clone());
        async move {
            let mut packet = [0; LARGEST_PACKET];
            loop {
                let Ok((len, from)) = socket.recv_from(&mut packet).await else {
                    tokio::time::sleep(Duration::from_millis(20)).await;
                    continue;
                };
                let number = {
                    let mut games = games.lock().unwrap();
                    match games.iter().position(|x| *x == from) {
                        Some(i) => i,
                        None if games.len() < MOST_SOCKETS => {
                            games.push(from);
                            games.len() - 1
                        }
                        None => continue,
                    }
                };
                sender.send(number as u8, &packet[..len]);
            }
        }
    };
    let back = async move {
        let mut joiner = Joiner::default();
        loop {
            let datagram = connection.read_datagram().await?;
            let Some((number, packet)) = joiner.take(datagram) else {
                continue;
            };
            let to = games.lock().unwrap().get(usize::from(number)).copied();
            if let Some(to) = to {
                let _ = socket.send_to(&packet, to).await;
            }
        }
    };
    tokio::select! {
        x = out => x,
        x = back => x,
    }
}

enum Order {
    Text(String),
    File(PathBuf),
    Drop,
}

/// Passes lines on between the launchers, and the map to the guest.
async fn talk(
    connection: Connection,
    guest: usize,
    mut orders: mpsc::UnboundedReceiver<Order>,
    maps: Option<PathBuf>,
) -> Result<()> {
    let is_host = maps.is_none();
    let (mut send, recv) = match is_host {
        true => connection.open_bi().await?,
        false => connection.accept_bi().await?,
    };
    if is_host {
        // A stream only shows up at the other end once something is sent.
        send.write_all(b"\n").await?;
    }
    let read = async {
        let mut lines = BufReader::new(recv);
        loop {
            let mut line = Vec::new();
            let mut limited = (&mut lines).take(LONGEST_LINE as u64);
            if limited.read_until(b'\n', &mut line).await? == 0 {
                bail!("closed");
            }
            if line.last() != Some(&b'\n') {
                bail!("a line that is too long");
            }
            let text = String::from_utf8_lossy(&line);
            if !text.trim().is_empty() {
                say(&format!("from {guest} {}", text.trim()));
            }
        }
    };
    let write = async {
        while let Some(order) = orders.recv().await {
            match order {
                Order::Text(text) => send.write_all(format!("{text}\n").as_bytes()).await?,
                Order::File(path) => {
                    let mut file = tokio::fs::File::open(&path).await?;
                    let mut stream = connection.open_uni().await?;
                    tokio::spawn(async move {
                        let _ = tokio::io::copy(&mut file, &mut stream).await;
                        let _ = stream.finish();
                        let _ = stream.stopped().await;
                    });
                }
                Order::Drop => bail!("dropped"),
            }
        }
        std::future::pending::<Result<()>>().await
    };
    let files = async {
        let Some(maps) = &maps else {
            return std::future::pending::<Result<()>>().await;
        };
        for i in 0.. {
            let stream = connection.accept_uni().await?;
            let path = maps.join(format!("received-{i}.part"));
            let mut file = tokio::fs::File::create(&path).await?;
            let mut stream = stream.take(LARGEST_MAP);
            tokio::io::copy(&mut stream, &mut file).await?;
            file.sync_all().await?;
            say(&format!("file {}", path.display()));
        }
        Ok(())
    };
    tokio::select! {
        x = read => x,
        x = write => x,
        x = files => x,
    }
}

/// Tells how the guest is reached whenever that changes.
async fn watch(connection: Connection, guest: usize) -> Result<()> {
    let mut last = String::new();
    loop {
        let path = connection
            .paths()
            .iter()
            .find(|x| x.is_selected())
            .map(|x| (x.is_relay(), x.rtt()));
        if let Some((relayed, time)) = path {
            let kind = if relayed { "relayed" } else { "direct" };
            // To the nearest five, so that it isn't said over and over.
            let time = (time.as_millis() as u64).div_ceil(5) * 5;
            let now = format!("path {guest} {kind} {time}");
            if now != last {
                say(&now);
                last = now;
            }
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

type Guests = Arc<Mutex<HashMap<usize, mpsc::UnboundedSender<Order>>>>;

/// Carries out what the launcher says, until it is gone.
async fn listen_to_launcher(guests: Guests) -> Result<()> {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Some(line) = lines.next_line().await? {
        let mut words = line.splitn(3, ' ');
        let (Some(what), Some(guest)) = (words.next(), words.next().and_then(|x| x.parse().ok()))
        else {
            continue;
        };
        let rest = words.next().unwrap_or_default().to_owned();
        let order = match what {
            "to" => Order::Text(rest),
            "file" => Order::File(rest.into()),
            "drop" => Order::Drop,
            _ => continue,
        };
        if let Some(guest) = guests.lock().unwrap().get(&guest) {
            let _ = guest.send(order);
        }
    }
    Ok(())
}

async fn host(endpoint: Endpoint, relay: SocketAddr, guests: Guests) -> Result<()> {
    let mut number = 0;
    while let Some(incoming) = endpoint.accept().await {
        if guests.lock().unwrap().len() >= MOST_GUESTS {
            incoming.refuse();
            continue;
        }
        number += 1;
        let guest = number;
        let guests = guests.clone();
        tokio::spawn(async move {
            let Ok(Ok(connection)) =
                tokio::time::timeout(Duration::from_secs(20), incoming.into_future()).await
            else {
                return;
            };
            let (orders, received) = mpsc::unbounded_channel();
            guests.lock().unwrap().insert(guest, orders);
            say(&format!("joined {guest}"));
            let _ = tokio::select! {
                x = carry_for_guest(connection.clone(), relay) => x,
                x = talk(connection.clone(), guest, received, None) => x,
                x = watch(connection.clone(), guest) => x,
            };
            connection.close(0u32.into(), b"over");
            guests.lock().unwrap().remove(&guest);
            say(&format!("left {guest}"));
        });
    }
    Ok(())
}

async fn join(endpoint: Endpoint, who: EndpointId, maps: PathBuf, guests: Guests) -> Result<()> {
    tokio::fs::create_dir_all(&maps).await?;
    let connecting = endpoint.connect(who, ALPN);
    let connection = tokio::time::timeout(Duration::from_secs(40), connecting)
        .await
        .map_err(|_| anyhow!("no answer"))??;
    let socket = Arc::new(UdpSocket::bind("127.0.0.1:0").await?);
    say(&format!("port {}", socket.local_addr()?.port()));
    let (orders, received) = mpsc::unbounded_channel();
    guests.lock().unwrap().insert(0, orders);
    say("joined 0");
    let _ = tokio::select! {
        x = carry_for_game(connection.clone(), socket) => x,
        x = talk(connection.clone(), 0, received, Some(maps)) => x,
        x = watch(connection.clone(), 0) => x,
    };
    connection.close(0u32.into(), b"over");
    say("left 0");
    Ok(())
}

async fn run() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let guests = Guests::default();
    let launcher = listen_to_launcher(guests.clone());
    let endpoint = Endpoint::builder(presets::N0)
        .alpns(vec![ALPN.to_vec()])
        .bind()
        .await?;
    let work = async {
        match args[..] {
            ["host", port] => {
                let relay = SocketAddr::from(([127, 0, 0, 1], port.parse::<u16>()?));
                tokio::time::timeout(Duration::from_secs(30), endpoint.online())
                    .await
                    .map_err(|_| anyhow!("no connection to the internet"))?;
                say(&format!("id {}", endpoint.id()));
                host(endpoint.clone(), relay, guests).await
            }
            ["join", who, maps] => {
                let who = who.parse().context("not a code")?;
                join(endpoint.clone(), who, maps.into(), guests).await
            }
            _ => bail!("host <port> or join <who> <folder>"),
        }
    };
    let result = tokio::select! {
        x = launcher => x,
        x = work => x,
    };
    let _ = tokio::time::timeout(Duration::from_secs(3), endpoint.close()).await;
    result
}

#[tokio::main]
async fn main() {
    if let Err(err) = run().await {
        say(&format!("error {err:#}"));
        std::process::exit(1);
    }
    // Reading from a pipe that stays open would keep the program from ending.
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packets_come_out_as_they_went_in() {
        let packet: Vec<u8> = (0..1500u32).map(|x| x as u8).collect();
        for largest in [6, 100, 1200, 1500, 1505, 4000] {
            let mut joiner = Joiner::default();
            // The parts may come in any order.
            let parts = split(&packet[..packet.len().min((largest - HEAD) * 255)], 3, 7, largest);
            let mut whole = None;
            for part in parts.into_iter().rev() {
                assert!(part.len() <= largest);
                whole = whole.or(joiner.take(part));
            }
            let (socket, whole) = whole.unwrap();
            assert_eq!(socket, 3);
            assert_eq!(whole[..], packet[..whole.len()]);
        }
    }

    #[test]
    fn nonsense_is_ignored() {
        let mut joiner = Joiner::default();
        for x in [&[][..], &[1, 2], &[0, 0, 0, 5, 2, 9], &[0, 0, 0, 0, 0]] {
            assert!(joiner.take(Bytes::copy_from_slice(x)).is_none());
        }
        assert_eq!(split(&[], 0, 0, 1200).len(), 1);
    }
}
