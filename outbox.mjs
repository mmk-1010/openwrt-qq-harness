import { createHash } from 'node:crypto';

export function format(raw) {
  const [title, time, ...body] = raw.split('\n');
  if (!title?.trim() || !body.length) return '';
  const content = body.join('\n').replaceAll('\\n', '\n').replaceAll('\\t', '  ').trim();
  const heading = [title.trim(), time.trim()].filter(Boolean).join('\n');
  return content ? heading + '\n\n' + content : heading;
}

export function createOutbox() {
  const pending = new Map();
  const sent = new Map();
  // Allow the scheduled report and an independent alert to arrive together.
  // For identical payloads, share the same in-flight result.
  async function deliver(api, cfg, text) {
    const key = createHash('sha256').update(text).digest('hex');
    for (const [id, until] of sent) if (Date.now() > until) sent.delete(id);
    if (sent.has(key)) return;
    if (pending.has(key)) return pending.get(key);
    const job = api.sendProactiveMessage('c2c', cfg.user, text, cfg).then(result => {
      if (!result?.id) {
        const error = Error('No message ID');
        error.bizCode = Number(result?.code || result?.err_code) || 0;
        throw error;
      }
      sent.set(key, Date.now() + 120000);
      console.info('%s QQ accepted, chars=%d', new Date().toISOString(), text.length);
    }).finally(() => pending.delete(key));
    pending.set(key, job);
    return job;
  }
  return deliver;
}
