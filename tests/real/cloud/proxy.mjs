// The way out of the stand-in for a cloud session: a small proxy that lets through only the addresses in a list.
// Usage: node cloud-proxy.mjs <list> [port]    It prints every address once, as "through" or "blocked".
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';

const allowed = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
const may = (host) => allowed.some((a) => (a.startsWith('*.') ? host.endsWith(a.slice(1)) : host === a));
const seen = new Set();
function look(host) {
  const yes = may(host); const line = `${yes ? 'through' : 'blocked'} ${host}`;
  if (!seen.has(line)) { seen.add(line); console.log(line); }
  return yes;
}

const server = http.createServer((req, res) => {      // plain http, as apt uses it
  let u; try { u = new URL(req.url); } catch { return res.writeHead(400).end(); }
  if (!look(u.hostname)) return res.writeHead(403, { 'content-type': 'text/plain' }).end('Host not in allowlist');
  const out = http.request({ host: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  out.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); }); req.pipe(out);
});
server.on('connect', (req, socket, head) => {         // https
  const [host, port] = req.url.split(':'); socket.on('error', () => {});
  if (!look(host)) return socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  const up = net.connect(Number(port) || 443, host, () => { socket.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) up.write(head); up.pipe(socket); socket.pipe(up); });
  up.on('error', () => socket.destroy()); socket.on('close', () => up.destroy());
});
server.listen(Number(process.argv[3]) || 3128, () => console.log('proxy is ready'));
