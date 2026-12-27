import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createOutbox, format } from './outbox.mjs';

test('plain text for QQ, preserve timestamp, newlines and symbols', () => {
  assert.equal(format('路由状态：\n06:00\n\\n\\n 系统运行状态\\nCPU：8%\\n\\n WAN 口信息\\n"ip" & 温度 32℃'),
    '路由状态：\n06:00\n\n系统运行状态\nCPU：8%\n\n WAN 口信息\n"ip" & 温度 32℃');
  assert.equal(format('坏数据'), '');
  assert.equal(format('IP 地址变化\n\n\\n当前 IP：192.0.2.1'), 'IP 地址变化\n\n当前 IP：192.0.2.1');
});

test('concurrent alerts and report, duplicate requests are merged', async () => {
  const send = createOutbox();
  const delivered = [];
  const api = { async sendProactiveMessage(scope, user, text) {
    assert.equal(scope, 'c2c');
    assert.equal(user, 'owner');
    delivered.push(text);
    await delay(5);
    return {id: String(delivered.length)};
  }};
  const messages = ['路由状态', 'IP 地址变化', 'CPU 负载过高！'];
  const push = text => send(api, {user:'owner'}, text);
  await Promise.all([...messages, ...messages].map(push));
  await Promise.all(messages.map(push));
  assert.deepEqual(delivered, messages);
});

test('reject missing id and transport errors, do not cache failures', async () => {
  const send = createOutbox();
  const cfg = {user: 'owner'};
  let attempts = 0;
  const api = { async sendProactiveMessage() {
    if (++attempts === 1) throw Error('timeout');
    if (attempts === 2) return {code: 123};
    return {id: 'ok'};
  }};
  await assert.rejects(send(api, cfg, 'report'), /timeout/);
  await assert.rejects(send(api, cfg, 'report'), {bizCode: 123});
  await send(api, cfg, 'report');
  await send(api, cfg, 'report');
  assert.equal(attempts, 3);
});
