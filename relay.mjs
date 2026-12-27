// C2C only. The router cannot choose recipients or use the bot's other APIs.
import { readFileSync } from 'node:fs';
import { createHash, X509Certificate } from 'node:crypto';
import { createServer } from 'node:https';
import { connect } from 'node:net';
import { createOutbox, format } from './outbox.mjs';
import { startBroker } from './broker.mjs';
import { createRequire } from 'node:module';

const fromHarness = createRequire('/harness/package.json');
const { parse } = fromHarness('yaml');
const { TokenManager, ApiClient, MessageApi } =
  await import('/harness/node_modules/@tencent-connect/qqbot-nodejs/dist/protocol/index.js');
const read = path => readFileSync(path, 'utf8');
const digest = text => createHash('sha256').update(text).digest('hex');

function settings() {
  // Never log YAML parsing errors. They can include the secret.
  try {
    const entries = parse(read('/harness/cordis.patch.yml')).filter(row => row.id === 'im-qqbot');
    if (entries.length !== 1 || entries[0].disabled) throw Error();
    const { appId, appSecret, access } = entries[0].config;
    const users = access.c2cAllow;
    if (access.c2cMode !== 'allowlist' || !Array.isArray(users) || users.length !== 1 ||
        !/^[a-f0-9]{32}$/i.test(users[0]) || !/^\d+$/.test(appId) ||
        typeof appSecret !== 'string' || !appSecret) throw Error();
    return { appId: String(appId), clientSecret: appSecret, user: users[0],
             pin: digest(appId + '/' + users[0]) };
  } catch { throw Error('Invalid QQ bot configuration or C2C allowlist'); }
}

if (process.argv[2] === '--pin') {
  console.log(settings().pin);
  process.exit(0);
}
const pin = read('/tls/recipient.sha256').trim();
function recipient() {
  const cfg = settings();
  if (cfg.pin !== pin) throw Error('Bot or recipient changed');
  return cfg;
}
recipient();
const client = read('/tls/router.crt');
const clientFingerprint = new X509Certificate(client).fingerprint256;
const serverCert = read('/tls/server.crt');
if (process.argv[2] === '--check') {
  for (const pem of [client, serverCert]) {
    if (Date.parse(new X509Certificate(pem).validTo) <= Date.now()) process.exit(1);
  }
  connect(8443, '127.0.0.1').on('connect', () => process.exit(0))
    .on('error', () => process.exit(1));
} else {
  let lastSecret, api, tokens;
  function init(cfg) {
    if (lastSecret !== cfg.clientSecret) {
      tokens = new TokenManager();
      api = new MessageApi(new ApiClient({ defaultTimeoutMs: 15000 }), tokens, { markdownSupport: false });
      lastSecret = cfg.clientSecret;
    }
  }
  const deliver = createOutbox();
  let broker;
  try {
    broker = startBroker('/status/query.sock');
  } catch (error) {
    console.error('Status socket unavailable: %s', error.code);
  }
  const server = createServer({
    cert: serverCert, key: read('/tls/server.key'), ca: client,
    requestCert: true, rejectUnauthorized: true, minVersion: 'TLSv1.2',
    requestTimeout: 10000, headersTimeout: 5000, maxHeaderSize: 4096
  }, async (req, res) => {
    const done = (status, message) => {
      res.writeHead(status, { 'Content-Type': 'text/plain', Connection: 'close' });
      res.end(message);
    };
    if (!req.socket.authorized || req.socket.getPeerCertificate().fingerprint256 !== clientFingerprint ||
        req.socket.remoteAddress !== '192.0.2.1') return done(403, 'forbidden');
    const statusRequest = req.url.startsWith('/status/');
    if (req.method !== 'POST' || (!statusRequest && !['/check','/send'].includes(req.url)))
      return done(404, 'unknown');
    let stage = 'body';
    try {
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 16384) return done(413, 'size');
        parts.push(part);
      }
      if (statusRequest) {
        if (!broker?.listener.listening) return done(503, 'disabled');
        return broker.handle(req.url, Buffer.concat(parts).toString('utf8'), res, done);
      }
      stage = 'config';
      const cfg = recipient();
      init(cfg);
      if (req.url === '/check') {
        stage = 'auth';
        await tokens.getAccessToken(cfg.appId, cfg.clientSecret);
        return done(200, 'ok');
      }
      const text = format(Buffer.concat(parts).toString('utf8'));
      if (!text || text.includes('\0')) return done(400, 'format');
      stage = 'send';
      await deliver(api, cfg, text);
      done(200, 'ok');
    } catch (error) {
      const status = Number(error.httpStatus) || 0;
      const code = Number(error.bizCode) || 0;
      console.error('%s QQ %s failed HTTP=%d code=%d', new Date().toISOString(), stage, status, code);
      done(502, stage + ' ' + status + ' ' + code);
    }
  });
  server.on('connection', socket => {
    if (!['192.0.2.1', '127.0.0.1'].includes(socket.remoteAddress)) socket.destroy();
    else socket.setTimeout(35000, () => socket.destroy());
  });
  server.maxConnections = 12;
  server.listen(8443, '0.0.0.0', () => console.info('Router QQ relay ready'));
}
