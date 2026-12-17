// HelpNearby - dependency-free Node.js server with local JSON storage.
// Run from the project root: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'web');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PORT = Number(process.env.PORT || 2000);
const sessions = new Map();

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, JSON.stringify({ users: [], cases: [], tasks: [], nextUserId: 1, nextCaseId: 1, nextTaskId: 1 }, null, 2));
function readDB() { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
function writeDB(db) { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); }
function clean(v) { return String(v ?? '').trim(); }
function publicUser(u) { return { id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role }; }
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(`${salt}:${key.toString('hex')}`)));
}
async function checkPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const actual = await hashPassword(password, salt);
  const a = Buffer.from(actual.split(':')[1], 'hex'); const b = Buffer.from(keyHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function send(res, status, data, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(data)); }
function cookieSession(req, res) {
  const raw = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('helpnearby.sid='));
  let sid = raw ? decodeURIComponent(raw.split('=').slice(1).join('=')) : '';
  if (!sid || !sessions.has(sid)) { sid = crypto.randomBytes(24).toString('hex'); sessions.set(sid, null); res.setHeader('Set-Cookie', `helpnearby.sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800`); }
  return { sid, user: sessions.get(sid) };
}
function parseBody(req) { return new Promise((resolve, reject) => { let data = ''; req.on('data', c => { data += c; if (data.length > 1_000_000) { reject(new Error('Request too large')); req.destroy(); } }); req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('Invalid JSON')); } }); req.on('error', reject); }); }
function auth(user, roles) { return !user ? 'Please log in.' : roles && !roles.includes(user.role) ? 'Access denied.' : null; }
function caseStatus(db, caseId) { const ts = db.tasks.filter(t => t.case_id === caseId); if (ts.length && ts.every(t => t.status === 'COMPLETED')) return 'COMPLETED'; if (ts.some(t => t.status === 'COMPLETED')) return 'PARTIALLY_COMPLETED'; if (ts.some(t => ['ACCEPTED', 'IN_PROGRESS'].includes(t.status))) return 'IN_PROGRESS'; return 'OPEN'; }
function refreshCase(db, caseId) { const c = db.cases.find(x => x.id === Number(caseId)); if (c) c.status = caseStatus(db, c.id); }
function taskView(db, t, viewer) {
  const c = db.cases.find(x => x.id === t.case_id); const requester = db.users.find(x => x.id === c?.requester_id); const helper = db.users.find(x => x.id === t.helper_id);
  const base = { ...t, case_code: c?.case_code, case_title: c?.title, location: c?.location, priority: c?.priority };
  if (viewer === 'helper' && t.helper_id) base.requester = requester ? publicUser(requester) : null;
  if (viewer === 'requester' && t.helper_id) base.helper = helper ? publicUser(helper) : null;
  return base;
}
function caseView(db, c) {
  const requester = db.users.find(x => x.id === c.requester_id);
  const tasks = db.tasks.filter(t => t.case_id === c.id).map(t => taskView(db, t, 'requester'));
  return { ...c, requester_name: requester?.name || 'Requester', task_count: tasks.length, completed_count: tasks.filter(t => t.status === 'COMPLETED').length, tasks };
}

// Seed a default admin account on first run.
(async () => {
  const db = readDB();
  if (!db.users.some(u => u.email === 'admin@helpnearby.local')) {
    db.users.push({ id: db.nextUserId++, name: 'System Administrator', email: 'admin@helpnearby.local', phone: '', role: 'ADMIN', password_hash: await hashPassword('ChangeMe123!'), created_at: new Date().toISOString() });
    writeDB(db);
    console.log('Default admin: admin@helpnearby.local / ChangeMe123! (change for any real deployment)');
  }
})();

const server = http.createServer(async (req, res) => {
  const session = cookieSession(req, res); const user = session.user;
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); const p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      const method = req.method;
      if (method === 'POST' && p === '/api/register') {
        const b = await parseBody(req); const name = clean(b.name), email = clean(b.email).toLowerCase(), phone = clean(b.phone), password = String(b.password || '');
        const role = ['REQUESTER', 'HELPER'].includes(b.role) ? b.role : 'REQUESTER';
        if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) return send(res, 400, { error: 'Enter a valid name/email and a password of at least 8 characters.' });
        const db = readDB(); if (db.users.some(u => u.email === email)) return send(res, 409, { error: 'This email is already registered.' });
        const u = { id: db.nextUserId++, name, email, phone, role, password_hash: await hashPassword(password), created_at: new Date().toISOString() }; db.users.push(u); writeDB(db); sessions.set(session.sid, publicUser(u)); return send(res, 201, { user: publicUser(u) });
      }
      if (method === 'POST' && p === '/api/login') {
        const b = await parseBody(req), email = clean(b.email).toLowerCase(), password = String(b.password || ''), db = readDB(); const u = db.users.find(x => x.email === email);
        if (!u || !(await checkPassword(password, u.password_hash))) return send(res, 401, { error: 'Incorrect email or password.' });
        sessions.set(session.sid, publicUser(u)); return send(res, 200, { user: publicUser(u), token: null });
      }
      if (method === 'POST' && p === '/api/logout') { sessions.set(session.sid, null); return send(res, 200, { ok: true }); }
      if (method === 'GET' && p === '/api/me') { const err = auth(user); return err ? send(res, 401, { error: err }) : send(res, 200, { user }); }
      if (method === 'POST' && p === '/api/cases') {
        const err = auth(user, ['REQUESTER', 'ADMIN']); if (err) return send(res, user ? 403 : 401, { error: err });
        const b = await parseBody(req), title = clean(b.title), location = clean(b.location), needs = Array.isArray(b.needs) ? b.needs : [];
        const allowed = ['BLOOD', 'AMBULANCE', 'HOSPITAL_INFO', 'MEDICINE', 'FOOD', 'OTHER']; const tasks = needs.filter(n => allowed.includes(n.type));
        if (!title || !location || !tasks.length) return send(res, 400, { error: 'Title, location and at least one assistance need are required.' });
        const db = readDB(), id = db.nextCaseId++, code = `HN-${Date.now().toString().slice(-8)}-${Math.floor(100 + Math.random() * 900)}`;
        db.cases.push({ id, case_code: code, requester_id: user.id, title, description: clean(b.description), location, priority: ['LOW','MEDIUM','HIGH','CRITICAL'].includes(b.priority) ? b.priority : 'MEDIUM', status: 'OPEN', created_at: new Date().toISOString() });
        for (const n of tasks) db.tasks.push({ id: db.nextTaskId++, case_id: id, task_type: n.type, details: clean(n.details), status: 'AVAILABLE', helper_id: null, accepted_at: null, updated_at: new Date().toISOString() });
        writeDB(db); return send(res, 201, { caseId: id, caseCode: code });
      }
      if (method === 'GET' && p === '/api/cases') {
        const err = auth(user); if (err) return send(res, 401, { error: err }); const db = readDB(); const cases = db.cases.filter(c => user.role === 'ADMIN' || c.requester_id === user.id).sort((a,b) => b.id-a.id).map(c => caseView(db,c)); return send(res, 200, { cases });
      }
      if (method === 'GET' && p === '/api/tasks/available') {
        const err = auth(user, ['HELPER','ADMIN']); if (err) return send(res, user ? 403 : 401, { error: err }); const db = readDB(); const tasks = db.tasks.filter(t => t.status === 'AVAILABLE').sort((a,b) => b.id-a.id).map(t => taskView(db,t,'available')); return send(res, 200, { tasks });
      }
      if (method === 'GET' && p === '/api/tasks/mine') {
        const err = auth(user, ['HELPER','ADMIN']); if (err) return send(res, user ? 403 : 401, { error: err }); const db = readDB(); const tasks = db.tasks.filter(t => t.helper_id === user.id).sort((a,b) => b.id-a.id).map(t => taskView(db,t,'helper')); return send(res, 200, { tasks });
      }
      let m = p.match(/^\/api\/tasks\/(\d+)\/accept$/);
      if (method === 'POST' && m) {
        const err = auth(user, ['HELPER']); if (err) return send(res, user ? 403 : 401, { error: err }); const db = readDB(), t = db.tasks.find(x => x.id === Number(m[1]));
        if (!t || t.status !== 'AVAILABLE') return send(res, 409, { error: 'This task is no longer available.' }); const parentCase = db.cases.find(c => c.id === t.case_id); if (parentCase && parentCase.requester_id === user.id) return send(res, 403, { error: 'You cannot accept a task from your own emergency case. Please use a separate Helper account.' }); t.status = 'ACCEPTED'; t.helper_id = user.id; t.accepted_at = new Date().toISOString(); t.updated_at = new Date().toISOString(); refreshCase(db,t.case_id); writeDB(db); return send(res, 200, { ok: true });
      }
      m = p.match(/^\/api\/tasks\/(\d+)\/status$/);
      if (method === 'PATCH' && m) {
        const err = auth(user, ['HELPER','ADMIN']); if (err) return send(res, user ? 403 : 401, { error: err }); const b = await parseBody(req), status = b.status;
        if (!['IN_PROGRESS','COMPLETED','UNABLE'].includes(status)) return send(res, 400, { error: 'Invalid task status.' }); const db = readDB(), t = db.tasks.find(x => x.id === Number(m[1]));
        if (!t || (user.role !== 'ADMIN' && t.helper_id !== user.id)) return send(res, 404, { error: 'Task not found or not assigned to you.' }); t.status = status; t.updated_at = new Date().toISOString(); refreshCase(db,t.case_id); writeDB(db); return send(res, 200, { ok: true });
      }
      if (method === 'GET' && p === '/api/admin/overview') {
        const err = auth(user, ['ADMIN']); if (err) return send(res, user ? 403 : 401, { error: err }); const db = readDB(); const cases = db.cases.slice().sort((a,b)=>b.id-a.id).map(c=>caseView(db,c)); const tasks = db.tasks.slice().sort((a,b)=>b.id-a.id).map(t=>{ const h=db.users.find(u=>u.id===t.helper_id); return {...taskView(db,t,'available'),helper_name:h?.name||null}; });
        return send(res, 200, { stats: { users: db.users.length, cases: db.cases.length, active_cases: db.cases.filter(c=>['OPEN','IN_PROGRESS','PARTIALLY_COMPLETED'].includes(c.status)).length, available_tasks: db.tasks.filter(t=>t.status==='AVAILABLE').length }, cases, tasks });
      }
      m = p.match(/^\/api\/admin\/tasks\/(\d+)\/reopen$/);
      if (method === 'POST' && m) { const err=auth(user,['ADMIN']); if(err)return send(res,user?403:401,{error:err}); const db=readDB(),t=db.tasks.find(x=>x.id===Number(m[1])); if(!t)return send(res,404,{error:'Task not found.'}); t.status='AVAILABLE';t.helper_id=null;t.accepted_at=null;t.updated_at=new Date().toISOString();refreshCase(db,t.case_id);writeDB(db);return send(res,200,{ok:true}); }
      if (method === 'GET' && p === '/api/admin/users') { const err=auth(user,['ADMIN']); if(err)return send(res,user?403:401,{error:err}); const db=readDB();return send(res,200,{users:db.users.map(publicUser)}); }
      return send(res, 404, { error: 'API route not found.' });
    }
    // Static website files
    let filePath = p === '/' ? path.join(WEB, 'index.html') : path.resolve(WEB, '.' + decodeURIComponent(p));
    if (!filePath.startsWith(WEB + path.sep) && filePath !== path.join(WEB,'index.html')) return send(res, 403, { error: 'Forbidden' });
    fs.readFile(filePath, (err, content) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Page not found'); }
      const ext = path.extname(filePath).toLowerCase(); const types = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml' };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(content);
    });
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, { error: e.message || 'Server error.' }); }
});
server.listen(PORT, () => console.log(`HelpNearby is running at http://localhost:${PORT}`));
