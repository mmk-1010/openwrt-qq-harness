// Local clients can ask for a sample only. No caller input goes to the router.
import { createServer, isIPv4 } from 'node:net';
import { chmodSync, lstatSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

function metrics(body) {
  const m = JSON.parse(body);
  if (!Number.isSafeInteger(m?.epoch) || Math.abs(Date.now()/1000 - m.epoch) > 30 ||
      !Number.isSafeInteger(m.uptimeSec) || m.uptimeSec < 0) throw Error('Invalid sample');
  const number = (v, max = 1e10) => Number.isFinite(v) && v >= 0 && v <= max ? v : null;
  const flag = v => typeof v === 'boolean' ? v : null;
  const ip = v => typeof v === 'string' && isIPv4(v) ? v : null;
  return {
    epoch:m.epoch, uptimeSec:m.uptimeSec, cpuPct:number(m.cpuPct,100),
    ramUsedPct:number(m.ramUsedPct,100), overlayUsedPct:number(m.overlayUsedPct,100),
    maxTempC:number(m.maxTempC,150),
    load1_5_15: Array.isArray(m.load1_5_15) && m.load1_5_15.length === 3
      ? m.load1_5_15.map(v => number(v)) : null,
    wanUp:flag(m.wanUp), wanUptimeSec:number(m.wanUptimeSec),
    wanIPv4:ip(m.wanIPv4), lastExternalIPv4:ip(m.lastExternalIPv4),
    downMbps:number(m.downMbps), upMbps:number(m.upMbps),
    openClashEnabled:flag(m.openClashEnabled), clashProcess:flag(m.clashProcess)
  };
}

export function startBroker(path, { waitMs = 22000, timeoutMs = 8500 } = {}) {
  if (lstatSync(path, {throwIfNoEntry:false})?.isSocket()) unlinkSync(path);
  let waiting, batch;
  function match() {
    if (!waiting || !batch || batch.started) return;
    batch.started = true;
    waiting(batch.id);
  }
  function finish(result) {
    clearTimeout(batch.timer);
    for (const client of batch.clients) client.end(JSON.stringify(result) + '\n');
    batch = undefined;
  }
  const listener = createServer(client => {
    client.on('error', () => client.destroy());
    client.on('data', () => client.destroy());
    if (!batch) {
      batch = { id:randomBytes(16).toString('hex'), clients:[], started:false,
        timer:setTimeout(() => finish({error:'unavailable'}), timeoutMs) };
    }
    batch.clients.push(client);
    match();
  });
  listener.maxConnections = 12;
  listener.on('error', err => console.error('Status listener failed: %s', err.code));
  listener.listen(path, () => chmodSync(path, 0o600));
  function handle(route, body, res, done) {
    if (route === '/status/wait') {
      if (waiting) return done(409,'busy');
      const reply = id => {
        clearTimeout(timer);
        if (waiting === reply) waiting = undefined;
        if (!res.destroyed) done(200,id);
      };
      const timer = setTimeout(() => reply('idle'), waitMs);
      res.once('close', () => {
        clearTimeout(timer);
        if (waiting === reply) waiting = undefined;
      });
      waiting = reply;
      match();
      return;
    }
    if (!batch?.started || route !== '/status/' + batch.id) return done(404,'unknown');
    try {
      finish(metrics(body));
      done(200,'ok');
    } catch {
      if (batch) finish({error:'invalid'});
      done(400,'invalid');
    }
  }
  return { handle, listener };
}
