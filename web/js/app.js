const $ = s => document.querySelector(s);
let me = null, mode = 'login', active = 'overview', refreshTimer = null;

async function api(url, opts = {}) {
  const r = await fetch('/api' + url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.error || 'Something went wrong');
  return d;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
function label(s) { return String(s || '').replaceAll('_', ' ').replaceAll('UNABLE', 'UNABLE TO COMPLETE'); }
function statusPill(s) { return `<span class="pill status-${esc(String(s).toLowerCase())}">${esc(label(s))}</span>`; }

function modal(m) {
  mode = m;
  $('#auth-modal').classList.add('open');
  $('#modal-title').textContent = m === 'login' ? 'Log in' : 'Create account';
  $('#auth-submit').textContent = m === 'login' ? 'Log in' : 'Create account';
  $('#name-wrap').hidden = m === 'login';
  $('#phone-wrap').hidden = m === 'login';
  $('#role-wrap').hidden = m === 'login';
  $('#auth-error').textContent = '';
  $('#auth-switch').innerHTML = m === 'login' ? 'New here? <a href="#">Create an account</a>' : 'Already a member? <a href="#">Log in</a>';
}
$('#login-open').onclick = () => modal('login');
$('#register-open').onclick = () => modal('register');
$('#hero-request').onclick = () => me ? showWorkspace('new') : modal('register');
$('#hero-help').onclick = () => me ? showWorkspace('available') : modal('register');
$('#modal-close').onclick = () => $('#auth-modal').classList.remove('open');
$('#auth-switch').onclick = e => { if (e.target.tagName === 'A') { e.preventDefault(); modal(mode === 'login' ? 'register' : 'login'); } };

$('#auth-form').onsubmit = async e => {
  e.preventDefault();
  const body = { email: $('#email').value, password: $('#password').value };
  if (mode === 'register') Object.assign(body, { name: $('#name').value, phone: $('#phone').value, role: $('#role').value });
  try {
    const d = await api(mode === 'login' ? '/login' : '/register', { method: 'POST', body: JSON.stringify(body) });
    me = d.user;
    $('#auth-modal').classList.remove('open');
    showWorkspace();
  } catch (err) { $('#auth-error').textContent = err.message; }
};
$('#logout').onclick = async () => {
  clearInterval(refreshTimer);
  await api('/logout', { method: 'POST' });
  me = null; $('#workspace').hidden = true; $('#top-actions').hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

async function boot() { try { me = (await api('/me')).user; showWorkspace(); } catch {} }
function showWorkspace(tab = 'overview') {
  active = tab; $('#workspace').hidden = false; $('#top-actions').hidden = true;
  $('#welcome').textContent = `Hello, ${me.name.split(' ')[0]}`;
  drawTabs(); render(); $('#workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
  clearInterval(refreshTimer);
  // Keep the requester's case view updated when a helper accepts or updates a task.
  if (me.role === 'REQUESTER') refreshTimer = setInterval(() => { if (!$('#workspace').hidden && active === 'overview') cases(true); }, 8000);
}
function drawTabs() {
  const items = me.role === 'REQUESTER'
    ? [['overview', 'My cases'], ['new', 'Create a case']]
    : me.role === 'HELPER'
      ? [['available', 'Available tasks'], ['mine', 'My tasks']]
      : [['overview', 'All cases'], ['available', 'Available tasks']];
  $('#tabs').innerHTML = items.map(([id, n]) => `<button class="tab ${active === id ? 'active' : ''}" data-tab="${id}">${n}</button>`).join('');
  $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => { active = b.dataset.tab; drawTabs(); render(); });
}
async function render() {
  const v = $('#view'); v.innerHTML = '<div class="empty">Loading…</div>';
  try {
    if (active === 'new') return newCase();
    if (active === 'available') return available();
    if (active === 'mine') return mine();
    return cases();
  } catch (e) { v.innerHTML = `<p class="error">${esc(e.message)}</p>`; }
}

async function cases(silent = false) {
  const d = await api('/cases');
  const accepted = d.cases.flatMap(c => c.tasks || []).filter(t => t.helper).length;
  $('#view').innerHTML = `<div class="panel">
    <div class="panel-heading"><div><h3>${me.role === 'ADMIN' ? 'Emergency cases' : 'Your emergency cases'}</h3><p class="muted">Your case and task updates appear here. This page refreshes automatically.</p></div><button class="btn outline" id="refresh-cases">↻ Refresh</button></div>
    ${me.role === 'REQUESTER' && accepted ? `<div class="notice success"><b>Update:</b> ${accepted} helper assignment(s) have been accepted. Open the task cards below to see their contact details.</div>` : ''}
    ${d.cases.length ? `<div class="grid">${d.cases.map(c => caseCard(c)).join('')}</div>` : '<div class="empty">No cases yet. Create your first emergency case.</div>'}
  </div>`;
  $('#refresh-cases').onclick = () => cases();
}
function caseCard(c) {
  const tasks = (c.tasks || []).map(t => `<div class="tile task-tile">
    <div class="row"><b>${esc(label(t.task_type))}</b>${statusPill(t.status)}</div>
    <p class="muted">${esc(t.details || 'No extra details provided.')}</p>
    ${t.helper ? `<div class="contact-box"><b>✓ Helper accepted this task</b><p><strong>${esc(t.helper.name)}</strong></p><p>Phone: <a href="tel:${esc(t.helper.phone || '')}">${esc(t.helper.phone || 'Not provided')}</a></p><p>Email: <a href="mailto:${esc(t.helper.email || '')}">${esc(t.helper.email || 'Not provided')}</a></p><small>Contact the helper directly to coordinate the support. HelpNearby does not dispatch services.</small></div>` : `<p class="muted">Waiting for a helper to accept this task.</p>`}
  </div>`).join('');
  return `<article class="case-card"><div class="row"><span class="pill">${esc(c.case_code)}</span>${statusPill(c.status)}</div><h3>${esc(c.title)}</h3><p class="muted">${esc(c.location)} · ${(c.task_count || 0)} task(s) · ${(c.completed_count || 0)} completed</p><p>${esc(c.description || '')}</p>${tasks}</article>`;
}

async function newCase() {
  $('#view').innerHTML = `<div class="panel"><h3>Create an Emergency Case</h3><p class="muted">Add one or more assistance needs under a single case. Only share information needed to coordinate the request.</p>
    <form id="case-form">
      <div class="field-grid"><label>Case title<input name="title" required placeholder="e.g. Urgent family assistance"></label><label>Location<input name="location" required placeholder="Area, road, city"></label></div>
      <label>Description<textarea name="description" placeholder="Briefly explain the situation"></textarea></label>
      <label>Priority<select name="priority"><option>MEDIUM</option><option>HIGH</option><option>CRITICAL</option><option>LOW</option></select></label>
      <b>What assistance is needed?</b><div class="checkrow">${['BLOOD','AMBULANCE','HOSPITAL_INFO','MEDICINE','FOOD','OTHER'].map(t => `<label><input type="checkbox" value="${t}"> ${label(t)}</label>`).join('')}</div>
      <div class="field-grid"><label>Blood group (if requesting blood)<input name="bloodGroup" placeholder="e.g. B+"></label><label>Ambulance pickup location (if needed)<input name="pickup" placeholder="Patient pickup address"></label></div>
      <label>Hospital / destination (optional)<input name="destination" placeholder="Hospital name or destination"></label>
      <label>Additional details<textarea name="details" placeholder="Quantity, timing, instructions or other relevant details"></textarea></label>
      <button class="btn primary">Submit emergency case</button><p class="error" id="form-error"></p>
    </form></div>`;
  $('#case-form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const selected = [...e.target.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value);
    const common = String(f.get('details') || '').trim();
    const needs = selected.map(type => {
      const parts = [];
      if (type === 'BLOOD' && f.get('bloodGroup')) parts.push(`Blood group: ${f.get('bloodGroup')}`);
      if (type === 'AMBULANCE' && f.get('pickup')) parts.push(`Pickup: ${f.get('pickup')}`);
      if (type === 'AMBULANCE' && f.get('destination')) parts.push(`Destination: ${f.get('destination')}`);
      if (type !== 'AMBULANCE' && type !== 'BLOOD' && f.get('destination')) parts.push(`Hospital/destination: ${f.get('destination')}`);
      if (common) parts.push(common);
      return { type, details: parts.join(' | ') };
    });
    try {
      const d = await api('/cases', { method: 'POST', body: JSON.stringify({ title: f.get('title'), location: f.get('location'), description: f.get('description'), priority: f.get('priority'), needs }) });
      active = 'overview'; drawTabs(); await cases(); alert(`Case created successfully. Your Case ID is ${d.caseCode}`);
    } catch (err) { $('#form-error').textContent = err.message; }
  };
}

async function available() {
  const d = await api('/tasks/available');
  $('#view').innerHTML = `<div class="panel"><h3>Available assistance tasks</h3><p class="muted">Accept only a task you can genuinely help coordinate. After acceptance, the requester's contact details become visible in My Tasks.</p>
    ${d.tasks.length ? `<div class="grid">${d.tasks.map(t => `<article class="tile"><div class="row"><span class="pill">${esc(t.case_code)}</span>${statusPill(t.priority)}</div><h3>${esc(label(t.task_type))}</h3><p><b>${esc(t.case_title)}</b></p><p class="muted">Location: ${esc(t.location)}<br>${esc(t.details || 'No extra details')}</p><button class="btn primary" data-accept="${t.id}">Accept task</button></article>`).join('')}</div>` : '<div class="empty">No available tasks at the moment.</div>'}
  </div>`;
  $('#view').querySelectorAll('[data-accept]').forEach(b => b.onclick = async () => {
    b.disabled = true; b.textContent = 'Accepting…';
    try { await api(`/tasks/${b.dataset.accept}/accept`, { method: 'POST' }); await mine(); alert('Task accepted. Open My Tasks to see the requester contact details.'); }
    catch (e) { alert(e.message); available(); }
  });
}
async function mine() {
  const d = await api('/tasks/mine');
  $('#view').innerHTML = `<div class="panel"><h3>Tasks assigned to you</h3><p class="muted">After accepting a task, contact the requester directly using the details below to coordinate the support.</p>
    ${d.tasks.length ? `<div class="grid">${d.tasks.map(t => `<article class="tile"><div class="row"><span class="pill">${esc(t.case_code)}</span>${statusPill(t.status)}</div><h3>${esc(label(t.task_type))}</h3><p><b>${esc(t.case_title)}</b></p><p class="muted">Location: ${esc(t.location)}<br>${esc(t.details || 'No extra details')}</p>
      ${t.requester ? `<div class="contact-box"><b>Requester contact</b><p><strong>${esc(t.requester.name)}</strong></p><p>Phone: <a href="tel:${esc(t.requester.phone || '')}">${esc(t.requester.phone || 'Not provided')}</a></p><p>Email: <a href="mailto:${esc(t.requester.email || '')}">${esc(t.requester.email || 'Not provided')}</a></p><small>Call or email the requester to discuss the request. Do not mark the task completed until you have completed the coordination you agreed to provide.</small></div>` : ''}
      ${['ACCEPTED','IN_PROGRESS'].includes(t.status) ? `<div class="checkrow"><button class="btn outline" data-status="IN_PROGRESS" data-id="${t.id}">Mark in progress</button><button class="btn primary" data-status="COMPLETED" data-id="${t.id}">Mark completed</button><button class="btn ghost" data-status="UNABLE" data-id="${t.id}">Unable to help</button></div>` : ''}
    </article>`).join('')}</div>` : '<div class="empty">You have not accepted any tasks yet. Visit Available Tasks to see requests.</div>'}
  </div>`;
  $('#view').querySelectorAll('[data-status]').forEach(b => b.onclick = async () => {
    if (b.dataset.status === 'COMPLETED' && !confirm('Have you completed the agreed support coordination?')) return;
    try { await api(`/tasks/${b.dataset.id}/status`, { method: 'PATCH', body: JSON.stringify({ status: b.dataset.status }) }); await mine(); }
    catch (e) { alert(e.message); }
  });
}
boot();
