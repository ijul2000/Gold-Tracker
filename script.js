/* ==========================================================
   Gold Tracker — script.js
   Letak URL Web App Google Apps Script anda di bawah.
   ========================================================== */
const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbxyxDmfsucyPM9C-WGoliHo-U1LbQy1Txsa8GWggGH_siAsA1w5d2LVDFF4Y68oDw4T/exec', // contoh: https://script.google.com/macros/s/XXXX/exec
  TOKEN: ''                          // mesti sama dengan TOKEN dalam code.gs (kosongkan jika tidak guna)
};

(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = { tx: [], price: 0, priceUpdated: '' };

  /* ---------- Format ---------- */
  const rm = (n) => 'RM ' + (Number(n) || 0).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const gram = (n) => (Number(n) || 0).toLocaleString('en-MY', { maximumFractionDigits: 4 }) + ' g';
  const fmtDate = (s) => { const p = String(s).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : s; };
  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const round2 = (n) => Math.round(n * 100) / 100;

  /* ---------- UI helpers ---------- */
  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('error', isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }
  const setLoading = (on) => { $('loader').hidden = !on; };

  /* ---------- API ---------- */
  const isConfigured = () => /^https:\/\/script\.google\.com\//.test(CONFIG.API_URL);

  async function apiGet() {
    const url = `${CONFIG.API_URL}?action=list&token=${encodeURIComponent(CONFIG.TOKEN)}`;
    const res = await fetch(url);
    return handle(res);
  }

  async function apiPost(payload) {
    // text/plain mengelakkan preflight CORS yang tidak disokong Apps Script
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, token: CONFIG.TOKEN })
    });
    return handle(res);
  }

  async function handle(res) {
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Permintaan gagal');
    return json;
  }

  function applyServerData(json) {
    state.tx = (json.data || []).map((t) => ({
      ...t,
      berat: Number(t.berat),
      hargaPerGram: Number(t.hargaPerGram),
      jumlah: Number(t.jumlah)
    }));
    state.price = Number(json.price?.value) || 0;
    state.priceUpdated = json.price?.updated || '';
    render();
  }

  async function load() {
    if (!isConfigured()) { $('setupBanner').hidden = false; render(); return; }
    setLoading(true);
    try { applyServerData(await apiGet()); }
    catch (e) { toast('Gagal memuat data: ' + e.message, true); }
    finally { setLoading(false); }
  }

  async function mutate(payload, okMsg) {
    if (!isConfigured()) { toast('Sila tetapkan API_URL dalam script.js dahulu', true); return false; }
    setLoading(true);
    try {
      applyServerData(await apiPost(payload));
      toast(okMsg);
      return true;
    } catch (e) {
      toast(e.message, true);
      return false;
    } finally { setLoading(false); }
  }

  /* ---------- Pengiraan portfolio (purata kos wajaran) ---------- */
  function compute() {
    const sorted = [...state.tx].sort((a, b) =>
      a.tarikh.localeCompare(b.tarikh) || String(a.dicipta).localeCompare(String(b.dicipta)));
    let grams = 0, cost = 0, realized = 0, oversold = false;

    for (const t of sorted) {
      if (t.jenis === 'Beli') {
        grams += t.berat; cost += t.jumlah;
      } else {
        const avg = grams > 0 ? cost / grams : 0;
        if (t.berat > grams + 1e-9) oversold = true;
        cost -= avg * t.berat; grams -= t.berat;
        realized += t.jumlah - avg * t.berat;
      }
    }
    if (grams < 1e-9) { grams = 0; cost = 0; }
    const avgCost = grams > 0 ? cost / grams : 0;
    const value = grams * state.price;
    return { sorted, grams, cost, avgCost, value, unrealized: state.price ? value - cost : 0, realized, oversold };
  }

  /* ---------- Render ---------- */
  function setPL(el, n) {
    el.textContent = (n > 0 ? '+' : n < 0 ? '-' : '') + rm(Math.abs(n));
    el.classList.toggle('profit', n > 0);
    el.classList.toggle('loss', n < 0);
  }

  function render() {
    const c = compute();

    $('statGrams').textContent = gram(c.grams);
    $('statAvg').textContent = c.grams > 0 ? `Purata kos ${rm(c.avgCost)} / g` : 'Belum ada emas dalam simpanan';
    $('statCost').textContent = rm(c.cost);
    $('statValue').textContent = state.price ? rm(c.value) : '—';
    setPL($('statUnrealized'), c.unrealized);
    $('statUnrealizedPct').textContent = state.price && c.cost > 0
      ? `${c.unrealized >= 0 ? '+' : ''}${((c.unrealized / c.cost) * 100).toFixed(2)}% daripada kos`
      : (state.price ? '' : 'Masukkan harga semasa');
    setPL($('statRealized'), c.realized);

    if (document.activeElement !== $('priceInput')) $('priceInput').value = state.price ? state.price : '';
    $('priceUpdated').textContent = state.priceUpdated ? `Dikemas kini ${state.priceUpdated}` : 'Belum ditetapkan';

    renderTable(c.sorted);
    renderChart(c.sorted);
    if (c.oversold) toast('Amaran: jumlah jualan melebihi baki emas. Semak rekod anda.', true);
  }

  function renderTable(sorted) {
    const rows = [...sorted].reverse();
    $('countLabel').textContent = rows.length ? `${rows.length} transaksi` : '';
    $('emptyState').hidden = rows.length > 0;
    $('txBody').innerHTML = rows.map((t) => `
      <tr>
        <td>${esc(fmtDate(t.tarikh))}</td>
        <td><span class="tag ${t.jenis === 'Beli' ? 'tag-beli' : 'tag-jual'}">${esc(t.jenis)}</span></td>
        <td>${esc(t.produk)}</td>
        <td class="num">${gram(t.berat)}</td>
        <td class="num">${rm(t.hargaPerGram)}</td>
        <td class="num">${rm(t.jumlah)}</td>
        <td class="note-cell" title="${esc(t.catatan)}">${esc(t.catatan)}</td>
        <td><div class="row-actions">
          <button class="link-btn" data-act="edit" data-id="${esc(t.id)}" type="button">Ubah</button>
          <button class="link-btn danger" data-act="del" data-id="${esc(t.id)}" type="button">Padam</button>
        </div></td>
      </tr>`).join('');
  }

  function renderChart(sorted) {
    const host = $('chart');
    if (sorted.length < 2) {
      host.innerHTML = '<div class="chart-empty">Carta akan muncul selepas anda merekod sekurang-kurangnya dua transaksi.</div>';
      return;
    }
    const W = 600, H = 240, pad = { l: 56, r: 14, t: 14, b: 28 };
    const vals = sorted.map((t) => t.hargaPerGram);
    if (state.price) vals.push(state.price);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (min === max) { min -= 1; max += 1; }
    const span = max - min; min -= span * 0.1; max += span * 0.1;

    const x = (i) => pad.l + (i / (sorted.length - 1)) * (W - pad.l - pad.r);
    const y = (v) => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);

    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = min + ((max - min) * i) / 4, yy = y(v);
      g += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${yy}" y2="${yy}"/>
            <text class="axis-text" x="${pad.l - 8}" y="${yy + 4}" text-anchor="end">${v.toFixed(0)}</text>`;
    }
    const line = sorted.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(t.hargaPerGram).toFixed(1)}`).join(' ');
    const pts = sorted.map((t, i) =>
      `<circle class="${t.jenis === 'Beli' ? 'pt-buy' : 'pt-sell'}" cx="${x(i).toFixed(1)}" cy="${y(t.hargaPerGram).toFixed(1)}" r="5">
         <title>${esc(fmtDate(t.tarikh))} · ${esc(t.jenis)} · ${rm(t.hargaPerGram)}/g</title></circle>`).join('');
    const now = state.price
      ? `<line class="now-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(state.price)}" y2="${y(state.price)}"/>` : '';
    const first = esc(fmtDate(sorted[0].tarikh)), last = esc(fmtDate(sorted[sorted.length - 1].tarikh));

    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
      ${g}${now}<path class="series" d="${line}"/>${pts}
      <text class="axis-text" x="${pad.l}" y="${H - 8}">${first}</text>
      <text class="axis-text" x="${W - pad.r}" y="${H - 8}" text-anchor="end">${last}</text>
    </svg>`;
  }

  /* ---------- Borang ---------- */
  const f = {
    id: $('fId'), date: $('fDate'), product: $('fProduct'),
    weight: $('fWeight'), price: $('fPrice'), total: $('fTotal'), note: $('fNote')
  };
  const getType = () => document.querySelector('input[name="fType"]:checked').value;

  function recalcTotal() {
    const w = parseFloat(f.weight.value), p = parseFloat(f.price.value);
    if (w > 0 && p > 0) f.total.value = round2(w * p).toFixed(2);
  }
  function recalcPrice() {
    const w = parseFloat(f.weight.value), t = parseFloat(f.total.value);
    if (w > 0 && t > 0) f.price.value = round2(t / w).toFixed(2);
  }
  f.weight.addEventListener('input', recalcTotal);
  f.price.addEventListener('input', recalcTotal);
  f.total.addEventListener('input', recalcPrice);

  function resetForm() {
    $('txForm').reset();
    f.id.value = '';
    f.date.value = todayISO();
    $('formTitle').textContent = 'Tambah transaksi';
    $('submitBtn').textContent = 'Simpan transaksi';
    $('cancelEditBtn').hidden = true;
    showError('');
  }
  function showError(msg) { const e = $('formError'); e.textContent = msg; e.hidden = !msg; }

  $('txForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const w = parseFloat(f.weight.value), p = parseFloat(f.price.value), t = parseFloat(f.total.value);
    if (!f.date.value) return showError('Pilih tarikh transaksi.');
    if (!(w > 0)) return showError('Masukkan berat emas lebih daripada 0 gram.');
    if (!(p > 0) || !(t > 0)) return showError('Masukkan harga seunit gram atau jumlah.');
    showError('');

    const editing = !!f.id.value;
    const ok = await mutate({
      action: editing ? 'update' : 'add',
      id: f.id.value,
      tarikh: f.date.value,
      jenis: getType(),
      produk: f.product.value,
      berat: w,
      hargaPerGram: p,
      jumlah: t,
      catatan: f.note.value.trim()
    }, editing ? 'Transaksi dikemas kini' : 'Transaksi disimpan');
    if (ok) resetForm();
  });

  $('cancelEditBtn').addEventListener('click', resetForm);

  $('txBody').addEventListener('click', async (ev) => {
    const btn = ev.target.closest('button[data-act]');
    if (!btn) return;
    const tx = state.tx.find((x) => x.id === btn.dataset.id);
    if (!tx) return;

    if (btn.dataset.act === 'edit') {
      f.id.value = tx.id;
      f.date.value = tx.tarikh;
      document.getElementById(tx.jenis === 'Jual' ? 'typeJual' : 'typeBeli').checked = true;
      if (![...f.product.options].some((o) => o.value === tx.produk)) f.product.add(new Option(tx.produk));
      f.product.value = tx.produk;
      f.weight.value = tx.berat;
      f.price.value = tx.hargaPerGram;
      f.total.value = tx.jumlah;
      f.note.value = tx.catatan || '';
      $('formTitle').textContent = 'Ubah transaksi';
      $('submitBtn').textContent = 'Kemas kini transaksi';
      $('cancelEditBtn').hidden = false;
      $('txForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (confirm(`Padam transaksi ${tx.jenis} ${gram(tx.berat)} pada ${fmtDate(tx.tarikh)}?`)) {
      mutate({ action: 'delete', id: tx.id }, 'Transaksi dipadam');
    }
  });

  /* ---------- Harga semasa ---------- */
  $('savePriceBtn').addEventListener('click', () => {
    const v = parseFloat($('priceInput').value);
    if (!(v > 0)) return toast('Masukkan harga semasa yang sah', true);
    mutate({ action: 'setPrice', value: v }, 'Harga semasa disimpan');
  });
  $('priceInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('savePriceBtn').click(); });
  $('refreshBtn').addEventListener('click', load);

  /* ---------- Mula ---------- */
  f.date.value = todayISO();
  load();
})();
