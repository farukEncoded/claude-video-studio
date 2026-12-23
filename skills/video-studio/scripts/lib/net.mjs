// Why an address gave no answer, in words a person can act on. Company networks and Claude's cloud sessions let a
// computer reach only some addresses, and "fetch failed" helps nobody there. The same file in both studios.
import fs from 'node:fs';
import path from 'node:path';
import { IS_WIN, SCRIPTS_DIR, UserError, canUseProxy, proxyOf } from './util.mjs';

/** A session on Anthropic's computers instead of the person's own. */
export const inCloud = (env = process.env) => env.CLAUDE_CODE_REMOTE === 'true';

/** A folder in the repository the session works in: only what is committed there outlives a cloud session. */
export function inRepository(name, from = process.cwd()) {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return path.join(d, name);
    if (path.dirname(d) === d) return path.join(path.resolve(from), name);
  }
}

/** The browser had no room for one more connection, or lost one: this says nothing about the file, so look again. */
export const passing = (text) => /net::ERR_(NO_BUFFER_SPACE|INSUFFICIENT_RESOURCES|ADDRESS_IN_USE|SOCKET_NOT_CONNECTED|NETWORK_CHANGED|EMPTY_RESPONSE|TIMED_OUT|CONNECTION_(RESET|CLOSED|ABORTED|TIMED_OUT))/.test(String(text));

/** What an error says, with the errors behind it. */
function said(e) {
  const out = [];
  for (let x = e, n = 0; x && n < 6; x = x.cause, n++) out.push(typeof x === 'string' ? x : [x.code, x.name, x.message].filter(Boolean).join(' '));
  return out.join(' ');
}
const newerNode = () => (IS_WIN ? `powershell -ExecutionPolicy Bypass -File "${path.join(SCRIPTS_DIR, 'bootstrap.ps1')}"` : `bash "${path.join(SCRIPTS_DIR, 'bootstrap.sh')}"`);

/** { why, fix, blocked } for an address and what fetch or the browser reported. The proxy's own address is never repeated: it may hold a password. */
export function whyNot(url, e, { env = process.env, node = process.versions.node } = {}) {
  let host = String(url); try { host = new URL(url).hostname; } catch { /* a name already */ }
  const t = said(e); const has = (re) => re.test(t); const proxy = Boolean(proxyOf(env)); const again = 'Try again in a minute.';
  if (has(/Proxy response \(407\)|HTTP\/1\.\d 407|ERR_PROXY_AUTH/)) return { why: 'the proxy of this network asks for a name and a password', fix: 'The person adds them to HTTPS_PROXY (http://name:password@address) on their computer, not in the chat.' };
  if (has(/Proxy response \(4\d\d\)|HTTP\/1\.\d 4\d\d|ERR_TUNNEL_CONNECTION_FAILED|tunnel failed, response 4\d\d/)) {
    return {
      blocked: true, why: `the network settings here do not allow ${host}`,
      fix: inCloud(env)
        ? `Offer to propose ${host} for the environment of this session; the person only accepts a card. By hand: menu ⋯ next to the title of this session → Edit environment → Network access → Limited, and ${host} on a line of its own under Allowed domains. It works about a minute later.`
        : `Whoever looks after this network can allow ${host}.`,
    };
  }
  if (proxy && !env.NODE_USE_ENV_PROXY && !canUseProxy(node) && !has(/net::/)) return { why: `this network has a proxy, and this Node.js (${node}) is too old to use one`, fix: `Get a newer Node.js, only for this skill: ${newerNode()}` };
  if (has(/ERR_PROXY/) || (proxy && has(/ECONNREFUSED/))) return { why: 'the proxy of this network does not answer', fix: 'Check HTTPS_PROXY, or remove it if this computer needs none.' };
  if (has(/CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|ERR_CERT_DATE/)) return { why: `the certificate of ${host} has expired, or the clock of this computer is wrong`, fix: 'Check date and time here. If they are right, only the owner of that address can renew it.' };
  if (has(/net::ERR_(CERT|SSL)/)) return { why: `browsers do not trust the secure connection to ${host}`, fix: 'Its owner sets that right at the web host, often with one switch called SSL or HTTPS.' };
  if (has(/SELF_SIGNED|UNABLE_TO_(VERIFY|GET)|CERT_UNTRUSTED/)) return { why: `Node.js does not know the certificate that this network uses for ${host}`, fix: 'Run the command again with the environment variable NODE_USE_SYSTEM_CA=1 (Node.js 22.19 or newer): then it trusts what this computer trusts.' };
  if (has(/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED/)) return { why: `${host} was not found`, fix: 'Check the spelling of the address and the internet connection.' };
  if (has(/ERR_INTERNET_DISCONNECTED|ENETUNREACH|EHOSTUNREACH|ENETDOWN/)) return { why: 'there is no internet connection', fix: 'Check the connection and try again.' };
  if (has(/ERR_FILE_NOT_FOUND/)) return { why: 'the file is not there', fix: 'Check the name.' };
  if (has(/ECONNREFUSED|ERR_CONNECTION_REFUSED/)) return { why: `nothing answers at ${host}`, fix: /^(localhost|127\.|\[?::1)/.test(host) ? 'Start the server on this computer first.' : 'Check the address, or try again later.' };
  if (has(/Timeout|TIMED_?OUT/i)) return { why: `${host} did not answer in time`, fix: again };
  if (has(/ECONNRESET|EPIPE|UND_ERR_SOCKET|terminated|net::ERR_/)) return { why: `the connection to ${host} was cut`, fix: again };
  const last = String(e?.cause?.message || e?.message || e || 'no answer').split('\n')[0].slice(0, 160);
  return { why: last, fix: 'Check the internet connection and try again.' };
}

/** The error for the person: what did not work, why, what helps. `or`: another way out; `list`: where the other addresses of this kind stand, for whoever allows them. */
export function noAnswer(what, url, e, or = '', list = '') {
  const w = whyNot(url, e);
  return new UserError(`${what}: ${w.why}.`, [w.fix, w.blocked && list, or].filter(Boolean).join(' '));
}
