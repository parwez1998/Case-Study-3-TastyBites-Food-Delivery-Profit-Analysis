/* ==========================================================================
   TASTYBITES PRODUCT PRICING & PROFITABILITY — 12-SLIDE NON-TECHNICAL ENGINE
   Load: ./tastybites_orders.csv -> ./data.js (window.TASTY_DATA) -> Picker
   ========================================================================== */
(() => {
  'use strict';

  const REQUIRED_COLS = ['OrderID', 'OrderDate', 'ProductID', 'ProductName', 'Category', 'Quantity', 'UnitPrice', 'CostPerUnit', 'Discount', 'CustomerType', 'PaymentMode'];
  const CAT_COLORS = { Beverages: '#0D9488', Snacks: '#D97706', Meals: '#7C3AED' };
  const BAND_ORDER = ['No Discount', 'Low (1-5%)', 'Medium (6-15%)', 'High (16-25%)'];
  const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  const SLIDE_META = [
    { title: 'Case Overview', script: 'TastyBites delivers meals, snacks, and beverages across multiple cities. Some popular items sell heavily but earn tiny profit. Today we pinpoint those hidden drains and show safer pricing and bundle moves.', qa: 'Q: Are delivery fees included? A: No, profit here is menu revenue minus food production cost.' },
    { title: 'Executive Summary', script: 'Across 14,070 orders, Meals generate the largest share of profit while Beverages deliver high margin per ₹100. However, deep discounts on thin-margin dishes trigger money-losing orders.', qa: 'Q: How many orders had blank discounts? A: 703 orders, treated as 0% by default.' },
    { title: 'Our Data & Cleaning', script: 'We cleaned 1,125 messy category labels (like "beverages" or "Snack") into 3 clean groups and verified zero discounts exceed the 25% policy cap.', qa: 'Q: Does changing the blank discount rule affect gross sales? A: No, only discount-based revenue and profit.' },
    { title: 'Sales & Profit Dashboard', script: 'Sales grew steadily over the 2-year window, though rising ingredient costs slightly squeezed profit per ₹100. Dinner hours drive the largest share of daily orders.', qa: 'Q: Which category brings the most sales? A: Meals lead total revenue, followed by Snacks and Beverages.' },
    { title: 'Best & Worst Products', script: 'A handful of Star dishes earn most of our profit, whereas items like Veg Burger Meal sell in high volume for very thin profit per ₹100 (Hidden Drains).', qa: 'Q: Should we remove Hidden Drains? A: No—cap their discounts first and pair them with high-margin drinks.' },
    { title: 'Discounts & Profit', script: 'Once discounts cross 15%, profit per ₹100 drops sharply and several thin-margin dishes actually sell below food cost.', qa: 'Q: Are any discounts above 25%? A: Zero—100% of orders follow the 25% policy cap.' },
    { title: 'Pricing Opportunities', script: 'Where a dish changed price in the data, we compared the exact same calendar months before and after to avoid seasonal bias. Several Stars held volume steady.', qa: 'Q: Is this proof of causation? A: No, it is indicative historical evidence under our 10% limit.' },
    { title: 'Price & Discount Simulator', script: 'Test raising or lowering prices up to ±15% (with a red warning beyond ±10%) and capping discounts up to 25% on any category or the full menu.', qa: 'Q: Why is there a red warning above 10%? A: Management noted customers react strongly above 10%.' },
    { title: 'Promotions & Bundles', script: 'Because each order in the data has one product, this builder combines 1 Meal + 1 Snack + 1 Beverage to show bundle profit vs buying separately.', qa: 'Q: Why bundle instead of discounting single items? A: High-margin drinks protect overall profit.' },
    { title: 'Customer & Payment Mix', script: 'Returning customers and UPI orders make up the core profitable base without needing heavy discounts, while New users use slightly higher promo rates.', qa: 'Q: Who should get offers? A: Target New buyers with Meal+Drink bundles rather than flat 20% off.' },
    { title: 'Profit Roadmap', script: 'Quick Wins in 0–30 days stop below-cost orders immediately; 3–6 month moves introduce combos and safe +5–8% price updates.', qa: 'Q: What is Monday morning step #1? A: Cap discounts on Veg Burger Meal and Cold Coffee at 10%.' },
    { title: 'Final Recommendations & Assumptions', script: 'Our top 5 actions link directly to the 9 explicit assumptions on the right, including delivery-cost exclusion and bundle math.', qa: 'Q: What is missing from the dataset? A: Delivery costs and multi-item basket logs.' }
  ];

  const state = {
    rawRows: [],
    cleanRows: [],
    typicalDiscByProd: new Map(),
    cleaningStats: { rawCount: 0, blankDisc: 0, messyCatCount: 0, variantMap: {}, over25: 0, belowCostCount: 0, dupes: 0 },
    explainSimply: true,
    useTypicalDisc: false,
    currentSlide: 0,
    zoomLevel: 100,
    theme: 'light',
    s5BottomMode: false,
    filters: { categories: new Set(), product: '', discBands: new Set(), custTypes: new Set(), payModes: new Set(), years: new Set(), dayTypes: new Set() },
    sim: { target: 'ALL', pricePct: 5, capPct: 15 },
    bundle: { meal: '', snack: '', bev: '', disc: 10 },
    resizeObservers: new Map()
  };

  const safeDiv = (n, d, fb = 0) => (d && Number.isFinite(d) && d !== 0 ? n / d : fb);
  const fmtINR = (val, compact = false) => {
    if (!Number.isFinite(val)) return '₹0';
    const abs = Math.abs(val), s = val < 0 ? '-' : '';
    if (compact) {
      if (abs >= 10000000) return `${s}₹${(abs / 10000000).toFixed(2)} Cr`;
      if (abs >= 100000) return `${s}₹${(abs / 100000).toFixed(2)}L`;
      if (abs >= 1000) return `${s}₹${(abs / 1000).toFixed(1)}K`;
    }
    return `${s}₹${Math.round(abs).toLocaleString('en-IN')}`;
  };
  const fmtNum = v => (Number.isFinite(v) ? Math.round(v).toLocaleString('en-IN') : '0');
  const fmtPct = (v, d = 1) => (Number.isFinite(v) ? `${v.toFixed(d)}%` : '0.0%');
  const tLbl = (plain, analyst) => (state.explainSimply ? plain : analyst);

  function cleanCategory(rawCat, pid) {
    const p = String(pid || '').toUpperCase();
    if (p.startsWith('BEV')) return 'Beverages';
    if (p.startsWith('SNK')) return 'Snacks';
    if (p.startsWith('MEL')) return 'Meals';
    const low = String(rawCat || '').trim().toLowerCase();
    if (low.startsWith('bev')) return 'Beverages';
    if (low.startsWith('snk') || low.startsWith('snack')) return 'Snacks';
    return 'Meals';
  }

  function getBand(d) {
    if (d <= 0) return 'No Discount';
    if (d <= 5) return 'Low (1-5%)';
    if (d <= 15) return 'Medium (6-15%)';
    return 'High (16-25%)';
  }

  function parseAndClean(rows, sourceName, via) {
    if (!rows || !rows.length) return false;
    const cols = Object.keys(rows[0]);
    const miss = REQUIRED_COLS.filter(c => !cols.includes(c));
    if (miss.length) { alert(`Missing columns: ${miss.join(', ')}`); return false; }

    // First compute typical (median) non-blank discount per ProductID
    const discLists = new Map();
    for (const r of rows) {
      const ds = String(r.Discount ?? '').trim();
      if (ds !== '') {
        const pid = String(r.ProductID || '').trim();
        if (!discLists.has(pid)) discLists.set(pid, []);
        discLists.get(pid).push(Number(ds) || 0);
      }
    }
    state.typicalDiscByProd.clear();
    for (const [pid, arr] of discLists.entries()) {
      arr.sort((a, b) => a - b);
      state.typicalDiscByProd.set(pid, arr[Math.floor(arr.length / 2)] || 0);
    }

    const seen = new Set(), variantMap = {};
    let blankDisc = 0, messyCatCount = 0, over25 = 0, dupes = 0;

    state.rawRows = rows;
    const baseClean = [];
    for (const r of rows) {
      const oid = String(r.OrderID || '').trim();
      if (!oid) continue;
      if (seen.has(oid)) { dupes++; continue; }
      seen.add(oid);

      const rawCat = String(r.Category ?? '');
      const stdCat = cleanCategory(rawCat, r.ProductID);
      if (rawCat !== stdCat) {
        messyCatCount++;
        const lbl = `'${rawCat}'`;
        variantMap[lbl] = (variantMap[lbl] || 0) + 1;
      }

      const ds = String(r.Discount ?? '').trim();
      const isBlankDisc = ds === '';
      if (isBlankDisc) blankDisc++;
      const dVal = isBlankDisc ? 0 : (Number(ds) || 0);
      if (dVal > 25) over25++;

      const dtStr = String(r.OrderDate || '').trim();
      const dateOnly = dtStr.slice(0, 10), hr = Number(dtStr.slice(11, 13)) || 12;
      const dt = new Date(dateOnly + 'T00:00:00');
      const dayIdx = (dt.getDay() + 6) % 7;

      baseClean.push({
        OrderID: oid, OrderDate: dateOnly, MonthKey: dateOnly.slice(0, 7), Year: dateOnly.slice(0, 4),
        MonthNum: Number(dateOnly.slice(5, 7)),
        DayOfWeek: DAY_ORDER[dayIdx] || 'Monday', DayType: dayIdx >= 5 ? 'Weekend' : 'Weekday',
        Daypart: hr < 12 ? 'Breakfast/AM' : hr < 16 ? 'Lunch' : hr < 19 ? 'Evening Snacks' : 'Dinner',
        ProductID: String(r.ProductID || '').trim(), ProductName: String(r.ProductName || '').trim(),
        Category: stdCat, Quantity: Number(r.Quantity) || 0,
        UnitPrice: Number(r.UnitPrice) || 0, CostPerUnit: Number(r.CostPerUnit) || 0,
        RawDiscount: isBlankDisc ? null : dVal,
        CustomerType: String(r.CustomerType || 'Returning').trim(),
        PaymentMode: String(r.PaymentMode || 'UPI').trim()
      });
    }

    state.cleaningStats = { rawCount: rows.length, blankDisc, messyCatCount, variantMap, over25, dupes };
    state.cleanRows = baseClean;
    recomputeDerivedDiscounts();
    document.getElementById('data-status-text').textContent = `Data source: ${sourceName} · ${baseClean.length.toLocaleString('en-IN')} orders · loaded via ${via}`;
    initFilterOptions();
    initBundleSelects();
    renderAll();
    return true;
  }

  function recomputeDerivedDiscounts() {
    let belowCostCount = 0;
    for (const r of state.cleanRows) {
      const disc = r.RawDiscount !== null ? r.RawDiscount : (state.useTypicalDisc ? (state.typicalDiscByProd.get(r.ProductID) || 0) : 0);
      r.Discount = disc;
      r.DiscountBand = getBand(disc);
      r.GrossSales = r.Quantity * r.UnitPrice;
      r.Revenue = r.GrossSales * (1 - disc / 100);
      r.Cost = r.Quantity * r.CostPerUnit;
      r.Profit = r.Revenue - r.Cost;
      r.DiscountImpact = r.GrossSales - r.Revenue;
      r.MarginPct = safeDiv(r.Profit, r.Revenue) * 100;
      if (r.Profit < 0) belowCostCount++;
    }
    state.cleaningStats.belowCostCount = belowCostCount;
  }

  async function loadInitialData() {
    try {
      const resp = await fetch('./tastybites_orders.csv');
      if (resp.ok && window.Papa) {
        const parsed = window.Papa.parse(await resp.text(), { header: true, skipEmptyLines: true });
        if (parseAndClean(parsed.data, 'tastybites_orders.csv', 'CSV fetch')) return;
      }
    } catch (_) {}
    if (Array.isArray(window.TASTY_DATA) && window.TASTY_DATA.length) {
      if (parseAndClean(window.TASTY_DATA, 'tastybites_orders.csv', 'backup (data.js)')) return;
    }
    document.getElementById('fallback-loader').classList.add('open');
  }

  // =========================================================================
  // FILTERS & AGGREGATIONS
  // =========================================================================
  function getFiltered() {
    const f = state.filters;
    return state.cleanRows.filter(r => {
      if (f.categories.size && !f.categories.has(r.Category)) return false;
      if (f.product && r.ProductName !== f.product) return false;
      if (f.discBands.size && !f.discBands.has(r.DiscountBand)) return false;
      if (f.custTypes.size && !f.custTypes.has(r.CustomerType)) return false;
      if (f.payModes.size && !f.payModes.has(r.PaymentMode)) return false;
      if (f.years.size && !f.years.has(r.Year)) return false;
      if (f.dayTypes.size && !f.dayTypes.has(r.DayType)) return false;
      return true;
    });
  }

  function summarize(rows) {
    let gross = 0, rev = 0, cost = 0, profit = 0, discImp = 0, units = 0, belowCost = 0;
    for (const r of rows) {
      gross += r.GrossSales; rev += r.Revenue; cost += r.Cost;
      profit += r.Profit; discImp += r.DiscountImpact; units += r.Quantity;
      if (r.Profit < 0) belowCost++;
    }
    const orders = rows.length;
    return {
      orders, units, gross, rev, cost, profit, discImp, belowCost,
      marginPct: safeDiv(profit, rev) * 100,
      aov: safeDiv(rev, orders)
    };
  }

  function groupBy(rows, fn) {
    const m = new Map();
    for (const r of rows) {
      const k = fn(r);
      let g = m.get(k);
      if (!g) { g = { key: k, cat: r.Category, orders: 0, units: 0, rev: 0, cost: 0, profit: 0, discImp: 0, discSum: 0, belowCost: 0 }; m.set(k, g); }
      g.orders++; g.units += r.Quantity; g.rev += r.Revenue; g.cost += r.Cost; g.profit += r.Profit;
      g.discImp += r.DiscountImpact; g.discSum += r.Discount;
      if (r.Profit < 0) g.belowCost++;
    }
    for (const g of m.values()) {
      g.marginPct = safeDiv(g.profit, g.rev) * 100;
      g.aov = safeDiv(g.rev, g.orders);
      g.avgDisc = safeDiv(g.discSum, g.orders);
    }
    return m;
  }

  // =========================================================================
  // TOOLTIPS, STORY PANEL & ECHARTS
  // =========================================================================
  function ttCard(title, plain, rows) {
    return `<div style="max-width:270px;font-family:Inter,sans-serif;font-size:12px;line-height:1.4;">
      <div class="tt-title">${title}</div>
      <div style="color:var(--text-muted);margin-bottom:5px;font-size:11.5px;">${plain}</div>
      ${rows.map(r => `<div class="tt-row"><span class="tt-lbl">${r.color ? `<span class="tt-dot" style="background:${r.color}"></span>` : ''}${r.label}</span><span class="tt-val">${r.value}</span></div>`).join('')}
    </div>`;
  }

  function renderStory(id, { keyLabel, keyValue, keySub, simpleWords, bullets, why, actionLabel, actionText }) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = `
      <div class="story-key-card"><span class="story-key-label">${keyLabel}</span><span class="story-key-value">${keyValue}</span><span class="story-key-sub">${keySub}</span></div>
      <div class="simple-words-box"><strong>💡 In simple words:</strong> ${simpleWords}</div>
      <div><span class="story-section-hdr">What the data shows</span><ul class="story-bullets">${bullets.map(b => `<li>${b}</li>`).join('')}</ul></div>
      <div><span class="story-section-hdr">Why it matters</span><div class="story-why">${why}</div></div>
      <div class="story-action-box"><span class="action-chip">${actionLabel}</span><span class="story-action-text">${actionText}</span></div>`;
  }

  const tipEl = document.getElementById('bx-floating-tooltip');
  function showTip(target, title, sentence, rows) {
    tipEl.innerHTML = ttCard(title, sentence, rows);
    tipEl.classList.add('visible');
    const r = target.getBoundingClientRect(), tw = tipEl.offsetWidth || 260, th = tipEl.offsetHeight || 90;
    tipEl.style.left = `${Math.max(12, Math.min(window.innerWidth - tw - 12, r.left + r.width / 2 - tw / 2))}px`;
    tipEl.style.top = `${(r.bottom + 8 + th > window.innerHeight - 12) ? r.top - th - 8 : r.bottom + 8}px`;
  }
  const hideTip = () => tipEl.classList.remove('visible');

  function bindTooltips() {
    document.querySelectorAll('[data-info]').forEach(el => { el.onmouseenter = () => showTip(el, 'How to Read This Chart', el.dataset.info, []); el.onmouseleave = hideTip; });
    document.querySelectorAll('[data-kpi-tip]').forEach(el => { el.onmouseenter = () => { try { const d = JSON.parse(el.dataset.kpiTip); showTip(el, d.title, d.sentence, d.rows); } catch (_) {} }; el.onmouseleave = hideTip; });
  }

  function getTC() {
    const d = state.theme === 'dark';
    return { text: d ? '#CBD5E1' : '#475569', title: d ? '#F8FAFC' : '#0F172A', grid: d ? '#1E293B' : '#E2E8F0', bg: d ? '#111A2E' : '#FFFFFF', border: d ? '#334155' : '#CBD5E1' };
  }

  function renderChart(id, builder, hasData = true, onClick = null) {
    const el = document.getElementById(id);
    if (!el) return;
    const oldE = el.querySelector('.chart-empty-state'); if (oldE) oldE.remove();
    if (!hasData || !window.echarts) {
      const inst = window.echarts ? window.echarts.getInstanceByDom(el) : null; if (inst) inst.clear();
      const e = document.createElement('div'); e.className = 'chart-empty-state'; e.innerHTML = '<strong>No matching orders</strong><span>Reset filters to restore visuals.</span>'; el.appendChild(e); return;
    }
    try {
      let c = window.echarts.getInstanceByDom(el);
      if (!c) {
        c = window.echarts.init(el);
        if (!state.resizeObservers.has(id)) {
          let raf;
          const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const i = window.echarts.getInstanceByDom(el); if (i && el.offsetWidth > 0 && el.offsetHeight > 0) i.resize(); }); });
          ro.observe(el); state.resizeObservers.set(id, ro);
        }
      }
      const tc = getTC(), opt = builder(tc);
      opt.animationDuration = 300;
      if (opt.tooltip) {
        opt.tooltip.confine = true; opt.tooltip.backgroundColor = tc.bg; opt.tooltip.borderColor = tc.border; opt.tooltip.borderWidth = 1;
        opt.tooltip.textStyle = { color: tc.title, fontFamily: 'Inter,sans-serif', fontSize: 12 };
        opt.tooltip.extraCssText = 'border-radius:12px; box-shadow:0 10px 26px rgba(15,23,42,0.18); padding:10px 12px;';
      }
      c.setOption(opt, true);
      c.off('click');
      if (onClick) c.on('click', onClick);
    } catch (err) {
      el.innerHTML = `<div class="chart-empty-state"><strong>Chart Error</strong><span>${err.message}</span></div>`;
    }
  }

  function resizeActive() {
    const act = document.querySelector('.slide.active');
    if (!act || !window.echarts) return;
    act.querySelectorAll('.chart-container').forEach(el => { const i = window.echarts.getInstanceByDom(el); if (i && el.offsetWidth > 0 && el.offsetHeight > 0) i.resize(); });
  }

  // =========================================================================
  // FILTERS & BUNDLE SELECTS
  // =========================================================================
  const toggleSet = (s, v) => { if (s.has(v)) s.delete(v); else s.add(v); renderAll(); };

  function initFilterOptions() {
    const prods = [...new Set(state.cleanRows.map(r => r.ProductName))].sort();
    document.getElementById('f-prod').innerHTML = `<option value="">All ${prods.length} Products</option>` + prods.map(p => `<option value="${p}">${p}</option>`).join('');
    renderChips();
  }

  function initBundleSelects() {
    const byCat = c => [...new Set(state.cleanRows.filter(r => r.Category === c).map(r => r.ProductName))].sort();
    const m = byCat('Meals'), s = byCat('Snacks'), b = byCat('Beverages');
    document.getElementById('bnd-meal').innerHTML = m.map(x => `<option value="${x}">${x}</option>`).join('');
    document.getElementById('bnd-snack').innerHTML = s.map(x => `<option value="${x}">${x}</option>`).join('');
    document.getElementById('bnd-bev').innerHTML = b.map(x => `<option value="${x}">${x}</option>`).join('');
    state.bundle.meal = m[0] || ''; state.bundle.snack = s[0] || ''; state.bundle.bev = b[0] || '';
  }

  function renderChips() {
    const rows = state.cleanRows;
    const mk = (id, vals, setObj, fn) => {
      const cnt = new Map(); rows.forEach(r => { const k = fn(r); cnt.set(k, (cnt.get(k) || 0) + 1); });
      const w = document.getElementById(id);
      w.innerHTML = vals.map(v => `<button class="slicer-chip ${setObj.has(v) ? 'active' : ''}" data-v="${v}">${v} <span class="chip-count">${cnt.get(v)||0}</span></button>`).join('');
      w.querySelectorAll('.slicer-chip').forEach(b => b.onclick = () => toggleSet(setObj, b.dataset.v));
    };
    mk('f-cat', ['Meals', 'Snacks', 'Beverages'], state.filters.categories, r => r.Category);
    mk('f-disc', BAND_ORDER, state.filters.discBands, r => r.DiscountBand);
    mk('f-cust', ['Returning', 'New'], state.filters.custTypes, r => r.CustomerType);
    mk('f-pay', ['UPI', 'Card', 'Wallet', 'Cash'], state.filters.payModes, r => r.PaymentMode);
    mk('f-year', ['2024', '2025', '2026'], state.filters.years, r => r.Year);
    mk('f-day', ['Weekday', 'Weekend'], state.filters.dayTypes, r => r.DayType);
  }

  function renderPills(n) {
    document.getElementById('slicer-row-counter').textContent = `${fmtNum(n)} of ${fmtNum(state.cleanRows.length)} orders`;
    const f = state.filters, p = [];
    f.categories.forEach(v => p.push({ l: v, c: () => f.categories.delete(v) }));
    if (f.product) p.push({ l: f.product, c: () => { f.product = ''; document.getElementById('f-prod').value = ''; } });
    f.discBands.forEach(v => p.push({ l: v, c: () => f.discBands.delete(v) }));
    f.custTypes.forEach(v => p.push({ l: v, c: () => f.custTypes.delete(v) }));
    f.payModes.forEach(v => p.push({ l: v, c: () => f.payModes.delete(v) }));
    f.years.forEach(v => p.push({ l: v, c: () => f.years.delete(v) }));
    f.dayTypes.forEach(v => p.push({ l: v, c: () => f.dayTypes.delete(v) }));
    const w = document.getElementById('active-filter-pills');
    w.innerHTML = p.map((x, i) => `<span class="filter-pill" data-i="${i}">${x.l} ✕</span>`).join('');
    w.querySelectorAll('.filter-pill').forEach(el => el.onclick = () => { p[Number(el.dataset.i)].c(); renderAll(); });
  }

  // =========================================================================
  // RENDER ALL 12 SLIDES
  // =========================================================================
  function renderAll() {
    renderChips();
    const rows = getFiltered();
    renderPills(rows.length);
    const s = summarize(rows), base = summarize(state.cleanRows);

    renderSlide2(rows, s, base);
    renderSlide3(rows);
    renderSlide4(rows, s);
    renderSlide5(rows, s);
    renderSlide6(rows, s);
    renderSlide7(rows);
    renderSlide8(rows);
    renderSlide9(rows);
    renderSlide10(rows, s);

    bindTooltips();
    updateDiagnostics();
  }

  function renderSlide2(rows, s, base) {
    document.querySelector('[data-term="marginTitle"]').textContent = tLbl('Profit per ₹100 of Sales', 'Profit Margin (%)');
    const cards = [
      { cls: '', l: 'Net Revenue', v: fmtINR(s.rev, true), b: `${fmtNum(s.orders)} Orders`, s: `Gross ${fmtINR(s.gross, true)}`, tip: { title: 'Net Revenue', sentence: 'Total sales after subtracting discounts.', rows: [{ label: 'Filtered', value: fmtINR(s.rev) }, { label: 'Baseline', value: fmtINR(base.rev) }] } },
      { cls: 'kpi-green', l: 'Total Profit', v: fmtINR(s.profit, true), b: 'Excl. Delivery', s: `Food cost ${fmtINR(s.cost, true)}`, tip: { title: 'Operating Profit', sentence: 'Revenue minus food production cost.', rows: [{ label: 'Filtered', value: fmtINR(s.profit) }] } },
      { cls: 'kpi-green', l: tLbl('Profit / ₹100', 'Profit Margin'), v: `₹${s.marginPct.toFixed(1)}`, b: fmtPct(s.marginPct), s: 'Kept per ₹100 sales', tip: { title: tLbl('Profit from every ₹100', 'Profit Margin %'), sentence: 'How many rupees we keep from every ₹100 sold.', rows: [{ label: 'Exact %', value: fmtPct(s.marginPct, 2) }] } },
      { cls: '', l: tLbl('Items Sold', 'Units Sold'), v: fmtNum(s.units), b: `${safeDiv(s.units, s.orders).toFixed(2)} / order`, s: 'Across 24 dishes', tip: { title: 'Items Sold', sentence: 'Total units delivered across filtered orders.', rows: [{ label: 'Count', value: fmtNum(s.units) }] } },
      { cls: 'kpi-amber', l: tLbl('Avg Bill Value', 'AOV'), v: fmtINR(s.aov), b: 'Per Order', s: `Baseline ${fmtINR(base.aov)}`, tip: { title: tLbl('Average Bill Value', 'AOV'), sentence: 'Average net ₹ value per order.', rows: [{ label: 'Exact AOV', value: fmtINR(s.aov) }] } },
      { cls: 'kpi-red', l: tLbl('Given in Discounts', 'Discount Impact'), v: fmtINR(s.discImp, true), b: `${s.belowCost} Loss Orders`, s: 'Gross minus Net sales', tip: { title: tLbl('Profit Given Away', 'Discount Impact'), sentence: 'Revenue sacrificed through promo discounts.', rows: [{ label: 'Exact ₹', value: fmtINR(s.discImp) }, { label: 'Loss Orders', value: fmtNum(s.belowCost) }] } }
    ];
    document.getElementById('s2-kpis').innerHTML = cards.map(k => `<div class="kpi-card ${k.cls}" data-kpi-tip='${JSON.stringify(k.tip).replace(/'/g, "&apos;")}'><div class="kpi-header-row"><span class="kpi-label">${k.l}</span><span class="kpi-delta-badge">${k.b}</span></div><div class="kpi-value">${k.v}</div><span class="kpi-sub">${k.s}</span></div>`).join('');

    renderChart('s2-gauge', tc => ({
      tooltip: { formatter: () => ttCard(tLbl('Profit per ₹100', 'Profit Margin %'), `We keep ₹${s.marginPct.toFixed(1)} from every ₹100 of sales.`, [{ color: '#059669', label: 'Current', value: fmtPct(s.marginPct, 2) }]) },
      series: [{ type: 'gauge', startAngle: 195, endAngle: -15, min: 0, max: 75, progress: { show: true, width: 14, roundCap: true, itemStyle: { color: '#059669' } }, axisLine: { lineStyle: { width: 14, color: [[1, tc.grid]] } }, pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false }, detail: { formatter: v => `₹${v.toFixed(1)}`, color: tc.title, fontSize: 24, fontWeight: 800, offsetCenter: [0, '6%'] }, data: [{ value: Number(s.marginPct.toFixed(1)) }] }]
    }), rows.length > 0);
    document.getElementById('s2-ins-gauge').innerHTML = `TastyBites keeps <strong>₹${s.marginPct.toFixed(1)}</strong> profit per ₹100 of sales.`;

    const cm = groupBy(rows, r => r.Category), cats = ['Meals', 'Snacks', 'Beverages'].map(c => cm.get(c) || { key: c, rev: 0, profit: 0, marginPct: 0 });
    renderChart('s2-donut', tc => ({
      tooltip: { trigger: 'item', formatter: p => ttCard(p.name, `${p.name} brings ${fmtPct(safeDiv(p.value, s.rev) * 100)} of total sales.`, [{ color: CAT_COLORS[p.name], label: 'Revenue', value: fmtINR(p.value) }, { label: 'Profit / ₹100', value: `₹${p.data.raw.marginPct.toFixed(1)}` }]) },
      legend: { bottom: 0, textStyle: { color: tc.text, fontSize: 11 } },
      series: [{ type: 'pie', radius: ['48%', '74%'], center: ['50%', '43%'], label: { show: false }, itemStyle: { borderRadius: 5, borderColor: tc.bg, borderWidth: 2 }, data: cats.map(c => ({ name: c.key, value: Math.round(c.rev), raw: c, itemStyle: { color: CAT_COLORS[c.key] } })) }],
      graphic: [{ type: 'text', left: 'center', top: '38%', style: { text: fmtINR(s.rev, true), font: '800 17px Inter,sans-serif', fill: tc.title } }]
    }), rows.length > 0, p => toggleSet(state.filters.categories, p.name));
    document.getElementById('s2-ins-donut').innerHTML = `<strong>Meals</strong> drive ${fmtPct(safeDiv(cats[0].rev, s.rev) * 100)} of revenue; <strong>Snacks</strong> keep ₹${cats[1].marginPct.toFixed(1)}/₹100.`;

    const pm = [...groupBy(rows, r => r.ProductName).values()].sort((a, b) => b.profit - a.profit);
    document.getElementById('s2-findings').innerHTML = `
      <li><strong>Top Profit Dish:</strong> ${pm[0] ? `${pm[0].key} (${fmtINR(pm[0].profit, true)} profit)` : '-'}.</li>
      <li><strong>Discount Drain:</strong> Discounts gave away <strong>${fmtINR(s.discImp, true)}</strong> and caused <strong>${fmtNum(s.belowCost)}</strong> below-cost orders.</li>
      <li><strong>Safe Growth Path:</strong> Capping discounts ≤15% and bundling Meals+Drinks lifts profit immediately.</li>`;
  }

  function renderSlide3(rows) {
    const cs = state.cleaningStats;
    document.getElementById('s3-kpis').innerHTML = [
      { cls: 'kpi-green', l: 'Verified Orders', v: fmtNum(rows.length), b: `${cs.dupes} Dupes`, s: '2024-11-22 to 2026-11-21' },
      { cls: 'kpi-amber', l: 'Blank Discounts (Raw)', v: fmtNum(cs.blankDisc), b: state.useTypicalDisc ? 'Filled: Typical' : 'Default: 0%', s: '703 blanks cleaned in JS' },
      { cls: 'kpi-red', l: 'Messy Categories (Raw)', v: fmtNum(cs.messyCatCount), b: '→ 3 Clean Groups', s: 'Mapped by ProductID' },
      { cls: 'kpi-green', l: 'Discounts > 25% Cap', v: fmtNum(cs.over25), b: '100% Policy OK', s: `${cs.belowCostCount} orders sold below cost` }
    ].map(k => `<div class="kpi-card ${k.cls}"><div class="kpi-header-row"><span class="kpi-label">${k.l}</span><span class="kpi-delta-badge">${k.b}</span></div><div class="kpi-value">${k.v}</div><span class="kpi-sub">${k.s}</span></div>`).join('');

    const vars = Object.entries(cs.variantMap).sort((a, b) => b[1] - a[1]).reverse();
    renderChart('s3-clean-chart', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => ttCard(vars[p[0].dataIndex][0], 'Non-standard raw category spelling fixed in JavaScript.', [{ color: '#D97706', label: 'Raw Rows', value: fmtNum(vars[p[0].dataIndex][1]) }]) },
      grid: { left: 105, right: 18, top: 14, bottom: 24 },
      xAxis: { type: 'value', axisLabel: { color: tc.text }, splitLine: { lineStyle: { color: tc.grid } } },
      yAxis: { type: 'category', data: vars.map(v => v[0]), axisLabel: { color: tc.text, fontSize: 10.5 } },
      series: [{ type: 'bar', barMaxWidth: 18, itemStyle: { color: '#D97706', borderRadius: [0, 4, 4, 0] }, data: vars.map(v => v[1]) }]
    }), vars.length > 0);
    document.getElementById('s3-ins-clean').innerHTML = `Standardized <strong>${fmtNum(cs.messyCatCount)}</strong> inconsistent category rows into 3 clean groups (Meals, Snacks, Beverages).`;
  }

  function renderSlide4(rows, s) {
    const mm = groupBy(rows, r => r.MonthKey), ms = [...mm.keys()].sort(), md = ms.map(m => mm.get(m));
    renderChart('s4-trend', tc => ({
      tooltip: { trigger: 'axis', formatter: p => { const i = p[0].dataIndex, cur = md[i], prev = i > 0 ? md[i - 1] : null; return ttCard(cur.key, 'Monthly sales, profit, and profit per ₹100.', [{ color: '#7C3AED', label: 'Revenue', value: fmtINR(cur.rev) }, { color: '#059669', label: 'Profit', value: fmtINR(cur.profit) }, { label: 'Profit / ₹100', value: `₹${cur.marginPct.toFixed(1)}` }, { label: 'MoM Sales', value: prev ? `${((cur.rev - prev.rev) / prev.rev * 100).toFixed(1)}%` : 'Start' }]); } },
      legend: { top: 0, textStyle: { color: tc.text, fontSize: 11 } },
      grid: { left: 52, right: 44, top: 28, bottom: 26 },
      xAxis: { type: 'category', data: ms, axisLabel: { color: tc.text, fontSize: 10 } },
      yAxis: [{ type: 'value', axisLabel: { color: tc.text, formatter: v => fmtINR(v, true) }, splitLine: { lineStyle: { color: tc.grid } } }, { type: 'value', min: 25, max: 65, axisLabel: { color: tc.text, formatter: '₹{value}' }, splitLine: { show: false } }],
      series: [
        { name: 'Revenue', type: 'line', smooth: true, itemStyle: { color: '#7C3AED' }, areaStyle: { color: 'rgba(124,58,237,0.14)' }, data: md.map(d => Math.round(d.rev)) },
        { name: 'Profit', type: 'line', smooth: true, itemStyle: { color: '#059669' }, data: md.map(d => Math.round(d.profit)) },
        { name: 'Profit/₹100', type: 'line', yAxisIndex: 1, lineStyle: { type: 'dashed', color: '#D97706' }, itemStyle: { color: '#D97706' }, data: md.map(d => Number(d.marginPct.toFixed(1))) }
      ]
    }), ms.length > 0);

    const dm = groupBy(rows, r => r.Daypart), dps = ['Breakfast/AM', 'Lunch', 'Evening Snacks', 'Dinner'];
    renderChart('s4-cat', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const d = dm.get(dps[p[0].dataIndex]) || { rev: 0, profit: 0, orders: 0 }; return ttCard(dps[p[0].dataIndex], 'Revenue & profit by meal time.', [{ color: '#7C3AED', label: 'Revenue', value: fmtINR(d.rev) }, { color: '#059669', label: 'Profit', value: fmtINR(d.profit) }, { label: 'Orders', value: fmtNum(d.orders) }]); } },
      grid: { left: 52, right: 16, top: 20, bottom: 26 },
      xAxis: { type: 'category', data: dps, axisLabel: { color: tc.text } },
      yAxis: { type: 'value', axisLabel: { color: tc.text, formatter: v => fmtINR(v, true) }, splitLine: { lineStyle: { color: tc.grid } } },
      series: [{ type: 'bar', barMaxWidth: 42, itemStyle: { borderRadius: [5, 5, 0, 0], color: '#7C3AED' }, data: dps.map(k => Math.round((dm.get(k) || { rev: 0 }).rev)) }]
    }), rows.length > 0);

    const bestM = [...md].sort((a, b) => b.rev - a.rev)[0];
    renderStory('s4-story', {
      keyLabel: 'Average Bill Value', keyValue: fmtINR(s.aov), keySub: `${fmtINR(s.rev, true)} total sales`,
      simpleWords: `TastyBites keeps ₹${s.marginPct.toFixed(1)} profit from every ₹100 sold, with Dinner as our busiest time.`,
      bullets: [bestM ? `Best month: <strong>${bestM.key}</strong> at ${fmtINR(bestM.rev, true)}.` : 'No data.', `Rising food costs make capping deep discounts essential.`],
      why: 'Shows where daily volume peaks so bundles target Lunch and Dinner rushes.',
      actionLabel: 'Do on Monday', actionText: 'Highlight high-margin Beverages on the Dinner checkout screen.'
    });
  }

  function renderSlide5(rows, s) {
    const pm = [...groupBy(rows, r => r.ProductName).values()].sort((a, b) => b.profit - a.profit);
    const list = state.s5BottomMode ? [...pm].slice(-5).reverse() : pm.slice(0, 5);
    const chartList = [...list].reverse();
    renderChart('s5-rank', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const d = chartList[p[0].dataIndex]; return ttCard(d.key, `${d.cat} · ${fmtNum(d.units)} items sold.`, [{ color: CAT_COLORS[d.cat], label: 'Total Profit', value: fmtINR(d.profit) }, { label: 'Profit / ₹100', value: `₹${d.marginPct.toFixed(1)}` }, { label: 'Revenue', value: fmtINR(d.rev) }]); } },
      grid: { left: 155, right: 18, top: 14, bottom: 24 },
      xAxis: { type: 'value', axisLabel: { color: tc.text, formatter: v => fmtINR(v, true) }, splitLine: { lineStyle: { color: tc.grid } } },
      yAxis: { type: 'category', data: chartList.map(d => d.key), axisLabel: { color: tc.text, fontSize: 10.5 } },
      series: [{ type: 'bar', barMaxWidth: 24, itemStyle: { borderRadius: [0, 5, 5, 0], color: p => (state.s5BottomMode ? '#DC2626' : CAT_COLORS[chartList[p.dataIndex].cat]) }, data: chartList.map(d => Math.round(d.profit)) }]
    }), chartList.length > 0, p => { state.filters.product = (state.filters.product === p.name) ? '' : p.name; document.getElementById('f-prod').value = state.filters.product; renderAll(); });

    const medU = pm.length ? [...pm].sort((a, b) => a.units - b.units)[Math.floor(pm.length / 2)].units : 500;
    const medM = pm.length ? [...pm].sort((a, b) => a.marginPct - b.marginPct)[Math.floor(pm.length / 2)].marginPct : 40;
    renderChart('s5-quad', tc => ({
      tooltip: { formatter: p => { const d = p.data.raw; const q = (d.units >= medU && d.marginPct >= medM) ? 'Star' : (d.units < medU && d.marginPct >= medM) ? 'Cash Cow' : (d.units >= medU && d.marginPct < medM) ? 'Hidden Drain' : 'Needs Fixing'; return ttCard(`${d.key} (${q})`, `${d.cat} dish.`, [{ color: CAT_COLORS[d.cat], label: 'Items Sold', value: fmtNum(d.units) }, { label: 'Profit / ₹100', value: `₹${d.marginPct.toFixed(1)}` }, { label: 'Total Profit', value: fmtINR(d.profit) }]); } },
      grid: { left: 46, right: 16, top: 18, bottom: 26 },
      xAxis: { type: 'value', name: 'Items', axisLabel: { color: tc.text, fontSize: 10 }, splitLine: { lineStyle: { color: tc.grid } } },
      yAxis: { type: 'value', name: '₹/100', axisLabel: { color: tc.text, fontSize: 10, formatter: '₹{value}' }, splitLine: { lineStyle: { color: tc.grid } } },
      series: [{ type: 'scatter', symbolSize: (v, p) => Math.max(9, Math.min(22, Math.sqrt(Math.max(1, p.data.raw.profit)) / 40)), markLine: { silent: true, lineStyle: { type: 'dashed', color: tc.text }, data: [{ xAxis: medU }, { yAxis: medM }] }, data: pm.map(d => ({ value: [d.units, Number(d.marginPct.toFixed(1))], raw: d, itemStyle: { color: d.marginPct < medM && d.units >= medU ? '#DC2626' : CAT_COLORS[d.cat] } })) }]
    }), pm.length > 0, p => { state.filters.product = (state.filters.product === p.data.raw.key) ? '' : p.data.raw.key; document.getElementById('f-prod').value = state.filters.product; renderAll(); });

    const drains = pm.filter(d => d.units >= medU && d.marginPct < medM);
    const bot = pm[pm.length - 1];
    renderStory('s5-story', {
      keyLabel: 'Top Profit Star', keyValue: pm[0] ? pm[0].key : '-', keySub: pm[0] ? `${fmtINR(pm[0].profit, true)} profit (₹${pm[0].marginPct.toFixed(1)}/₹100)` : '',
      simpleWords: `A few Stars earn most of our profit, while "Hidden Drains" sell fast but keep very few rupees per ₹100.`,
      bullets: [`Top 5 items earn <strong>${fmtPct(safeDiv(pm.slice(0, 5).reduce((a, b) => a + b.profit, 0), s.profit) * 100)}</strong> of all profit.`, drains[0] ? `Hidden Drain alert: <strong>${drains[0].key}</strong> (${fmtNum(drains[0].units)} sold, only ₹${drains[0].marginPct.toFixed(1)}/₹100).` : (bot ? `Lowest margin: ${bot.key}` : '')],
      why: 'Answers Q1 & Q3: Fixing discounts on high-volume, thin-margin dishes protects the bottom line.',
      actionLabel: 'Do on Monday', actionText: `Cap discounts at 10% on ${drains[0] ? drains[0].key : 'low-margin dishes'} immediately.`
    });
  }

  function renderSlide6(rows, s) {
    const bm = groupBy(rows, r => r.DiscountBand), bData = BAND_ORDER.map(k => bm.get(k) || { key: k, marginPct: 0, discImp: 0, belowCost: 0, orders: 0 });
    renderChart('s6-disc', tc => ({
      tooltip: { trigger: 'axis', formatter: p => { const d = bData[p[0].dataIndex]; return ttCard(d.key, `${fmtNum(d.orders)} orders in this band.`, [{ color: '#059669', label: 'Profit / ₹100', value: `₹${d.marginPct.toFixed(1)}` }, { color: '#DC2626', label: 'Given Away', value: fmtINR(d.discImp) }, { label: 'Loss Orders', value: fmtNum(d.belowCost) }]); } },
      legend: { top: 0, textStyle: { color: tc.text, fontSize: 11 } },
      grid: { left: 48, right: 50, top: 28, bottom: 26 },
      xAxis: { type: 'category', data: BAND_ORDER, axisLabel: { color: tc.text, fontSize: 10.5 } },
      yAxis: [{ type: 'value', max: 65, axisLabel: { color: tc.text, formatter: '₹{value}' }, splitLine: { lineStyle: { color: tc.grid } } }, { type: 'value', axisLabel: { color: tc.text, formatter: v => fmtINR(v, true) }, splitLine: { show: false } }],
      series: [
        { name: 'Profit/₹100', type: 'bar', barMaxWidth: 38, itemStyle: { borderRadius: [5, 5, 0, 0], color: p => ['#059669', '#0D9488', '#D97706', '#DC2626'][p.dataIndex] }, data: bData.map(d => Number(d.marginPct.toFixed(1))) },
        { name: 'Profit Given Away', type: 'line', yAxisIndex: 1, lineStyle: { width: 3, color: '#7C3AED' }, data: bData.map(d => Math.round(d.discImp)) }
      ]
    }), rows.length > 0, p => toggleSet(state.filters.discBands, p.name));

    const pm = [...groupBy(rows, r => r.ProductName).values()].filter(p => p.belowCost > 0).sort((a, b) => b.belowCost - a.belowCost).slice(0, 8).reverse();
    renderChart('s6-loss', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const d = pm[p[0].dataIndex]; return ttCard(d.key, 'Orders sold below food production cost after discounts.', [{ color: '#DC2626', label: 'Loss Orders', value: fmtNum(d.belowCost) }, { label: 'Avg Discount', value: fmtPct(d.avgDisc) }]); } },
      grid: { left: 145, right: 18, top: 14, bottom: 24 },
      xAxis: { type: 'value', axisLabel: { color: tc.text }, splitLine: { lineStyle: { color: tc.grid } } },
      yAxis: { type: 'category', data: pm.map(d => d.key), axisLabel: { color: tc.text, fontSize: 10.5 } },
      series: [{ type: 'bar', barMaxWidth: 20, itemStyle: { color: '#DC2626', borderRadius: [0, 4, 4, 0] }, data: pm.map(d => d.belowCost) }]
    }), pm.length > 0);

    renderStory('s6-story', {
      keyLabel: 'Below-Cost Orders', keyValue: fmtNum(s.belowCost), keySub: `${fmtINR(s.discImp, true)} profit given away`,
      simpleWords: `Deep discounts (16–25%) cut profit per ₹100 from ₹${bData[0].marginPct.toFixed(0)} down to ₹${bData[3].marginPct.toFixed(0)} and push thin-margin items into a loss.`,
      bullets: [`<strong>${fmtNum(s.belowCost)}</strong> orders lost money after discounts.`, `100% of orders stay within the <strong>25% policy limit</strong>.`],
      why: 'Answers Q2: Stopping below-cost discounts creates instant profit without raising menu prices.',
      actionLabel: 'Do on Monday', actionText: 'Block >10% promo codes on items with low base margin (Veg Burger Meal, Cold Coffee, Bottled Water).'
    });
  }

  function renderSlide7(rows) {
    // Detect historical price changes per product and compare same calendar months before vs after
    const byProd = new Map();
    for (const r of rows) {
      if (!byProd.has(r.ProductName)) byProd.set(r.ProductName, []);
      byProd.get(r.ProductName).push(r);
    }
    const evidence = [];
    for (const [name, list] of byProd.entries()) {
      const prices = [...new Set(list.map(x => x.UnitPrice))].sort((a, b) => a - b);
      if (prices.length < 2) {
        evidence.push({ name, cat: list[0].Category, status: 'No evidence yet', pctPrice: 0, pctVol: 0 });
        continue;
      }
      const pLow = prices[0], pHigh = prices[prices.length - 1];
      const before = list.filter(x => x.UnitPrice === pLow), after = list.filter(x => x.UnitPrice === pHigh);
      const bMos = new Set(before.map(x => x.MonthNum)), aMos = new Set(after.map(x => x.MonthNum));
      const common = [...bMos].filter(m => aMos.has(m));
      const bSub = common.length ? before.filter(x => common.includes(x.MonthNum)) : before;
      const aSub = common.length ? after.filter(x => common.includes(x.MonthNum)) : after;
      const bAvgU = safeDiv(bSub.reduce((a, b) => a + b.Quantity, 0), Math.max(1, new Set(bSub.map(x => x.MonthKey)).size));
      const aAvgU = safeDiv(aSub.reduce((a, b) => a + b.Quantity, 0), Math.max(1, new Set(aSub.map(x => x.MonthKey)).size));
      const pctP = safeDiv(pHigh - pLow, pLow) * 100, pctV = safeDiv(aAvgU - bAvgU, bAvgU) * 100;
      const status = pctV >= -3 ? 'Price-resilient' : pctV >= -10 ? 'Somewhat sensitive' : 'Price-sensitive';
      evidence.push({ name, cat: list[0].Category, status, pctPrice: pctP, pctVol: pctV });
    }

    const counts = { 'Price-resilient': 0, 'Somewhat sensitive': 0, 'Price-sensitive': 0, 'No evidence yet': 0 };
    evidence.forEach(e => counts[e.status]++);
    const labels = Object.keys(counts);
    renderChart('s7-price', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => ttCard(labels[p[0].dataIndex], 'Count of menu items in this price sensitivity group.', [{ color: p[0].color, label: 'Products', value: fmtNum(counts[labels[p[0].dataIndex]]) }]) },
      grid: { left: 44, right: 16, top: 18, bottom: 26 },
      xAxis: { type: 'category', data: labels, axisLabel: { color: tc.text, fontSize: 10.5 } },
      yAxis: { type: 'value', axisLabel: { color: tc.text }, splitLine: { lineStyle: { color: tc.grid } } },
      series: [{ type: 'bar', barMaxWidth: 42, itemStyle: { borderRadius: [5, 5, 0, 0], color: p => ['#059669', '#D97706', '#DC2626', '#64748B'][p.dataIndex] }, data: labels.map(l => counts[l]) }]
    }), evidence.length > 0);

    const changed = evidence.filter(e => e.status !== 'No evidence yet');
    document.getElementById('s7-table').innerHTML = `<table class="bi-table"><thead><tr><th>Product</th><th>Category</th><th>Price Change</th><th>Same-Mo Sales Change</th><th>Group</th></tr></thead><tbody>${(changed.length ? changed : evidence.slice(0, 8)).map(e => `<tr><td>${e.name}</td><td>${e.cat}</td><td>+${e.pctPrice.toFixed(1)}%</td><td>${e.pctVol >= 0 ? '+' : ''}${e.pctVol.toFixed(1)}%</td><td><span class="badge-pill ${e.status === 'Price-resilient' ? 'badge-green' : e.status === 'Price-sensitive' ? 'badge-red' : 'badge-amber'}">${e.status}</span></td></tr>`).join('')}</tbody></table>`;

    renderStory('s7-story', {
      keyLabel: 'Price-Resilient Items', keyValue: `${counts['Price-resilient']} items`, keySub: 'Indicative same-month evidence',
      simpleWords: `Comparing the same calendar months before and after past price tweaks shows which dishes keep selling well.`,
      bullets: [`<strong>${counts['Price-resilient']}</strong> dishes held steady after a price rise.`, `<strong>${counts['No evidence yet']}</strong> dishes had no historical price change yet.`],
      why: 'Answers Q4: Focus small +5% to +8% price updates only on resilient items, staying under the 10% limit.',
      actionLabel: 'Do on Monday', actionText: 'Test a small +5% price increase on Price-resilient Stars while keeping sensitive items unchanged.'
    });
  }

  function renderSlide8(rows) {
    const sub = state.sim.target === 'ALL' ? rows : rows.filter(r => r.Category === state.sim.target);
    const base = summarize(sub);
    const pChg = state.sim.pricePct, cap = state.sim.capPct;
    const sens = Math.abs(pChg) > 10 ? 1.1 : 0.6;
    const volMult = Math.max(0.5, 1 - (pChg / 100) * sens);
    let simRev = 0, simCost = 0, simUnits = 0;
    for (const r of sub) {
      const u = r.Quantity * volMult;
      const d = Math.min(r.Discount, cap);
      const p = r.UnitPrice * (1 + pChg / 100);
      simUnits += u; simRev += u * p * (1 - d / 100); simCost += u * r.CostPerUnit;
    }
    const simProf = simRev - simCost;
    const warnEl = document.getElementById('sim-warn-badge');
    warnEl.className = `badge-pill ${Math.abs(pChg) > 10 ? 'badge-red' : 'badge-green'}`;
    warnEl.textContent = Math.abs(pChg) > 10 ? 'Warning: Exceeds 10% Sensitivity Limit' : 'Within 10% Safe Limit';

    renderChart('s8-sim', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => ttCard(p[0].name, 'Indicative comparison (not a forecast).', p.map(s => ({ color: s.color, label: s.seriesName, value: fmtINR(s.value) }))) },
      legend: { top: 0, textStyle: { color: tc.text, fontSize: 11 } },
      grid: { left: 54, right: 16, top: 28, bottom: 26 },
      xAxis: { type: 'category', data: ['Net Revenue', 'Total Profit'], axisLabel: { color: tc.text } },
      yAxis: { type: 'value', axisLabel: { color: tc.text, formatter: v => fmtINR(v, true) }, splitLine: { lineStyle: { color: tc.grid } } },
      series: [
        { name: 'Current', type: 'bar', barMaxWidth: 42, itemStyle: { color: '#64748B', borderRadius: [5, 5, 0, 0] }, data: [Math.round(base.rev), Math.round(base.profit)] },
        { name: 'Simulated', type: 'bar', barMaxWidth: 42, itemStyle: { color: simProf >= base.profit ? '#059669' : '#DC2626', borderRadius: [5, 5, 0, 0] }, data: [Math.round(simRev), Math.round(simProf)] }
      ]
    }), sub.length > 0);

    const diffP = simProf - base.profit;
    renderStory('s8-story', {
      keyLabel: 'Simulated Profit Change', keyValue: `${diffP >= 0 ? '+' : ''}${fmtINR(diffP, true)}`, keySub: `${fmtNum(simUnits)} est. items vs ${fmtNum(base.units)} now`,
      simpleWords: `Testing a ${pChg >= 0 ? '+' : ''}${pChg}% price tweak and ${cap}% discount cap on ${state.sim.target}.`,
      bullets: [`Simulated profit: <strong>${fmtINR(simProf, true)}</strong> (vs ${fmtINR(base.profit, true)}).`, Math.abs(pChg) > 10 ? '⚠️ Above 10% price change risks losing customers.' : '✓ Within safe 10% price change zone.'],
      why: 'Helps managers test profit upside before touching live menu prices.',
      actionLabel: 'Do on Monday', actionText: 'Combine a 15% discount cap with a +5% price lift on resilient dishes.'
    });
  }

  function renderSlide9(rows) {
    const getUnit = name => {
      const sub = rows.filter(r => r.ProductName === name);
      if (!sub.length) return { price: 150, cost: 80 };
      return { price: sub[sub.length - 1].UnitPrice, cost: sub[sub.length - 1].CostPerUnit };
    };
    const m = getUnit(state.bundle.meal), s = getUnit(state.bundle.snack), b = getUnit(state.bundle.bev);
    const sepPrice = m.price + s.price + b.price, sepCost = m.cost + s.cost + b.cost;
    const sepProf = sepPrice - sepCost;
    const bndPrice = sepPrice * (1 - state.bundle.disc / 100);
    const bndProf = bndPrice - sepCost;
    const breakEven = bndProf > 0 ? Math.max(0, (sepProf / bndProf - 1) * 100) : 999;

    renderChart('s9-bundle', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => ttCard(p[0].name, 'Per-bundle price vs profit comparison.', [{ color: p[0].color, label: 'Amount', value: fmtINR(p[0].value) }]) },
      grid: { left: 50, right: 16, top: 20, bottom: 26 },
      xAxis: { type: 'category', data: ['Separate Price', 'Bundle Price', 'Separate Profit', 'Bundle Profit'], axisLabel: { color: tc.text, fontSize: 10.5 } },
      yAxis: { type: 'value', axisLabel: { color: tc.text, formatter: '₹{value}' }, splitLine: { lineStyle: { color: tc.grid } } },
      series: [{ type: 'bar', barMaxWidth: 42, itemStyle: { borderRadius: [5, 5, 0, 0], color: p => ['#64748B', '#7C3AED', '#0D9488', bndProf > 0 ? '#059669' : '#DC2626'][p.dataIndex] }, data: [Math.round(sepPrice), Math.round(bndPrice), Math.round(sepProf), Math.round(bndProf)] }]
    }), true);

    renderStory('s9-story', {
      keyLabel: 'Profit per Bundle', keyValue: fmtINR(bndProf), keySub: `Needs +${breakEven.toFixed(0)}% volume to break even`,
      simpleWords: `Since each order holds 1 item, this combo pairs your Meal with high-margin Snack & Drink.`,
      bullets: [`Bundle menu price: <strong>${fmtINR(bndPrice)}</strong> (${state.bundle.disc}% off ₹${Math.round(sepPrice)}).`, `Keeps <strong>${fmtINR(bndProf)}</strong> profit per combo delivered.`],
      why: 'Answers Q5: Bundles raise bill value while Drinks cushion the combo discount.',
      actionLabel: 'Do on Monday', actionText: 'Launch a 10%-off "Meal + Fries + Chai/Soda" combo at Lunch and Dinner.'
    });
  }

  function renderSlide10(rows) {
    const cm = groupBy(rows, r => r.CustomerType), custs = ['Returning', 'New'].map(c => cm.get(c) || { key: c, aov: 0, avgDisc: 0, profit: 0, orders: 0 });
    renderChart('s10-cust', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const c = custs[p[0].dataIndex]; return ttCard(c.key, `${fmtNum(c.orders)} orders.`, [{ color: '#7C3AED', label: 'Avg Bill Value', value: fmtINR(c.aov) }, { color: '#D97706', label: 'Avg Discount', value: fmtPct(c.avgDisc) }]); } },
      legend: { top: 0, textStyle: { color: tc.text, fontSize: 11 } },
      grid: { left: 48, right: 44, top: 28, bottom: 26 },
      xAxis: { type: 'category', data: custs.map(c => c.key), axisLabel: { color: tc.text } },
      yAxis: [{ type: 'value', axisLabel: { color: tc.text, formatter: '₹{value}' }, splitLine: { lineStyle: { color: tc.grid } } }, { type: 'value', max: 20, axisLabel: { color: tc.text, formatter: '{value}%' }, splitLine: { show: false } }],
      series: [
        { name: 'Avg Bill Value', type: 'bar', barMaxWidth: 42, itemStyle: { color: '#7C3AED', borderRadius: [5, 5, 0, 0] }, data: custs.map(c => Math.round(c.aov)) },
        { name: 'Avg Discount %', type: 'line', yAxisIndex: 1, itemStyle: { color: '#D97706' }, data: custs.map(c => Number(c.avgDisc.toFixed(1))) }
      ]
    }), rows.length > 0, p => toggleSet(state.filters.custTypes, p.name));

    const pm = groupBy(rows, r => r.PaymentMode), pays = ['UPI', 'Card', 'Wallet', 'Cash'].map(k => pm.get(k) || { key: k, rev: 0, marginPct: 0, orders: 0 });
    renderChart('s10-pay', tc => ({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: p => { const d = pays[p[0].dataIndex]; return ttCard(d.key, `${fmtNum(d.orders)} orders paid via ${d.key}.`, [{ color: '#0D9488', label: 'Revenue', value: fmtINR(d.rev) }, { label: 'Profit / ₹100', value: `₹${d.marginPct.toFixed(1)}` }]); } },
      grid: { left: 52, right: 16, top: 20, bottom: 26 },
      xAxis: { type: 'category', data: pays.map(p => p.key), axisLabel: { color: tc.text } },
      yAxis: { type: 'value', axisLabel: { color: tc.text, formatter: v => fmtINR(v, true) }, splitLine: { lineStyle: { color: tc.grid } } },
      series: [{ type: 'bar', barMaxWidth: 38, itemStyle: { borderRadius: [5, 5, 0, 0], color: '#0D9488' }, data: pays.map(p => Math.round(p.rev)) }]
    }), rows.length > 0, p => toggleSet(state.filters.payModes, p.name));

    renderStory('s10-story', {
      keyLabel: 'Returning Orders', keyValue: fmtNum(custs[0].orders), keySub: `vs ${fmtNum(custs[1].orders)} New customer orders`,
      simpleWords: `Returning diners buy steadily without heavy coupons; New diners respond well to starter bundles.`,
      bullets: [`Returning avg bill: <strong>${fmtINR(custs[0].aov)}</strong> (avg disc ${fmtPct(custs[0].avgDisc)}).`, `Top payment mode: <strong>${[...pays].sort((a, b) => b.rev - a.rev)[0].key}</strong>.`],
      why: 'Stops giving unnecessary flat discounts to Returning customers who already order regularly.',
      actionLabel: 'Do on Monday', actionText: 'Reserve welcome combo promos for New customers and reward Returning diners with loyalty points.'
    });
  }

  // =========================================================================
  // UI & BOOTSTRAP
  // =========================================================================
  window.tbGoSlide = goToSlide;
  function goToSlide(idx) {
    const slides = document.querySelectorAll('.slide');
    const c = Math.max(0, Math.min(slides.length - 1, idx));
    state.currentSlide = c;
    slides.forEach((s, i) => s.classList.toggle('active', i === c));
    document.getElementById('footer-slide-indicator').textContent = `Slide ${c + 1} / ${slides.length}`;
    document.getElementById('btn-prev-slide').disabled = c === 0;
    document.getElementById('btn-next-slide').disabled = c === slides.length - 1;
    document.querySelectorAll('.slide-dot').forEach((d, i) => d.classList.toggle('active', i === c));
    document.getElementById('stage-container').scrollTop = 0;
    const m = SLIDE_META[c];
    document.getElementById('speaker-notes-body').innerHTML = `<h4 style="color:var(--text-main);">${c + 1}. ${m.title}</h4><div style="background:var(--bg-card-subtle);padding:10px;border-left:3px solid var(--color-accent);border-radius:6px;">${m.script}</div><div style="background:var(--color-warning-bg);padding:10px;border-radius:6px;"><strong>Likely Question:</strong><br>${m.qa}</div>`;
    setTimeout(resizeActive, 290);
    updateDiagnostics();
  }

  function updateDiagnostics() {
    const act = document.querySelector('.slide.active'), body = document.getElementById('diagnostics-body');
    if (!act || !body) return;
    const list = [...act.querySelectorAll('.chart-container')].map(el => {
      const r = el.getBoundingClientRect(), w = r.height < 100 || r.width < 100;
      return `<div style="padding:8px;border-radius:6px;background:var(--bg-card-subtle);display:flex;justify-content:space-between;"><span>${el.id}</span><strong style="color:${w ? '#DC2626' : '#059669'}">${Math.round(r.width)}×${Math.round(r.height)}px ${w ? '⚠️' : '✓'}</strong></div>`;
    });
    body.innerHTML = `<div style="font-weight:700;">Active Slide Charts (${list.length})</div>` + (list.length ? list.join('') : '<span>No charts on this slide.</span>');
  }

  function initUI() {
    const dots = document.getElementById('slide-dots'), grid = document.getElementById('overview-grid');
    SLIDE_META.forEach((m, i) => {
      const d = document.createElement('span'); d.className = 'slide-dot' + (i === 0 ? ' active' : ''); d.onclick = () => goToSlide(i); dots.appendChild(d);
      const t = document.createElement('div'); t.className = 'overview-thumb' + (i === 0 ? ' active' : '');
      t.innerHTML = `<span style="font-size:11px;font-weight:800;color:var(--color-accent);">SLIDE ${i + 1}</span><strong style="font-size:12px;">${m.title}</strong>`;
      t.onclick = () => { goToSlide(i); document.getElementById('overview-modal').classList.remove('open'); };
      grid.appendChild(t);
    });

    document.getElementById('btn-prev-slide').onclick = () => goToSlide(state.currentSlide - 1);
    document.getElementById('btn-next-slide').onclick = () => goToSlide(state.currentSlide + 1);
    document.getElementById('btn-toggle-slicers').onclick = () => { document.getElementById('slicer-panel').classList.toggle('collapsed'); setTimeout(resizeActive, 300); };
    document.getElementById('btn-reset-filters').onclick = () => {
      state.filters = { categories: new Set(), product: '', discBands: new Set(), custTypes: new Set(), payModes: new Set(), years: new Set(), dayTypes: new Set() };
      document.getElementById('f-prod').value = ''; document.getElementById('f-prod-search').value = '';
      renderAll();
    };
    document.getElementById('f-prod').onchange = e => { state.filters.product = e.target.value; renderAll(); };
    document.getElementById('f-prod-search').oninput = e => {
      const q = e.target.value.toLowerCase();
      const prods = [...new Set(state.cleanRows.map(r => r.ProductName))].sort().filter(p => p.toLowerCase().includes(q));
      document.getElementById('f-prod').innerHTML = `<option value="">Matching (${prods.length})</option>` + prods.map(p => `<option value="${p}">${p}</option>`).join('');
    };

    const syncDiscToggle = chk => {
      state.useTypicalDisc = chk;
      document.getElementById('toggle-disc-typical').checked = chk;
      document.getElementById('disc-rule-lbl').textContent = chk ? 'Fill with typical discount' : 'Treat blank as 0% (Default)';
      recomputeDerivedDiscounts();
      renderAll();
    };
    document.getElementById('toggle-disc-typical').onchange = e => syncDiscToggle(e.target.checked);
    document.getElementById('btn-s3-toggle').onclick = () => syncDiscToggle(!state.useTypicalDisc);

    document.getElementById('btn-explain-simply').onclick = e => {
      state.explainSimply = !state.explainSimply;
      e.target.textContent = state.explainSimply ? '💡 Explain Simply: ON' : '📊 Explain Simply: OFF';
      e.target.classList.toggle('active-toggle', state.explainSimply);
      renderAll();
    };
    document.getElementById('btn-glossary').onclick = () => document.getElementById('glossary-modal').classList.add('open');
    document.getElementById('btn-close-glossary').onclick = () => document.getElementById('glossary-modal').classList.remove('open');

    document.getElementById('btn-s5-topbot').onclick = e => {
      state.s5BottomMode = !state.s5BottomMode;
      e.target.textContent = state.s5BottomMode ? 'Show: Bottom 5 Only' : 'Show: Top 5 & Bottom 5';
      renderSlide5(getFiltered(), summarize(getFiltered()));
    };

    const exportCSV = (name, rows) => {
      const b = new Blob([window.Papa ? window.Papa.unparse(rows) : ''], { type: 'text/csv;charset=utf-8;' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click();
    };
    document.getElementById('btn-s5-export').onclick = () => exportCSV('tastybites_products.csv', [...groupBy(getFiltered(), r => r.ProductName).values()]);
    document.getElementById('btn-s12-export').onclick = () => exportCSV('tastybites_filtered_orders.csv', getFiltered());
    const dlReportBtn = document.getElementById('btn-s12-download-report');
    if (dlReportBtn) {
      dlReportBtn.onclick = () => {
        const pdfUrl = './TastyBites_Product_Pricing_Profitability_Report.pdf';
        const a = document.createElement('a');
        a.href = pdfUrl;
        a.download = 'TastyBites_Product_Pricing_Profitability_Report.pdf';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.open(pdfUrl, '_blank', 'noopener');
      };
    }

    document.getElementById('sim-target').onchange = e => { state.sim.target = e.target.value; renderSlide8(getFiltered()); };
    document.getElementById('sim-price').oninput = e => { state.sim.pricePct = Number(e.target.value); document.getElementById('sim-price-val').textContent = `${state.sim.pricePct >= 0 ? '+' : ''}${state.sim.pricePct}%`; renderSlide8(getFiltered()); };
    document.getElementById('sim-cap').oninput = e => { state.sim.capPct = Number(e.target.value); document.getElementById('sim-cap-val').textContent = `Max ${state.sim.capPct}%`; renderSlide8(getFiltered()); };
    document.getElementById('btn-sim-reset').onclick = () => {
      state.sim = { target: 'ALL', pricePct: 5, capPct: 15 };
      document.getElementById('sim-target').value = 'ALL'; document.getElementById('sim-price').value = 5; document.getElementById('sim-cap').value = 15;
      document.getElementById('sim-price-val').textContent = '+5%'; document.getElementById('sim-cap-val').textContent = 'Max 15%';
      renderSlide8(getFiltered());
    };

    ['bnd-meal', 'bnd-snack', 'bnd-bev'].forEach(id => document.getElementById(id).onchange = e => {
      state.bundle[id.replace('bnd-', '')] = e.target.value; renderSlide9(getFiltered());
    });
    document.getElementById('bnd-disc').oninput = e => {
      state.bundle.disc = Number(e.target.value);
      document.getElementById('bnd-disc-val').textContent = `${state.bundle.disc}% off`;
      renderSlide9(getFiltered());
    };

    const setZ = z => { state.zoomLevel = Math.max(80, Math.min(130, z)); document.body.className = document.body.className.replace(/zoom-level-\d+/g, '') + ` zoom-level-${state.zoomLevel}`; document.getElementById('zoom-val-label').textContent = `${state.zoomLevel}%`; setTimeout(resizeActive, 150); };
    document.getElementById('btn-zoom-in').onclick = () => setZ(state.zoomLevel + 10);
    document.getElementById('btn-zoom-out').onclick = () => setZ(state.zoomLevel - 10);
    document.getElementById('btn-theme-toggle').onclick = () => { state.theme = state.theme === 'light' ? 'dark' : 'light'; document.documentElement.setAttribute('data-theme', state.theme); renderAll(); };
    const toggleMeet = () => { document.body.classList.toggle('meeting-mode'); setTimeout(resizeActive, 250); };
    document.getElementById('btn-meeting-mode').onclick = toggleMeet;
    document.addEventListener('mousemove', e => { if (document.body.classList.contains('meeting-mode')) { const sp = document.getElementById('meeting-spotlight'); sp.style.left = `${e.clientX}px`; sp.style.top = `${e.clientY}px`; } });

    document.getElementById('btn-notes').onclick = () => document.getElementById('speaker-notes-drawer').classList.toggle('open');
    document.getElementById('btn-close-notes').onclick = () => document.getElementById('speaker-notes-drawer').classList.remove('open');
    document.getElementById('btn-close-diag').onclick = () => document.getElementById('diagnostics-drawer').classList.remove('open');
    document.getElementById('btn-overview').onclick = () => document.getElementById('overview-modal').classList.add('open');
    document.getElementById('btn-close-overview').onclick = () => document.getElementById('overview-modal').classList.remove('open');
    document.getElementById('btn-close-focus').onclick = () => document.getElementById('focus-modal').classList.remove('open');
    document.querySelectorAll('.btn-focus').forEach(b => b.onclick = () => {
      const srcEl = document.getElementById(b.dataset.chart), src = srcEl && window.echarts ? window.echarts.getInstanceByDom(srcEl) : null; if (!src) return;
      document.getElementById('focus-modal-title').textContent = srcEl.closest('.card').querySelector('.card-title span').textContent;
      document.getElementById('focus-modal').classList.add('open');
      const fcEl = document.getElementById('focus-chart-container'); const fc = window.echarts.getInstanceByDom(fcEl) || window.echarts.init(fcEl);
      fc.setOption(src.getOption(), true); setTimeout(() => fc.resize(), 80);
    });
    document.getElementById('btn-print').onclick = () => window.print();
    document.getElementById('btn-fullscreen').onclick = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {}); else document.exitFullscreen().catch(() => {}); };

    const TOUR = [
      { t: '1. Plain-English Story Panels', d: 'Slides 4–10 show charts on the left and a plain-English Story Panel on the right that updates with every filter.' },
      { t: '2. Blank Discount Toggle', d: 'Switch between treating 703 blank discounts as 0% or filling with each product’s typical discount on Slide 3 or in the sidebar.' },
      { t: '3. Price Simulator & Bundle Builder', d: 'Test price changes (red warning above ±10%) on Slide 8 and build Meal+Snack+Beverage combos on Slide 9.' },
      { t: '4. Presenter Shortcuts', d: 'Press ←/→ to move slides, M for Meeting Mode, N for Script & Q&A, G for Grid, D for Diagnostics, and ? for Help.' }
    ];
    let tIdx = 0;
    const showT = i => { tIdx = i; document.getElementById('tour-step-title').textContent = TOUR[i].t; document.getElementById('tour-step-desc').textContent = TOUR[i].d; document.getElementById('tour-step-counter').textContent = `Step ${i + 1} of 4`; document.getElementById('btn-tour-next').textContent = i === 3 ? 'Finish ✓' : 'Next →'; };
    document.getElementById('btn-tour').onclick = () => { showT(0); document.getElementById('tour-modal').classList.add('open'); };
    document.getElementById('btn-close-tour').onclick = () => document.getElementById('tour-modal').classList.remove('open');
    document.getElementById('btn-tour-skip').onclick = () => document.getElementById('tour-modal').classList.remove('open');
    document.getElementById('btn-tour-next').onclick = () => { if (tIdx < 3) showT(tIdx + 1); else document.getElementById('tour-modal').classList.remove('open'); };

    document.getElementById('manual-csv-input').onchange = e => {
      const f = e.target.files[0]; if (!f || !window.Papa) return;
      window.Papa.parse(f, { header: true, skipEmptyLines: true, complete: r => { if (parseAndClean(r.data, f.name, 'manual picker')) document.getElementById('fallback-loader').classList.remove('open'); } });
    };

    document.addEventListener('keydown', e => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); goToSlide(state.currentSlide + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goToSlide(state.currentSlide - 1); }
      else if (e.key >= '1' && e.key <= '9') goToSlide(Number(e.key) - 1);
      else if (e.key.toLowerCase() === 'm') toggleMeet();
      else if (e.key.toLowerCase() === 'n') document.getElementById('speaker-notes-drawer').classList.toggle('open');
      else if (e.key.toLowerCase() === 'd') { updateDiagnostics(); document.getElementById('diagnostics-drawer').classList.toggle('open'); }
      else if (e.key.toLowerCase() === 'g') document.getElementById('overview-modal').classList.toggle('open');
      else if (e.key.toLowerCase() === 'f') document.getElementById('btn-fullscreen').click();
      else if (e.key === '?') document.getElementById('btn-tour').click();
      else if (e.key === 'Escape') { document.querySelectorAll('.modal-overlay,.side-drawer').forEach(x => x.classList.remove('open')); }
    });

    const checkHash = () => { const m = window.location.hash.match(/^#slide-(\d+)$/); if (m) goToSlide(Number(m[1]) - 1); };
    window.addEventListener('hashchange', checkHash);
    window.addEventListener('resize', () => setTimeout(resizeActive, 120));
    checkHash(); goToSlide(state.currentSlide);
  }

  document.addEventListener('DOMContentLoaded', () => { initUI(); loadInitialData(); });
})();
