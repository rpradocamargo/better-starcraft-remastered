// Serves the painter of the loading backgrounds and keeps what it paints.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const here = import.meta.dirname
http.createServer((q, r) => {
  const name = path.basename(new URL(q.url, 'http://x').pathname) || 'paint.html'
  if (q.method === 'POST') {
    const parts = []
    q.on('data', x => parts.push(x)); q.on('end', () => { fs.writeFileSync(path.join(here, name), Buffer.concat(parts)); r.end('kept') })
    return
  }
  const file = path.join(here, name)
  if (!fs.existsSync(file)) { r.statusCode = 404; return r.end() }
  r.setHeader('Cache-Control', 'no-store')
  r.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : name.endsWith('.png') ? 'image/png' : 'text/plain'); r.end(fs.readFileSync(file))
}).listen(47811, '127.0.0.1', () => console.log('ready'))
