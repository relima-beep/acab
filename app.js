/* Acab PWA – gränssnitt. Data lagras krypterad i localStorage.
   PIN finns bara i minnet; appen låser sig när den lämnar förgrunden. */
'use strict';
const C = window.AcabCore;
const $app = document.getElementById('app');
const LS_DATA = 'acab.data.v1', LS_LOCK = 'acab.lock.v1';

let pin = null;          // bara i minnet
let ledger = null;       // dekrypterad lista, bara i minnet
let tab = 'skulder';     // skulder | totalt | installningar
let openPersonId = null;
let search = '';

const esc = s => String(s).replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmt = C.formatMoney;
const hasData = () => !!localStorage.getItem(LS_DATA);

async function save() {
  const bytes = await C.encryptLedger(pin, ledger);
  localStorage.setItem(LS_DATA, C.bytesToBase64(bytes));
}
function lockState() {
  try { return JSON.parse(localStorage.getItem(LS_LOCK) || '{}'); } catch { return {}; }
}
function setLockState(s) { localStorage.setItem(LS_LOCK, JSON.stringify(s)); }

function lock() {
  pin = null; ledger = null; openPersonId = null; search = '';
  renderPin();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && ledger) lock();
});
window.addEventListener('pagehide', () => { if (ledger) lock(); });

/* ---------- PIN-skärm ---------- */
function renderPin() {
  const first = !hasData();
  let entered = '', stage = first ? 'set' : 'unlock', firstPin = '';
  const st = lockState();
  $app.innerHTML = `
    <div class="pinwrap">
      <h1>Acab</h1>
      <p class="muted" id="pinmsg">${first
        ? 'Välj en PIN-kod eller ett lösenord (6–32 tecken, siffror och/eller bokstäver). Den krävs varje gång du öppnar appen och krypterar listan. Glömd PIN går inte att återställa.'
        : 'Ange din PIN-kod / ditt lösenord'}</p>
      <input id="pinfield" type="password" maxlength="32" autocomplete="current-password"
        placeholder="${first ? 'Ny PIN / lösenord (minst 6 tecken)' : 'PIN / lösenord'}"
        style="text-align:center;font-size:20px">
      <div class="dots" id="dots">○○○○○○</div>
      <div class="err" id="pinerr"></div>
      <div class="keypad" id="keypad"></div>
    </div>`;
  const dots = document.getElementById('dots');
  const pinField = document.getElementById('pinfield');
  pinField.oninput = () => { entered = pinField.value; draw(); };
  const err = document.getElementById('pinerr');
  const msg = document.getElementById('pinmsg');
  const draw = () => {
    if (pinField.value !== entered) pinField.value = entered;
    const n = Math.max(entered.length, 6);
    dots.textContent = '●'.repeat(entered.length) + '○'.repeat(Math.max(0, n - entered.length));
  };
  const lockedUntil = st.until || 0;
  function checkLock() {
    const left = Math.ceil((lockedUntil - Date.now()) / 1000);
    if (left > 0) { err.textContent = `För många fel försök. Vänta ${left} s.`; return true; }
    return false;
  }
  let timer = null;
  if (checkLock()) timer = setInterval(() => { if (!checkLock()) { err.textContent = ''; clearInterval(timer); } }, 500);

  async function submit() {
    entered = pinField.value;
    if (stage === 'set' && !C.isValidNewPin(entered)) {
      err.textContent = 'PIN/lösenord ska vara 6–32 tecken, bara siffror och bokstäver.';
      return;
    }
    if (stage === 'unlock' && !entered) return;
    if (stage === 'set') {
      firstPin = entered; entered = ''; stage = 'confirm';
      msg.textContent = 'Upprepa PIN-koden'; draw(); return;
    }
    if (stage === 'confirm') {
      if (entered !== firstPin) {
        err.textContent = 'PIN-koderna matchar inte. Börja om.';
        entered = ''; firstPin = ''; stage = 'set';
        msg.textContent = 'Välj en PIN-kod eller ett lösenord (6–32 tecken)'; draw(); return;
      }
      pin = entered; ledger = C.emptyLedger();
      await save(); setLockState({ fails: 0, until: 0 });
      render(); return;
    }
    // unlock
    if (checkLock()) return;
    try {
      const bytes = C.base64ToBytes(localStorage.getItem(LS_DATA));
      ledger = await C.decryptLedger(entered, bytes);
      pin = entered; setLockState({ fails: 0, until: 0 });
      render();
    } catch (e) {
      const fails = (lockState().fails || 0) + 1;
      const wait = C.lockoutSeconds(fails);
      setLockState({ fails, until: Date.now() + wait * 1000 });
      entered = ''; draw();
      err.textContent = wait > 0 ? `Fel PIN. Vänta ${wait} s.` : 'Fel PIN.';
      if (wait > 0) { const t = setInterval(() => {
        const l = Math.ceil(((lockState().until || 0) - Date.now()) / 1000);
        if (l <= 0) { err.textContent = ''; clearInterval(t); }
        else err.textContent = `Fel PIN. Vänta ${l} s.`;
      }, 500); }
    }
  }
  const pad = document.getElementById('keypad');
  for (const k of ['1','2','3','4','5','6','7','8','9','C','0','⌫']) {
    const b = document.createElement('button');
    b.textContent = k;
    b.onclick = () => {
      if (k === 'C') entered = '';
      else if (k === '⌫') entered = entered.slice(0, -1);
      else if (entered.length < 32) entered += k;
      err.textContent = '';
      draw();
    };
    pad.appendChild(b);
  }
  const ok = document.createElement('button');
  ok.className = 'primary'; ok.textContent = first ? 'Sätt PIN' : 'Lås upp';
  ok.style.cssText = 'width:100%;margin-top:14px;padding:16px';
  ok.onclick = submit;
  pad.after(ok);
  draw();
}

/* ---------- Gemensamt ---------- */
function summaryHtml() {
  const tin = C.totalOwedToMe(ledger), tout = C.totalIOwe(ledger), net = C.netOre(ledger);
  return `<div class="summary">
    <div class="box"><div class="lbl">Skuld in</div><div class="val green">${fmt(tin)}</div></div>
    <div class="box"><div class="lbl">Skuld ut</div><div class="val red">${fmt(tout)}</div></div>
    <div class="box"><div class="lbl">Netto</div>
      <div class="val ${net >= 0 ? 'green' : 'red'}">${fmt(net)}</div></div>
  </div>`;
}
function weakPinBanner() {
  if (!pin || !C.isWeakLegacyPin(pin)) return '';
  return `<div class="banner">⚠️ Din PIN är kortare än 6 tecken. Den fungerar
    fortfarande, men byt till minst 6 tecken eller ett längre lösenord för
    bättre skydd. <button id="bannerChangePin" style="margin-left:8px">Byt nu</button></div>`;
}
function bindWeakPin() {
  const b = document.getElementById('bannerChangePin');
  if (b) b.onclick = changePinDialog;
}
function backupBanner() {
  if (!C.backupDue(ledger.lastBackupAt, Date.now())) return '';
  return `<div class="banner">⚠️ ${ledger.lastBackupAt
    ? 'Över en vecka sedan senaste säkerhetskopian.'
    : 'Ingen säkerhetskopia ännu.'}
    <button id="bannerBackup" style="margin-left:8px">Skicka nu</button></div>`;
}
function personRow(x, cls) {
  return `<button class="person" data-person="${x.person.id}">
    <span class="grow"><span class="name">${esc(x.person.name)}</span></span>
    <span class="bal ${cls}">${x.balance < 0 ? '−' : x.balance > 0 && x.person.longTerm ? '+' : ''}${fmt(Math.abs(x.balance))}</span></button>`;
}
function bindPersons() {
  document.querySelectorAll('[data-person]').forEach(el =>
    el.onclick = () => { openPersonId = el.dataset.person; render(); });
  const bb = document.getElementById('bannerBackup');
  if (bb) bb.onclick = exportBackup;
}
function tabsHtml() {
  const t = (id, label) =>
    `<button data-tab="${id}" class="${tab === id && !openPersonId ? 'on' : ''}">${label}</button>`;
  return `<nav class="tabs">${t('skulder', 'Skulder')}${t('totalt', 'Totalt')}${t('installningar', 'Inställningar')}</nav>`;
}
function bindTabs() {
  document.querySelectorAll('[data-tab]').forEach(el =>
    el.onclick = () => { tab = el.dataset.tab; openPersonId = null; render(); });
}

/* ---------- Flikar ---------- */
function renderSkulder() {
  const q = search.trim().toLowerCase();
  const match = x => !q || x.person.name.toLowerCase().includes(q);
  const inList = C.owedToMe(ledger).filter(match);
  const outList = C.iOwe(ledger).filter(match);
  const done = C.settled(ledger).filter(p => !q || p.name.toLowerCase().includes(q));
  const longTerm = C.longTermPersons(ledger).filter(x => match(x.person));
  const ltIn = C.longTermPersons(ledger).filter(x => x.balance > 0)
    .reduce((s2, x) => s2 + x.balance, 0);
  const ltOut = C.longTermPersons(ledger).filter(x => x.balance < 0)
    .reduce((s2, x) => s2 - x.balance, 0);
  $app.innerHTML = `<h1>Acab</h1><p class="muted">Skuldlista</p>
    ${weakPinBanner()}${backupBanner()}${summaryHtml()}
    <input id="search" type="search" placeholder="Sök namn…" value="${esc(search)}">
    <h2>Är skyldiga mig</h2>
    ${inList.length ? inList.map(x => personRow(x, 'green')).join('')
      : '<p class="muted">Ingen är skyldig dig pengar.</p>'}
    <h2>Jag är skyldig</h2>
    ${outList.length ? outList.map(x => personRow(x, 'red')).join('')
      : '<p class="muted">Du är inte skyldig någon pengar.</p>'}
    ${ledger.persons.some(p => p.longTerm) ? `<h2>Långtidsavbetalare</h2>
      <p class="muted">Långsiktiga avbetalningar, hålls isär från vanliga listorna.
      Netto här: ${fmt(C.longTermNetOre(ledger))} (in ${fmt(ltIn)}, ut ${fmt(ltOut)}).</p>`
      + (longTerm.length ? longTerm.map(x => personRow(
          { person: x.person, balance: x.balance },
          x.balance > 0 ? 'green' : x.balance < 0 ? 'red' : 'muted')).join('')
        : '<p class="muted">Ingen träff i sökningen.</p>') : ''}
    ${done.length ? `<h2>Avslutade / noll</h2>` + done.map(p =>
      personRow({ person: p, balance: 0 }, 'muted')).join('') : ''}
    <button class="fab" id="addPerson" aria-label="Lägg till person">+</button>
    ${tabsHtml()}`;
  const s = document.getElementById('search');
  s.oninput = () => { search = s.value; const pos = s.selectionStart;
    renderSkulder(); bindTabs();
    const s2 = document.getElementById('search'); s2.focus();
    s2.setSelectionRange(pos, pos); };
  document.getElementById('addPerson').onclick = addPersonDialog;
  bindPersons(); bindTabs(); bindWeakPin();
}

function renderTotalt() {
  const tin = C.totalOwedToMe(ledger), tout = C.totalIOwe(ledger), net = C.netOre(ledger);
  const max = Math.max(tin, tout, 1);
  const all = [...C.owedToMe(ledger).map(x => ({ ...x, cls: 'green', sign: '+' })),
               ...C.iOwe(ledger).map(x => ({ ...x, cls: 'red', sign: '−' })),
               ...C.longTermPersons(ledger).filter(x => x.balance !== 0)
                 .map(x => ({ person: x.person, balance: Math.abs(x.balance),
                   cls: x.balance > 0 ? 'green' : 'red',
                   sign: x.balance > 0 ? '+' : '−' }))]
    .sort((a, b) => b.balance - a.balance);
  const pmax = Math.max(...all.map(x => x.balance), 1);
  $app.innerHTML = `<h1>Totalt</h1>${backupBanner()}
    <div class="card"><div class="muted">TOTAL SKULD IN – andra är skyldiga dig</div>
      <div class="big green">${fmt(tin)}</div>
      <div class="bar"><i style="width:${tin / max * 100}%;background:var(--green)"></i></div></div>
    <div class="card"><div class="muted">TOTAL SKULD UT – du är skyldig andra</div>
      <div class="big red">${fmt(tout)}</div>
      <div class="bar"><i style="width:${tout / max * 100}%;background:var(--red)"></i></div></div>
    <div class="card"><div class="muted">NETTO</div>
      <div class="big ${net >= 0 ? 'green' : 'red'}">${fmt(net)}</div>
      <p class="muted">${net > 0 ? 'Andra är totalt skyldiga dig mer än du är skyldig dem.'
        : net < 0 ? 'Du är totalt skyldig mer än andra är skyldiga dig.'
        : 'Allt är jämnt – ingen skuld åt något håll.'}</p></div>
    ${ledger.persons.some(p => p.longTerm) ? `<div class="card">
      <div class="muted">LÅNGTIDSAVBETALARE (ingår i totalerna ovan)</div>
      <div class="big ${C.longTermNetOre(ledger) >= 0 ? 'green' : 'red'}">${fmt(C.longTermNetOre(ledger))}</div>
      <p class="muted">Netto för ${C.longTermPersons(ledger).length} person(er).</p></div>` : ''}
    <h2>Fördelning per person</h2>
    ${all.length ? all.map(x => `
      <button class="person" data-person="${x.person.id}">
        <span class="grow"><span class="name">${esc(x.person.name)}</span>
        <span class="bar"><i style="width:${x.balance / pmax * 100}%;
          background:var(--${x.cls === 'green' ? 'green' : 'red'})"></i></span></span>
        <span class="bal ${x.cls}">${x.sign}${fmt(x.balance)}</span></button>`).join('')
      : '<p class="muted">Inga skulder ännu.</p>'}
    ${tabsHtml()}`;
  bindPersons(); bindTabs();
}

function renderSettings() {
  const last = ledger.lastBackupAt
    ? new Date(ledger.lastBackupAt).toLocaleString('sv-SE') : 'aldrig';
  $app.innerHTML = `<h1>Inställningar</h1>${weakPinBanner()}${backupBanner()}
    <h2>Säkerhetskopia</h2>
    <div class="card">
      <label>Din e-post (backupen skickas till dig själv)
        <input id="email" type="email" placeholder="du@exempel.se"
          value="${esc(ledger.backupEmail || '')}"></label>
      <button class="primary" id="saveEmail" style="width:100%">Spara e-post</button>
      <p class="muted">Senaste backup: ${last}. Appen påminner här om det
      gått över en vecka. Backupfilen är krypterad med din PIN.</p>
      <button id="exportBtn" style="width:100%">Skicka säkerhetskopia nu</button>
      <button id="importBtn" style="width:100%;margin-top:8px">Importera backupfil…</button>
      <input id="importFile" type="file" accept=".acab,application/octet-stream" hidden>
    </div>
    <h2>Säkerhet</h2>
    <div class="card">
      <button id="changePin" style="width:100%">Byt PIN-kod</button>
      <button id="lockNow" style="width:100%;margin-top:8px">Lås nu</button>
      <p class="muted">Listan lagras krypterad (AES-256-GCM) på den här
      enheten och låses varje gång appen lämnar förgrunden.
      Glömd PIN går inte att återställa – backupfilen är räddningen.</p>
    </div>
    <h2>Om</h2>
    <div class="card"><p class="muted">Acab webbapp v1.2 – samma
    backupformat som Android-appen, så en .acab-fil kan flyttas mellan
    iPhone och Android. Ingen data lämnar enheten utom backupen du
    själv skickar.</p></div>
    ${tabsHtml()}`;
  document.getElementById('saveEmail').onclick = async () => {
    ledger.backupEmail = document.getElementById('email').value.trim();
    await save(); alert('E-post sparad.');
  };
  document.getElementById('exportBtn').onclick = exportBackup;
  const fileInput = document.getElementById('importFile');
  document.getElementById('importBtn').onclick = () => fileInput.click();
  fileInput.onchange = () => { if (fileInput.files[0]) importBackup(fileInput.files[0]); };
  document.getElementById('changePin').onclick = changePinDialog;
  document.getElementById('lockNow').onclick = lock;
  bindPersons(); bindTabs(); bindWeakPin();
}

/* ---------- Personvy ---------- */
function renderPerson() {
  const p = ledger.persons.find(x => x.id === openPersonId);
  if (!p) { openPersonId = null; render(); return; }
  const bal = C.balanceOre(ledger, p.id);
  const entries = C.entriesFor(ledger, p.id);
  let running = bal;
  const hist = entries.map(e => {
    const after = running; running -= e.amountOre;
    return `<div class="hist"><div class="grow">
      <div>${esc(e.note || '—')}</div>
      <small>${new Date(e.timestamp).toLocaleString('sv-SE')} · saldo efter: ${fmt(after)}</small></div>
      <div class="${e.amountOre >= 0 ? 'green' : 'red'}"><b>${e.amountOre >= 0 ? '+' : '−'}${fmt(Math.abs(e.amountOre))}</b></div>
      <button data-del-entry="${e.id}" title="Radera post">🗑</button></div>`;
  }).join('');
  $app.innerHTML = `
    <button id="back">‹ Tillbaka</button>
    <h1>${esc(p.name)}</h1>
    ${p.longTerm ? '<p class="muted"><b>🕰 Långtidsavbetalare</b></p>' : ''}
    <div class="card"><div class="muted">${bal > 0 ? esc(p.name) + ' är skyldig dig'
      : bal < 0 ? 'Du är skyldig ' + esc(p.name) : 'Ingen skuld åt något håll'}</div>
      <div class="big ${bal > 0 ? 'green' : bal < 0 ? 'red' : ''}">${fmt(Math.abs(bal))}</div></div>
    <div class="card">
      <p class="muted">+ Plus: ${esc(p.name)} blir skyldig dig mer.<br>
      − Minus: skulden minskar (avbetalning), eller du blir skyldig ${esc(p.name)}.</p>
      <div class="amountgrid">
        <label class="plusfield">+ Plus
          <input id="amountPlus" inputmode="decimal" placeholder="t.ex. 500"></label>
        <label class="minusfield">− Minus
          <input id="amountMinus" inputmode="decimal" placeholder="t.ex. 250"></label>
      </div>
      <div class="quick">
        <button data-quick="100">+100</button><button data-quick="500">+500</button>
        <button data-quick="-100">−100</button><button data-quick="-500">−500</button>
      </div>
      <input id="note" placeholder="Anteckning (valfri)">
      <button class="primary" id="addEntry" style="width:100%">Lägg till</button>
    </div>
    <button id="toggleLongTerm" style="width:100%;margin:8px 0">${p.longTerm
      ? 'Flytta tillbaka till vanliga listan'
      : 'Markera som långtidsavbetalare'}</button>
    <div class="row">
      <button id="settle" class="grow">Nollställ skuld</button>
      <button id="rename" class="grow">Byt namn</button>
      <button id="delPerson" class="danger grow">Radera person</button>
    </div>
    <h2>Historik</h2>
    <div class="card">${hist || '<p class="muted">Inga poster ännu.</p>'}</div>
    ${tabsHtml()}`;
  document.getElementById('back').onclick = () => { openPersonId = null; render(); };
  const plusEl = document.getElementById('amountPlus');
  const minusEl = document.getElementById('amountMinus');
  plusEl.oninput = () => { if (plusEl.value) minusEl.value = ''; };
  minusEl.oninput = () => { if (minusEl.value) plusEl.value = ''; };
  document.querySelectorAll('[data-quick]').forEach(b =>
    b.onclick = () => {
      const v = b.dataset.quick.replace('+', '').replace('-', '');
      if (b.dataset.quick.startsWith('+')) { plusEl.value = v; minusEl.value = ''; plusEl.focus(); }
      else { minusEl.value = v; plusEl.value = ''; minusEl.focus(); }
    });
  document.getElementById('addEntry').onclick = async () => {
    const ore = C.parseSignedOre(plusEl.value, minusEl.value);
    if (!ore) { alert('Skriv beloppet i antingen + Plus- eller − Minus-fältet.'); return; }
    C.addEntry(ledger, p.id, ore, document.getElementById('note').value);
    await save(); render();
  };
  document.getElementById('toggleLongTerm').onclick = async () => {
    p.longTerm = !p.longTerm; await save(); render();
  };
  document.getElementById('settle').onclick = async () => {
    if (!C.settle(ledger, p.id)) { alert('Skulden är redan noll.'); return; }
    await save(); render();
  };
  document.getElementById('rename').onclick = () => sheet(`
    <h3>Byt namn</h3><input id="newName" value="${esc(p.name)}">
    <button class="primary" id="ok" style="width:100%">Spara</button>`, async () => {
    const name = document.getElementById('newName').value.trim();
    if (name) { p.name = name; await save(); }
    closeSheet(); render();
  });
  document.getElementById('delPerson').onclick = async () => {
    if (!confirm(`Radera ${p.name} och hela historiken?`)) return;
    C.deletePerson(ledger, p.id); openPersonId = null;
    await save(); render();
  };
  document.querySelectorAll('[data-del-entry]').forEach(b =>
    b.onclick = async () => {
      if (!confirm('Radera posten?')) return;
      C.deleteEntry(ledger, b.dataset.delEntry); await save(); render();
    });
  bindTabs();
}

/* ---------- Dialoger ---------- */
function sheet(html, onOk) {
  closeSheet();
  const div = document.createElement('div');
  div.className = 'modal'; div.id = 'modal';
  div.innerHTML = `<div class="sheet">${html}
    <button id="cancel" style="width:100%;margin-top:8px">Avbryt</button></div>`;
  document.body.appendChild(div);
  div.onclick = e => { if (e.target === div) closeSheet(); };
  document.getElementById('cancel').onclick = closeSheet;
  const ok = document.getElementById('ok');
  if (ok && onOk) ok.onclick = onOk;
  const first = div.querySelector('input'); if (first) first.focus();
}
function closeSheet() { const m = document.getElementById('modal'); if (m) m.remove(); }

function addPersonDialog() {
  sheet(`<h3>Lägg till person</h3>
    <input id="pname" placeholder="Namn">
    <p class="muted">Startbelopp (valfritt). + Plus = skyldig dig. − Minus = du skyldig.</p>
    <div class="amountgrid">
      <label class="plusfield">+ Plus
        <input id="pamountPlus" inputmode="decimal" placeholder="t.ex. 500"></label>
      <label class="minusfield">− Minus
        <input id="pamountMinus" inputmode="decimal" placeholder="t.ex. 250"></label>
    </div>
    <label style="display:flex;gap:8px;align-items:center">
      <input id="plongterm" type="checkbox" style="width:auto">
      Långtidsavbetalare (egen sektion)</label>
    <button class="primary" id="ok" style="width:100%">Lägg till</button>`, async () => {
    const name = document.getElementById('pname').value.trim();
    if (!name) { alert('Skriv ett namn.'); return; }
    const p = C.addPerson(ledger, name, Date.now(),
      document.getElementById('plongterm').checked);
    const ore = C.parseSignedOre(
      document.getElementById('pamountPlus').value,
      document.getElementById('pamountMinus').value);
    if (ore) C.addEntry(ledger, p.id, ore, 'Startbelopp');
    await save(); closeSheet(); openPersonId = p.id; render();
  });
}
function changePinDialog() {
  sheet(`<h3>Byt PIN-kod</h3>
    <input id="oldPin" type="password" maxlength="32" placeholder="Nuvarande PIN / lösenord">
    <input id="newPin" type="password" maxlength="32" placeholder="Ny PIN / lösenord (6–32 tecken)">
    <input id="newPin2" type="password" maxlength="32" placeholder="Upprepa ny PIN / lösenord">
    <button class="primary" id="ok" style="width:100%">Byt PIN</button>`, async () => {
    const oldPin = document.getElementById('oldPin').value;
    const a = document.getElementById('newPin').value;
    const b = document.getElementById('newPin2').value;
    if (oldPin !== pin) { alert('Fel nuvarande PIN.'); return; }
    if (!C.isValidNewPin(a)) { alert('Ny PIN/lösenord ska vara 6–32 tecken, bara siffror och bokstäver.'); return; }
    if (a !== b) { alert('PIN-koderna matchar inte.'); return; }
    pin = a; await save(); closeSheet();
    alert('PIN-koden är bytt. Gamla backuper öppnas med gamla PIN-koden.');
  });
}

/* ---------- Backup ---------- */
async function exportBackup() {
  const bytes = await C.encryptLedger(pin, ledger);
  const date = new Date().toISOString().slice(0, 10);
  const filename = `acab-backup-${date}.acab`;
  const file = new File([bytes], filename, { type: 'application/octet-stream' });
  const to = ledger.backupEmail || '';
  let shared = false;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Acab säkerhetskopia',
        text: `Acab säkerhetskopia ${date}. Bifoga till ett mail till dig själv${to ? ' (' + to + ')' : ''}.` });
      shared = true;
    } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (!shared) {
    // Fallback: ladda ner filen + öppna mailutkast (bilaga måste läggas till manuellt)
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent('Acab säkerhetskopia ' + date)}`
      + `&body=${encodeURIComponent('Bifoga filen ' + filename + ' som just laddades ner.')}`;
  }
  ledger.lastBackupAt = Date.now();
  await save(); render();
}
function importBackup(file) {
  sheet(`<h3>Importera backup</h3>
    <p class="muted">Filen: ${esc(file.name)}<br>
    Ange PIN-koden backupen skapades med. Nuvarande lista ersätts helt.</p>
    <input id="impPin" type="password" maxlength="32" placeholder="Backupens PIN / lösenord">
    <button class="primary" id="ok" style="width:100%">Importera</button>`, async () => {
    const impPin = document.getElementById('impPin').value;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const imported = await C.decryptLedger(impPin, bytes);
      if (!confirm(`Importera ${imported.persons.length} personer? Nuvarande lista ersätts.`)) return;
      ledger = imported;
      await save(); closeSheet(); openPersonId = null; tab = 'skulder'; render();
      alert('Backupen är importerad.');
    } catch (e) {
      alert('Kunde inte öppna backupen – fel PIN eller skadad fil.');
    }
  });
}

/* ---------- Start ---------- */
function render() {
  if (!ledger) { renderPin(); return; }
  if (openPersonId) renderPerson();
  else if (tab === 'totalt') renderTotalt();
  else if (tab === 'installningar') renderSettings();
  else renderSkulder();
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
renderPin();
