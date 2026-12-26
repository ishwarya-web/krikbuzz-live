// BASE_URL=https://your-app node --test backend/test/contract.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
const BASE = process.env.BASE_URL || 'http://localhost:4000';
let token;
const call = (path, body) => fetch(BASE + path, body && {
  method: 'POST', body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
});

test('health, signup, roles', async () => {
  assert.equal((await (await call('/api/health')).json()).status, 'ok');
  const r = await call('/api/auth/signup', { email: `t${Date.now()}@x.io`, password: 'secret123', name: 'T' });
  assert.equal(r.status, 201);
  token = (await r.json()).token;
  assert.equal((await call('/api/matches/demo/simulate', {})).status, 403);
});
test('rate limit: sixth message is 429', async () => {
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await call('/api/matches/demo/chat', { text: 'go india' })).status);
  assert.equal(codes[5], 429);
});
test('50 clients get integer-seq balls in order', { timeout: 30000 }, async () => {
  const url = BASE.replace(/^http/, 'ws') + '/ws?matchId=demo';
  await Promise.all(Array.from({ length: 50 }, () => new Promise((done, fail) => {
    const ws = new WebSocket(url);
    const seqs = [];
    ws.onerror = () => fail(new Error('socket error'));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type !== 'ball') return;
      seqs.push(m.seq);
      if (seqs.length === 3) {
        ws.close();
        seqs.every((s, i) => Number.isInteger(s) && (!i || s === seqs[i - 1] + 1)) ? done() : fail(new Error(`gap ${seqs}`));
      }
    };
  })));
});
