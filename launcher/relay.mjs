// The relay of an online match, which runs on the host's own PC and only listens there. The other
// players reach it through the tunnel (see online.mjs).
import { spawn } from 'node:child_process'
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import dgram from 'node:dgram'
import net from 'node:net'

const PKCS8_V1 = Buffer.from('302e020100300506032b657004220420', 'hex')
const PKCS8_V2 = Buffer.from('3053020101300506032b657004220420', 'hex')
const PKCS8_V2_PUBLIC = Buffer.from('a123032100', 'hex')
const TENANT = 'better-starcraft'
const KID = 'match'

function keyFromSeed(seed) {
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_V1, seed]), format: 'der', type: 'pkcs8' })
  const open = createPublicKey(key).export({ type: 'spki', format: 'der' }).subarray(-32)
  return { key, seed, open: Buffer.from(open) }
}

/** A player's key for one match, in the forms the relay and the game take. */
export function playerKey() {
  const { privateKey } = generateKeyPairSync('ed25519')
  const seed = Buffer.from(privateKey.export({ type: 'pkcs8', format: 'der' }).subarray(-32))
  const { open } = keyFromSeed(seed)
  return {
    publicKey: open.toString('base64'),
    privateKey: Buffer.concat([PKCS8_V2, seed, PKCS8_V2_PUBLIC, open]).toString('base64'),
  }
}

const freeTcp = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject)
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})
const freeUdp = () => new Promise((resolve, reject) => {
  const s = dgram.createSocket('udp4').once('error', reject)
  s.bind(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Starts the two programs a match needs: the coordinator, which lets the players of a match in, and
 * the relay, which passes on what they do.
 */
export async function startRelay({ coordinator, relay, log = () => {} }) {
  const tenant = keyFromSeed(randomBytes(32))
  const client = keyFromSeed(randomBytes(32))
  const secret = randomBytes(24).toString('hex')
  const [httpPort, port] = [await freeTcp(), await freeUdp()]
  const base = `http://127.0.0.1:${httpPort}`
  const children = []
  const run = (exe, name, env) => {
    // The keys go through the environment, which other users of the PC can't read, unlike arguments.
    const child = spawn(exe, [], {
      env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    for (const out of [child.stdout, child.stderr]) out.on('data', x => log(name, String(x)))
    child.on('error', err => log(name, err.message))
    children.push(child)
    return child
  }
  const stop = () => { for (const x of children) x.kill() }
  run(coordinator, 'coordinator', {
    COORDINATOR_LISTEN: `127.0.0.1:${httpPort}`,
    COORDINATOR_BOOTSTRAP_SECRET: secret,
    COORDINATOR_DEV_TENANT: 'true',
    COORDINATOR_TENANT: TENANT,
    COORDINATOR_KID: KID,
    COORDINATOR_TENANT_KEY: Buffer.concat([PKCS8_V2, tenant.seed, PKCS8_V2_PUBLIC, tenant.open]).toString('hex'),
    COORDINATOR_DEV_TENANT_CLIENT_KEY: client.seed.toString('hex'),
  })
  run(relay, 'relay', {
    RELAY_LISTEN: `127.0.0.1:${port}`,
    RELAY_ADVERTISE_ADDR: `127.0.0.1:${port}`,
    RELAY_ID: '1',
    RELAY_COORDINATOR_URL: base,
    RELAY_COORDINATOR_SECRET: secret,
    RELAY_TENANT: TENANT,
    RELAY_KID: KID,
    RELAY_TENANT_PUBKEY: tenant.open.toString('hex'),
  })

  /** `players`: each a slot (0 is the host's) and a public key. */
  async function createSession({ gameId, seed, players }) {
    const path = '/session/create'
    const body = JSON.stringify({
      tenant: TENANT,
      external_id: gameId,
      lobby_policy: {
        allowed: [{
          slot: 0,
          payload: [0x48, ...[0, 8, 16, 24].map(x => (seed >>> x) & 0xff), ...Array(8).fill(8)],
        }],
      },
      players: players.map(x => ({
        slot: x.slot,
        client_pubkey: [...Buffer.from(x.publicKey, 'base64')],
        external_ref: String(x.slot),
        observer: false,
      })),
    })
    let last = 'no answer'
    for (let i = 0; i < 60; i++) {
      const at = String(Math.floor(Date.now() / 1000))
      const message = Buffer.from(`rp2-request-v1:${at}:POST:${path}:${body}`)
      try {
        const answer = await fetch(base + path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-rp2-timestamp': at,
            'x-rp2-signature': sign(null, message, client.key).toString('hex'),
          },
          body,
        })
        const text = await answer.text()
        if (answer.status === 200) {
          const x = JSON.parse(text)
          return {
            relay: {
              relayId: x.home_relay.relay_id,
              serverName: 'localhost',
              cert: Buffer.from(x.home_relay.cert_der).toString('base64'),
            },
            tokens: new Map(x.tokens.map(y => [y.slot, Buffer.from(y.token).toString('base64')])),
            bufferTurns: x.bounds.min,
          }
        }
        last = `${answer.status} ${text}`
      } catch (err) {
        last = err.message
      }
      await wait(500)
    }
    throw new Error(`The relay didn't open the match: ${last}`)
  }
  return { port, createSession, stop }
}
