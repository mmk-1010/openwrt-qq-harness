import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { EventEmitter, once } from 'node:events';
import { connect } from 'node:net';
import { startBroker } from './broker.mjs';

test('fresh on-demand samples, no untrusted fields, timeouts fail closed', async t => {
  const path = '/tmp/check-' + process.pid + '.sock';
  const broker = startBroker(path, {waitMs: 180, timeoutMs: 350});
  t.after(() => broker.listener.close());
  await once(broker.listener, 'listening');
  const post = (route, body) => new Promise(resolve =>
    broker.handle('/status/' + route, JSON.stringify(body), new EventEmitter(), (code, result) => resolve({code,result})));
  const query = () => new Promise((resolve,reject) => {
    const socket = connect(path);
    let data = '';
    socket.on('data', part => data+=part);
    socket.on('error',reject);
    socket.on('end', () => resolve(JSON.parse(data)));
  });
  const reading = {epoch: Math.floor(Date.now()/1000), uptimeSec: 9, wanUp: false,
    cpuPct: 6, wanIPv4: 'untrusted', extraneous: 'untrusted', clashProcess: true};
  const poll = post('wait');
  const client = query();
  const id = (await poll).result;
  assert.match(id,/^[a-f0-9]{32}$/);
  assert.equal((await post('wrong', reading)).code,404);
  assert.equal((await post(id,reading)).code,200);
  const result = await client;
  assert.equal(result.cpuPct,6);
  assert.equal(result.wanUp,false);
  assert.equal(result.wanIPv4,null);
  assert.equal(result.extraneous,undefined);
  assert.equal((await post(id,reading)).code,404);
  const late = query();
  const ticket = await post('wait');
  assert.equal((await post(ticket.result,{...reading,epoch:1})).code,400);
  assert.equal((await late).error,'invalid');
  assert.equal((await post('wait')).result,'idle');
  assert.equal((await query()).error,'unavailable');
});
