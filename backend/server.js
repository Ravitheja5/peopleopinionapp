import crypto from 'node:crypto';
import http from 'node:http';
const E = process.env, FREE = 2; // only the first friend's first 2 answers;
const rand = n => crypto.randomBytes(n).toString('base64url');

async function db(path, method = 'GET', body) {
  const r = await fetch(`${E.SUPABASE_URL}/rest/v1/${path}`, { method,
    headers: { apikey: E.SUPABASE_KEY, Authorization: `Bearer ${E.SUPABASE_KEY}`,
      'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
const unlock = id => db(`pages?id=eq.${id}`, 'PATCH', { unlocked: true });
const clean = (s, n) => String(s ?? '').trim().slice(0, n);

async function handler(req, res) {
  const out = (d, s = 200) => res.status(s).json(d);
  try {
    if (req.method !== 'POST') return out({ error: 'POST only' }, 405);
    const b = req.body || {};
    if (b.action === 'create') {
      const name = clean(b.name, 40);
      const questions = (b.questions || []).slice(0, 8).map(q => clean(q, 150)).filter(Boolean);
      if (!name || !questions.length) return out({ error: 'Add your name and at least one question.' }, 400);
      const id = rand(6), key = rand(18);
      await db('pages', 'POST', { id, owner_key: key, name, questions });
      return out({ id, key });
    }
    const admin = () => E.ADMIN_KEY && b.admin === E.ADMIN_KEY;
    if (b.action === 'admin_list') {
      if (!admin()) return out({ error: 'Wrong admin key.' }, 403);
      return out(await db('pages?select=id,name,created_at,unlocked,claim,owner_key,answers(count)&order=created_at.desc&limit=500'));
    }
    const id = clean(b.id, 20);
    if (!/^[\w-]+$/.test(id)) return out({ error: 'Page not found.' }, 404);
    const [p] = await db(`pages?id=eq.${id}`);
    if (!p) return out({ error: 'Page not found.' }, 404);
    if (b.action === 'get') return out({ name: p.name, questions: p.questions });
    if (b.action === 'answer') {
      const a = p.questions.map((_, i) => clean(b.answers?.[i], 500));
      const who = clean(b.who, 30);
      if (!who) return out({ error: 'Enter your name or nickname.' }, 400);
      if (!a.some(Boolean)) return out({ error: 'Answer at least one question.' }, 400);
      await db('answers', 'POST', { page_id: id, answers: [...a, who] });
      return out({ ok: true });
    }
    if (b.action === 'admin_unlock') {
      if (!E.ADMIN_KEY || b.admin !== E.ADMIN_KEY) return out({ error: 'Wrong admin key.' }, 403);
      await unlock(id); return out({ ok: true, name: p.name });
    }
    if (b.action === 'admin_lock') {
      if (!admin()) return out({ error: 'Wrong admin key.' }, 403);
      await db(`pages?id=eq.${id}`, 'PATCH', { unlocked: false }); return out({ ok: true });
    }
    if (b.key !== p.owner_key) return out({ error: 'This owner link is not valid.' }, 403);
    if (b.action === 'delete') { await db(`pages?id=eq.${id}`, 'DELETE'); return out({ ok: true }); }
    if (b.action === 'claim') {
      const phone = clean(b.phone, 60);
      if (phone.length < 8) return out({ error: 'Enter the phone or email you used to pay.' }, 400);
      await db(`pages?id=eq.${id}`, 'PATCH', { claim: phone }); return out({ ok: true });
    }
    if (b.action === 'results') {
      const all = await db(`answers?page_id=eq.${id}&order=id.asc`);
      const k = p.questions.length, names = all.map(x => x.answers[k] || 'Friend');
      let shown = all.map(x => x.answers.slice(0, k)), locked = 0;
      if (!p.unlocked && all.length) {
        let n = 0;
        const first = shown[0].map(a => (a && n < FREE ? (n++, a) : ''));
        locked = shown.flat().filter(Boolean).length - n;
        shown = [first];
      }
      return out({ name: p.name, questions: p.questions, unlocked: p.unlocked, claimed: !!p.claim, total: all.length, locked, answers: shown, names });
    }
    out({ error: 'Unknown action' }, 400);
  } catch (e) {
    console.error(e); out({ error: 'Something went wrong. Please try again.' }, 500);
  }
}

// web server for Render
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', E.FRONTEND_URL || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  res.status = c => (res.statusCode = c, res);
  res.json = d => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(d)); };
  let raw = '';
  req.on('data', c => { raw += c; if (raw.length > 20000) req.destroy(); });
  req.on('end', () => {
    try { req.body = JSON.parse(raw || '{}') || {}; } catch { req.body = {}; }
    handler(req, res);
  });
}).listen(E.PORT || 3000);
