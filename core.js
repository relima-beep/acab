/* Acab PWA – kärnlogik + kryptering.
   Filformatet är IDENTISKT med Android-appen (Crypto.kt):
     magic "ACAB" (4) | version (1) | salt-längd (1) | salt |
     iv-längd (1) | iv | chiffertext (inkl. GCM-tag)
   PBKDF2-HMAC-SHA256, 120 000 iterationer, AES-256-GCM.
   En .acab-backup från Android kan alltså importeras här och tvärtom.
   Teckenkonvention: saldo > 0 = personen är skyldig MIG.
   Belopp lagras i öre (heltal). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AcabCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ITERATIONS = 120000;

  // ---------- Pengar ----------
  function formatMoney(ore) {
    const neg = ore < 0, abs = Math.abs(ore);
    const kr = Math.floor(abs / 100), o = abs % 100;
    const grouped = String(kr).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    const body = o === 0 ? grouped + ' kr'
      : grouped + ',' + String(o).padStart(2, '0') + ' kr';
    return neg ? '−' + body : body;
  }
  function parseOre(input) {
    let s = String(input).trim().toLowerCase()
      .replace(/kr/g, '').replace(/sek/g, '')
      .replace(/[\s ]/g, '').replace(/−/g, '-');
    if (!s) return null;
    let sign = 1;
    if (s.startsWith('+')) s = s.slice(1);
    else if (s.startsWith('-')) { sign = -1; s = s.slice(1); }
    if (!s) return null;
    if ((s.match(/[,.]/g) || []).length > 1) return null;
    const parts = s.split(/[,.]/);
    if (parts.length > 2) return null;
    if (!/^\d+$/.test(parts[0])) return null;
    const frac = parts.length === 2 ? parts[1] : '';
    if (frac.length > 2 || !/^\d*$/.test(frac)) return null;
    const kr = Number(parts[0]);
    if (kr > 999999999) return null;
    return sign * (kr * 100 + Number((frac + '00').slice(0, 2) || 0));
  }

  // ---------- PIN/lösenord ----------
  // Ny PIN: 6–32 tecken, siffror och/eller bokstäver (inkl. åäö).
  // Gammal PIN under 6 får låsa upp, men ska bytas.
  function isValidNewPin(pin) {
    return typeof pin === 'string' && pin.length >= 6 && pin.length <= 32
      && /^[\p{L}\p{N}]+$/u.test(pin);
  }
  function isWeakLegacyPin(pin) { return String(pin).length < 6; }
  // Två fält: plus ökar skulden till mig, minus minskar den. Exakt ett
  // fält ifyllt; fältet bestämmer tecknet.
  function parseSignedOre(plusInput, minusInput) {
    const plus = String(plusInput || '').trim();
    const minus = String(minusInput || '').trim();
    if ((plus === '') === (minus === '')) return null;
    const ore = parseOre(plus !== '' ? plus : minus);
    if (!ore) return null;
    return plus !== '' ? Math.abs(ore) : -Math.abs(ore);
  }

  // ---------- Ledger ----------
  function emptyLedger() {
    return { v: 1, backupEmail: '', lastBackupAt: 0, persons: [], entries: [] };
  }
  function balanceOre(ledger, personId) {
    return ledger.entries.filter(e => e.personId === personId)
      .reduce((sum, e) => sum + e.amountOre, 0);
  }
  function withBalances(ledger) {
    return ledger.persons.map(p => ({ person: p, balance: balanceOre(ledger, p.id) }));
  }
  // Vanliga listorna undantar långtidsavbetalare; totalerna räknar med alla.
  function owedToMe(ledger) {
    return withBalances(ledger).filter(x => !x.person.longTerm && x.balance > 0)
      .sort((a, b) => b.balance - a.balance);
  }
  function iOwe(ledger) {
    return withBalances(ledger).filter(x => !x.person.longTerm && x.balance < 0)
      .map(x => ({ person: x.person, balance: -x.balance }))
      .sort((a, b) => b.balance - a.balance);
  }
  function longTermPersons(ledger) {
    return withBalances(ledger).filter(x => x.person.longTerm)
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  }
  function longTermNetOre(ledger) {
    return longTermPersons(ledger).reduce((s, x) => s + x.balance, 0);
  }
  function settled(ledger) {
    return withBalances(ledger).filter(x => !x.person.longTerm && x.balance === 0)
      .map(x => x.person)
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase(), 'sv'));
  }
  function totalOwedToMe(ledger) {
    return withBalances(ledger).filter(x => x.balance > 0)
      .reduce((s, x) => s + x.balance, 0);
  }
  function totalIOwe(ledger) {
    return withBalances(ledger).filter(x => x.balance < 0)
      .reduce((s, x) => s - x.balance, 0);
  }
  function netOre(ledger) { return totalOwedToMe(ledger) - totalIOwe(ledger); }
  function entriesFor(ledger, personId) {
    return ledger.entries.filter(e => e.personId === personId)
      .sort((a, b) => b.timestamp - a.timestamp);
  }
  function uid() {
    if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }
  function addPerson(ledger, name, now, longTerm) {
    const p = { id: uid(), name: String(name).trim(),
      createdAt: now || Date.now(), longTerm: !!longTerm };
    ledger.persons.push(p); return p;
  }
  function addEntry(ledger, personId, amountOre, note, now) {
    if (!amountOre) throw new Error('Beloppet får inte vara 0');
    const e = { id: uid(), personId, amountOre,
      note: String(note || '').trim(), timestamp: now || Date.now() };
    ledger.entries.push(e); return e;
  }
  function settle(ledger, personId, now) {
    const bal = balanceOre(ledger, personId);
    if (bal === 0) return null;
    return addEntry(ledger, personId, -bal, 'Skuld avslutad / nollställd', now);
  }
  function deletePerson(ledger, personId) {
    ledger.persons = ledger.persons.filter(p => p.id !== personId);
    ledger.entries = ledger.entries.filter(e => e.personId !== personId);
  }
  function deleteEntry(ledger, entryId) {
    ledger.entries = ledger.entries.filter(e => e.id !== entryId);
  }
  /* Validera/normalisera importerad JSON (samma regler som Android). */
  function ledgerFromJson(text) {
    const root = JSON.parse(text);
    if (!root || typeof root !== 'object') throw new Error('Ogiltig backup');
    const ledger = emptyLedger();
    ledger.backupEmail = typeof root.backupEmail === 'string' ? root.backupEmail : '';
    ledger.lastBackupAt = Number(root.lastBackupAt) || 0;
    for (const p of (Array.isArray(root.persons) ? root.persons : [])) {
      if (p && typeof p.id === 'string' && typeof p.name === 'string')
        // Äldre backuper saknar longTerm -> false (bakåtkompatibelt).
        ledger.persons.push({ id: p.id, name: p.name,
          createdAt: Number(p.createdAt) || 0, longTerm: p.longTerm === true });
    }
    const known = new Set(ledger.persons.map(p => p.id));
    for (const e of (Array.isArray(root.entries) ? root.entries : [])) {
      if (e && typeof e.id === 'string' && known.has(e.personId)
          && Number.isFinite(Number(e.amountOre)))
        ledger.entries.push({ id: e.id, personId: e.personId,
          amountOre: Math.trunc(Number(e.amountOre)),
          note: typeof e.note === 'string' ? e.note : '',
          timestamp: Number(e.timestamp) || 0 });
    }
    return ledger;
  }
  function ledgerToJson(ledger) {
    return JSON.stringify({ v: 1, backupEmail: ledger.backupEmail || '',
      lastBackupAt: ledger.lastBackupAt || 0,
      persons: ledger.persons, entries: ledger.entries });
  }

  // ---------- Kryptering (samma format som Android) ----------
  const subtle = () => {
    if (!globalThis.crypto || !crypto.subtle)
      throw new Error('WebCrypto saknas – appen kräver HTTPS eller localhost.');
    return crypto.subtle;
  };
  async function deriveKey(pin, salt) {
    const base = await subtle().importKey('raw',
      new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
    return subtle().deriveKey(
      { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function encryptBytes(pin, plaintext) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(pin, salt);
    const ct = new Uint8Array(await subtle().encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 }, key, plaintext));
    const out = new Uint8Array(4 + 1 + 1 + salt.length + 1 + iv.length + ct.length);
    let pos = 0;
    out.set([0x41, 0x43, 0x41, 0x42], pos); pos += 4; // ACAB
    out[pos++] = 1;
    out[pos++] = salt.length; out.set(salt, pos); pos += salt.length;
    out[pos++] = iv.length; out.set(iv, pos); pos += iv.length;
    out.set(ct, pos);
    return out;
  }
  async function decryptBytes(pin, data) {
    try {
      if (data.length < 7) throw new Error('x');
      if (!(data[0] === 0x41 && data[1] === 0x43 && data[2] === 0x41 && data[3] === 0x42))
        throw new Error('x');
      let pos = 4;
      if (data[pos++] !== 1) throw new Error('x');
      const saltLen = data[pos++];
      if (saltLen <= 0 || pos + saltLen >= data.length) throw new Error('x');
      const salt = data.slice(pos, pos + saltLen); pos += saltLen;
      const ivLen = data[pos++];
      if (ivLen <= 0 || pos + ivLen >= data.length) throw new Error('x');
      const iv = data.slice(pos, pos + ivLen); pos += ivLen;
      const key = await deriveKey(pin, salt);
      return new Uint8Array(await subtle().decrypt(
        { name: 'AES-GCM', iv, tagLength: 128 }, key, data.slice(pos)));
    } catch (e) {
      throw new Error('Fel PIN eller skadad fil');
    }
  }
  const enc = s => new TextEncoder().encode(s);
  const dec = b => new TextDecoder().decode(b);
  async function encryptLedger(pin, ledger) { return encryptBytes(pin, enc(ledgerToJson(ledger))); }
  async function decryptLedger(pin, bytes) { return ledgerFromJson(dec(await decryptBytes(pin, bytes))); }

  // base64 för localStorage
  function bytesToBase64(bytes) {
    let s = ''; const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk)
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }
  function base64ToBytes(b64) {
    const s = atob(b64); const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  // Spärrtid vid fel PIN (samma trappa som Android)
  function lockoutSeconds(failedAttempts) {
    const steps = [0, 0, 5, 15, 30, 60, 120];
    return steps[Math.min(failedAttempts, steps.length - 1)];
  }
  function backupDue(lastBackupAt, now) {
    return !lastBackupAt || (now - lastBackupAt) > 7 * 24 * 3600 * 1000;
  }

  return { ITERATIONS, formatMoney, parseOre, parseSignedOre,
    isValidNewPin, isWeakLegacyPin, emptyLedger, balanceOre,
    owedToMe, iOwe, longTermPersons, longTermNetOre, settled,
    totalOwedToMe, totalIOwe, netOre, entriesFor,
    addPerson, addEntry, settle, deletePerson, deleteEntry,
    ledgerFromJson, ledgerToJson, encryptBytes, decryptBytes,
    encryptLedger, decryptLedger, bytesToBase64, base64ToBytes,
    lockoutSeconds, backupDue };
});
