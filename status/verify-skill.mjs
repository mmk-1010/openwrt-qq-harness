import { FileSystemSkillProvider } from '@deepseek-ai/dsh-skill-filesystem';
import { Context } from '@deepseek-ai/cordis';
import assert from 'node:assert/strict';
const provider = new FileSystemSkillProvider(new Context(), {
  signal: new AbortController().signal, invalidate() {}
}, {watch:false});
try {
  for (const cwd of ['/data/dsh/home/.dsh-qqbot/workspace','/data/dsh/home/dsh']) {
    const results = await provider.list({cwd});
    const skill = (results.candidates ?? results).find(row => row.name === 'router-status');
    assert.ok(skill);
    const def = await provider.get(skill,{cwd});
    assert.ok(def.invocation.modelInvocable && def.invocation.userInvocable);
    assert.ok(def.content.includes('query.mjs') && def.description.includes('路由器'));
    console.log({cwd, skill:def.name, source:def.source,...def.invocation});
  }
} finally { await provider.dispose(); }
