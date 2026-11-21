/**
 * TastyBites Profit & Revenue Intelligence BI Deck
 * Master Application Architecture & Pure JavaScript Analytics Engine
 */

(function () {
  'use strict';

  // =========================================================================
  // Global State & Store
  // =========================================================================
  const State = {
    rawOrders: [],
    cleanedOrders: [],
    filteredOrders: [],
    currentSlide: 1,
    totalSlides: 13,
    discountTreatment: 'zero', // 'zero' | 'median'
    slicers: {
      category: 'ALL',
      product: 'ALL',
      customerType: 'ALL',
      paymentMode: 'ALL',
      discountBand: 'ALL',
      year: 'ALL',
      dayPart: 'ALL'
    },
    cleaningReport: {
      totalRows: 0,
      blankDiscounts: 0,
      inconsistentCats: 0,
      categoryVariants: {},
      duplicateOrderIDs: 0,
      discountsOver25: 0,
      invalidPrices: 0
    },
    productMedians: {},
    charts: {},
    currentRankMode: 'profit', // 'profit' | 'rev'
    isTopBottom5: false,
    categoryDrillDown: null // null | 'Meals' | 'Snacks' | 'Beverages'
  };

  // Canonical category definitions and theme palettes
  const CATEGORY_COLORS = {
    'Meals': '#6366f1',
    'Snacks': '#f59e0b',
    'Beverages': '#0d9488'
  };

  // Indian Rupee & Number Formatting Helpers
  function formatINR(val, compact = false) {
    if (val === null || val === undefined || isNaN(val)) return '₹0';
    const num = Number(val);
    if (compact) {
      const abs = Math.abs(num);
      const sign = num < 0 ? '-' : '';
      if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
      if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)} L`;
      if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)} k`;
      return `${sign}₹${abs.toFixed(0)}`;
    }
    return '₹' + num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  function formatPct(val, decimals = 1) {
    if (val === null || val === undefined || isNaN(val)) return '0.0%';
    return (val * 100).toFixed(decimals) + '%';
  }

  function formatNum(val) {
    if (val === null || val === undefined || isNaN(val)) return '0';
    return Number(val).toLocaleString('en-IN');
  }

  // =========================================================================
  // 1. Data Ingestion & Sanitisation Pipeline
  // =========================================================================

  async function loadDataPipeline() {
    const statusText = document.getElementById('data-status-text');
    let raw = null;
    let sourceLabel = '';

    // Step 1: Try direct fetch("./tastybites_orders.csv")
    try {
      const res = await fetch('./tastybites_orders.csv');
      if (res.ok) {
        const text = await res.text();
        const parsed = Papa.parse(text, { header: true, skipEmptyLines: true });
        if (parsed.data && parsed.data.length >= 100) {
          raw = parsed.data;
          sourceLabel = 'CSV fetch';
        }
      }
    } catch (e) {
      console.warn('Direct fetch failed (likely file:// environment), falling back to data.js', e);
    }

    // Step 2: Fallback to window.TASTY_DATA
    if (!raw && window.TASTY_DATA && Array.isArray(window.TASTY_DATA) && window.TASTY_DATA.length > 0) {
      raw = window.TASTY_DATA;
      sourceLabel = 'offline data.js backup';
    }

    // Step 3: If both failed, show manual drag-and-drop overlay
    if (!raw || raw.length === 0) {
      document.getElementById('drag-drop-overlay').style.display = 'flex';
      setupManualUploader();
      return;
    }

    initApplicationWithData(raw, sourceLabel);
  }

  function setupManualUploader() {
    const dropZone = document.getElementById('drop-zone');
    const fileInput = document.getElementById('manual-file-input');

    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('dragover');
    });

    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));

    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('dragover');
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFile(e.dataTransfer.files[0]);
      }
    });

    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleFile(e.target.files[0]);
      }
    });

    function handleFile(file) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: function (results) {
          document.getElementById('drag-drop-overlay').style.display = 'none';
          initApplicationWithData(results.data, 'manual local upload');
        }
      });
    }
  }

  function initApplicationWithData(rawData, sourceLabel) {
    State.rawOrders = rawData;

    // Validate 11 mandatory columns
    const requiredCols = ['OrderID', 'OrderDate', 'ProductID', 'ProductName', 'Category', 'Quantity', 'UnitPrice', 'CostPerUnit', 'Discount', 'CustomerType', 'PaymentMode'];
    const sample = rawData[0] || {};
    const missing = requiredCols.filter(col => !(col in sample));
    if (missing.length > 0) {
      console.error('Missing mandatory columns:', missing);
      alert('Warning: Uploaded CSV is missing expected columns: ' + missing.join(', '));
    }

    // Execute cleaning pipeline
    processAndCleanData();

    // Update status badge
    const badgeText = document.getElementById('data-status-text');
    if (badgeText) {
      badgeText.textContent = `Data source: tastybites_orders.csv · ${formatNum(State.cleanedOrders.length)} rows · loaded via ${sourceLabel}`;
    }

    // Populate Product Slicer Options
    populateProductSlicer();

    // Setup Event Listeners
    setupEventListeners();

    // Initial Filter Apply & Render
    applyFiltersAndRender();
  }

  // Live In-Browser Cleaning Engine
  function processAndCleanData() {
    const raw = State.rawOrders;
    const report = State.cleaningReport;
    report.totalRows = raw.length;
    report.categoryVariants = {};
    report.blankDiscounts = 0;
    report.inconsistentCats = 0;

    const standardCats = new Set(['Beverages', 'Snacks', 'Meals']);
    const knownDiscountsByProduct = {};
    const productCategoryVotes = {};

    // First Pass: Audit variants and vote on product mode category
    raw.forEach(r => {
      const pid = r.ProductID;
      const rawCat = (r.Category || '').trim();
      const lower = rawCat.toLowerCase();

      // Normalised category mapping
      let normCat = 'Meals';
      if (lower.includes('bev') || lower === 'beverage' || lower === 'beverages') {
        normCat = 'Beverages';
      } else if (lower.includes('snack') || lower === 'snacks') {
        normCat = 'Snacks';
      } else if (lower.includes('meal') || lower === 'meals') {
        normCat = 'Meals';
      }

      if (!productCategoryVotes[pid]) productCategoryVotes[pid] = {};
      productCategoryVotes[pid][normCat] = (productCategoryVotes[pid][normCat] || 0) + 1;

      // Track raw variants
      if (!standardCats.has(r.Category)) {
        report.inconsistentCats++;
        report.categoryVariants[r.Category] = (report.categoryVariants[r.Category] || 0) + 1;
      }

      // Check discount
      const discRaw = r.Discount;
      if (discRaw === '' || discRaw === null || discRaw === undefined) {
        report.blankDiscounts++;
      } else {
        const d = parseFloat(discRaw);
        if (!isNaN(d)) {
          if (!knownDiscountsByProduct[pid]) knownDiscountsByProduct[pid] = [];
          knownDiscountsByProduct[pid].push(d);
        }
      }
    });

    // Derive Mode Category per ProductID
    const productModeCategory = {};
    Object.keys(productCategoryVotes).forEach(pid => {
      const votes = productCategoryVotes[pid];
      let bestCat = 'Meals';
      let maxV = -1;
      Object.entries(votes).forEach(([c, cnt]) => {
        if (cnt > maxV) {
          maxV = cnt;
          bestCat = c;
        }
      });
      productModeCategory[pid] = bestCat;
    });

    // Derive Median Non-Missing Discount per Product
    State.productMedians = {};
    Object.keys(knownDiscountsByProduct).forEach(pid => {
      const list = knownDiscountsByProduct[pid].sort((a, b) => a - b);
      if (list.length === 0) {
        State.productMedians[pid] = 0;
      } else {
        const mid = Math.floor(list.length / 2);
        State.productMedians[pid] = list.length % 2 !== 0 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
      }
    });

    // Second Pass: Construct Cleaned & Enriched Records
    const seenOrderIDs = new Set();
    let dupes = 0;
    let discOver25 = 0;

    State.cleanedOrders = raw.map(r => {
      // Duplicate check
      if (seenOrderIDs.has(r.OrderID)) dupes++;
      seenOrderIDs.add(r.OrderID);

      const pid = r.ProductID;
      const canonicalCategory = productModeCategory[pid] || 'Meals';

      const qty = Math.max(1, parseInt(r.Quantity, 10) || 1);
      const unitPrice = Math.max(0, parseFloat(r.UnitPrice) || 0);
      const costPerUnit = Math.max(0, parseFloat(r.CostPerUnit) || 0);

      // Discount Treatment Application
      let discount = 0;
      const isMissing = (r.Discount === '' || r.Discount === null || r.Discount === undefined);
      if (isMissing) {
        discount = State.discountTreatment === 'median' ? (State.productMedians[pid] || 0) : 0;
      } else {
        discount = parseFloat(r.Discount) || 0;
      }

      if (discount > 25.0) discOver25++;

      // Derived financial fields
      const grossSales = qty * unitPrice;
      const netRevenue = grossSales * (1.0 - discount / 100.0);
      const totalCost = qty * costPerUnit;
      const netProfit = netRevenue - totalCost;
      const profitMargin = netRevenue > 0 ? (netProfit / netRevenue) : 0;
      const discountImpact = grossSales - netRevenue;

      // Discount Band
      let discountBand = '0%';
      if (discount > 0 && discount <= 10) discountBand = '1-10%';
      else if (discount > 10 && discount <= 20) discountBand = '11-20%';
      else if (discount > 20) discountBand = '21-25%';

      // Date parsing & Period dimensions
      const dtStr = r.OrderDate || '';
      const year = dtStr.substring(0, 4) || '2025';
      const month = dtStr.substring(0, 7) || '2025-01';
      const hour = parseInt(dtStr.substring(11, 13), 10) || 12;

      let dayPart = 'Dinner';
      if (hour >= 6 && hour < 11) dayPart = 'Breakfast';
      else if (hour >= 11 && hour < 15) dayPart = 'Lunch';
      else if (hour >= 15 && hour < 18) dayPart = 'Snack';
      else if (hour >= 18 && hour < 22) dayPart = 'Dinner';
      else dayPart = 'Late night';

      let weekday = 'Fri';
      try {
        const dObj = new Date(dtStr.replace(' ', 'T'));
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        weekday = days[dObj.getDay()] || 'Fri';
      } catch (e) {}

      return {
        OrderID: r.OrderID,
        OrderDate: r.OrderDate,
        ProductID: r.ProductID,
        ProductName: (r.ProductName || '').trim(),
        Category: canonicalCategory,
        Quantity: qty,
        UnitPrice: unitPrice,
        CostPerUnit: costPerUnit,
        Discount: discount,
        CustomerType: (r.CustomerType || 'Returning').trim(),
        PaymentMode: (r.PaymentMode || 'UPI').trim(),
        GrossSales: grossSales,
        Revenue: netRevenue,
        Cost: totalCost,
        Profit: netProfit,
        ProfitMargin: profitMargin,
        DiscountImpact: discountImpact,
        DiscountBand: discountBand,
        Year: year,
        Month: month,
        Hour: hour,
        DayPart: dayPart,
        Weekday: weekday,
        IsDiscountMissing: isMissing
      };
    });

    report.duplicateOrderIDs = dupes;
    report.discountsOver25 = discOver25;
  }

  // Populate Product Slicer dynamically
  function populateProductSlicer() {
    const sel = document.getElementById('filter-product');
    if (!sel) return;
    const prods = Array.from(new Set(State.cleanedOrders.map(o => o.ProductName))).sort();
    sel.innerHTML = '<option value="ALL">All Products (24 Items)</option>';
    prods.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = p;
      sel.appendChild(opt);
    });
  }

  // =========================================================================
  // 2. Cross-Filtering Engine & Store Subscriptions
  // =========================================================================

  function applyFiltersAndRender() {
    const s = State.slicers;
    State.filteredOrders = State.cleanedOrders.filter(o => {
      if (s.category !== 'ALL' && o.Category !== s.category) return false;
      if (s.product !== 'ALL' && o.ProductName !== s.product) return false;
      if (s.customerType !== 'ALL' && o.CustomerType !== s.customerType) return false;
      if (s.paymentMode !== 'ALL' && o.PaymentMode !== s.paymentMode) return false;
      if (s.discountBand !== 'ALL' && o.DiscountBand !== s.discountBand) return false;
      if (s.year !== 'ALL' && o.Year !== s.year) return false;
      if (s.dayPart !== 'ALL' && o.DayPart !== s.dayPart) return false;
      return true;
    });

    renderCurrentSlide();
  }

  // =========================================================================
  // 3. Slide Rendering Controllers
  // =========================================================================

  function renderCurrentSlide() {
    const idx = State.currentSlide;

    // Update Progress bar & Slide Indicators
    const pct = ((idx - 1) / (State.totalSlides - 1)) * 100;
    const pBar = document.getElementById('deck-progress-bar');
    if (pBar) pBar.style.width = pct + '%';

    const curEl = document.getElementById('slide-num-current');
    if (curEl) curEl.textContent = idx;

    // Update dots
    document.querySelectorAll('.dot-btn').forEach((dot, dIdx) => {
      dot.classList.toggle('active', dIdx + 1 === idx);
    });

    // Update Nav Prev / Next buttons
    const prevBtn = document.getElementById('nav-prev-btn');
    const nextBtn = document.getElementById('nav-next-btn');
    if (prevBtn) prevBtn.disabled = (idx === 1);
    if (nextBtn) nextBtn.disabled = (idx === State.totalSlides);

    // Render active slide logic
    switch (idx) {
      case 1: renderSlide1(); break;
      case 3: renderSlide3(); break;
      case 4: renderSlide4(); break;
      case 5: renderSlide5(); break;
      case 6: renderSlide6(); break;
      case 7: renderSlide7(); break;
      case 8: renderSlide8(); break;
      case 9: renderSlide9(); break;
      case 10: renderSlide10(); break;
      case 12: renderSlide12(); break;
      case 13: renderSlide13(); break;
      default: break;
    }

    // Trigger ResizeObserver resize on active slide's charts
    setTimeout(resizeAllCharts, 50);
  }

  // -------------------------------------------------------------------------
  // SLIDE 1: Executive Summary & Headline KPIs
  // -------------------------------------------------------------------------
  function renderSlide1() {
    const data = State.filteredOrders;
    const gross = data.reduce((acc, o) => acc + o.GrossSales, 0);
    const rev = data.reduce((acc, o) => acc + o.Revenue, 0);
    const cost = data.reduce((acc, o) => acc + o.Cost, 0);
    const profit = rev - cost;
    const margin = rev > 0 ? profit / rev : 0;
    const disc = gross - rev;

    animateValue('kpi-s1-gross', gross, true);
    animateValue('kpi-s1-revenue', rev, true);
    animateValue('kpi-s1-profit', profit, true);
    animateValue('kpi-s1-margin', margin * 100, false, '%');
    animateValue('kpi-s1-discount', disc, true);

    // Slide 1 Monthly Trend Chart
    renderS1TrendChart(data);

    // Slide 1 Category Donut
    renderS1CategoryChart(data);
  }

  function renderS1TrendChart(data) {
    const el = document.getElementById('chart-s1-trend');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s1-trend'];
    if (!chart) chart = State.charts['s1-trend'] = echarts.init(el);

    const monthlyMap = {};
    data.forEach(o => {
      if (!monthlyMap[o.Month]) monthlyMap[o.Month] = { rev: 0, profit: 0 };
      monthlyMap[o.Month].rev += o.Revenue;
      monthlyMap[o.Month].profit += o.Profit;
    });

    const months = Object.keys(monthlyMap).sort();
    const revs = months.map(m => Math.round(monthlyMap[m].rev / 1000));
    const profits = months.map(m => Math.round(monthlyMap[m].profit / 1000));

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        formatter: params => `<strong>${params[0].name}</strong><br/>` +
          params.map(p => `${p.marker} ${p.seriesName}: ₹${p.value}k`).join('<br/>')
      },
      legend: { data: ['Revenue (₹k)', 'Net Profit (₹k)'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      grid: { top: 30, right: 15, bottom: 25, left: 45 },
      xAxis: { type: 'category', data: months, axisLabel: { color: '#64748b', fontSize: 12, rotate: 30 } },
      yAxis: { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '₹{value}k' } },
      series: [
        {
          name: 'Revenue (₹k)',
          type: 'line',
          smooth: true,
          data: revs,
          itemStyle: { color: '#6366f1' },
          areaStyle: { opacity: 0.1, color: '#6366f1' }
        },
        {
          name: 'Net Profit (₹k)',
          type: 'line',
          smooth: true,
          data: profits,
          itemStyle: { color: '#10b981' }
        }
      ]
    });
  }

  function renderS1CategoryChart(data) {
    const el = document.getElementById('chart-s1-cats');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s1-cats'];
    if (!chart) chart = State.charts['s1-cats'] = echarts.init(el);

    const catMap = { 'Meals': 0, 'Snacks': 0, 'Beverages': 0 };
    data.forEach(o => { catMap[o.Category] = (catMap[o.Category] || 0) + o.Profit; });

    const pieData = Object.entries(catMap).map(([cat, val]) => ({
      name: cat,
      value: Math.round(val),
      itemStyle: { color: CATEGORY_COLORS[cat] }
    }));

    chart.setOption({
      tooltip: {
        trigger: 'item',
        formatter: params => `<strong>${params.name}</strong><br/>Net Profit: ₹${params.value.toLocaleString('en-IN')}<br/>Share: ${params.percent}%`
      },
      legend: { bottom: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: false,
          label: { show: false },
          emphasis: { label: { show: true, fontSize: 12, fontWeight: 'bold' } },
          data: pieData
        }
      ]
    });
  }

  // -------------------------------------------------------------------------
  // SLIDE 3: Data Overview & Cleaning Scorecard
  // -------------------------------------------------------------------------
  function renderSlide3() {
    const rep = State.cleaningReport;
    document.getElementById('dq-total-rows').textContent = formatNum(rep.totalRows);
    document.getElementById('dq-inconsistent-cats').textContent = formatNum(rep.inconsistentCats);
    document.getElementById('dq-blank-discs').textContent = formatNum(rep.blankDiscounts);
    document.getElementById('dq-errors').textContent = formatNum(rep.duplicateOrderIDs + rep.discountsOver25);

    // Update text badge for toggle
    const stEl = document.getElementById('txt-discount-treatment-status');
    if (stEl) {
      stEl.textContent = State.discountTreatment === 'zero' ? 'Option A: Set to 0.0% (Default)' : 'Option B: Imputed via Product Median';
    }

    // Populate category variants table
    const tbody = document.getElementById('tbody-category-variants');
    if (tbody) {
      tbody.innerHTML = '';
      const variants = Object.entries(rep.categoryVariants).sort((a, b) => b[1] - a[1]);
      variants.forEach(([rawVar, cnt]) => {
        let canon = 'Meals';
        const low = rawVar.toLowerCase().trim();
        if (low.includes('bev')) canon = 'Beverages';
        else if (low.includes('snack')) canon = 'Snacks';
        else if (low.includes('meal')) canon = 'Meals';

        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td><code>"${escapeHTML(rawVar)}"</code></td>
          <td><span class="badge-cat ${canon}">${canon}</span></td>
          <td style="font-weight: 700;">${cnt} rows</td>
          <td style="color: #64748b;">Trimmed whitespace + product mode</td>
        `;
        tbody.appendChild(tr);
      });
    }
  }

  // -------------------------------------------------------------------------
  // SLIDE 4: Power BI KPI Dashboard
  // -------------------------------------------------------------------------
  function renderSlide4() {
    const data = State.filteredOrders;
    const gross = data.reduce((acc, o) => acc + o.GrossSales, 0);
    const rev = data.reduce((acc, o) => acc + o.Revenue, 0);
    const cost = data.reduce((acc, o) => acc + o.Cost, 0);
    const profit = rev - cost;
    const margin = rev > 0 ? profit / rev : 0;
    const units = data.reduce((acc, o) => acc + o.Quantity, 0);
    const aov = data.length > 0 ? rev / data.length : 0;
    const disc = gross - rev;

    document.getElementById('kpi-s4-rev').textContent = formatINR(rev, true);
    document.getElementById('kpi-s4-profit').textContent = formatINR(profit, true);
    document.getElementById('kpi-s4-margin').textContent = formatPct(margin);
    document.getElementById('kpi-s4-units').textContent = formatNum(units);
    document.getElementById('kpi-s4-aov').textContent = formatINR(aov);
    document.getElementById('kpi-s4-disc').textContent = formatINR(disc, true);
    document.getElementById('kpi-s4-orders').textContent = formatNum(data.length);

    renderS4MonthlyTrend(data);
    renderS4MarginTrend(data);
    renderS4CategoryDonut(data);
    renderS4Heatmap(data);
  }

  function renderS4MonthlyTrend(data) {
    const el = document.getElementById('chart-s4-monthly');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s4-monthly'];
    if (!chart) chart = State.charts['s4-monthly'] = echarts.init(el);

    const monthlyMap = {};
    data.forEach(o => {
      if (!monthlyMap[o.Month]) monthlyMap[o.Month] = { rev: 0, profit: 0 };
      monthlyMap[o.Month].rev += o.Revenue;
      monthlyMap[o.Month].profit += o.Profit;
    });

    const months = Object.keys(monthlyMap).sort();
    const revs = months.map(m => Math.round(monthlyMap[m].rev / 1000));
    const profits = months.map(m => Math.round(monthlyMap[m].profit / 1000));

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        formatter: params => `<strong>${params[0].name}</strong><br/>` +
          params.map(p => `${p.marker} ${p.seriesName}: ₹${p.value}k`).join('<br/>')
      },
      legend: { data: ['Revenue (₹k)', 'Net Profit (₹k)'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      grid: { top: 30, right: 15, bottom: 25, left: 45 },
      xAxis: { type: 'category', data: months, axisLabel: { color: '#64748b', fontSize: 12, rotate: 30 } },
      yAxis: { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '₹{value}k' } },
      series: [
        { name: 'Revenue (₹k)', type: 'bar', data: revs, itemStyle: { color: '#6366f1' } },
        { name: 'Net Profit (₹k)', type: 'line', smooth: true, data: profits, itemStyle: { color: '#10b981' }, lineStyle: { width: 3 } }
      ]
    });
  }

  function renderS4MarginTrend(data) {
    const el = document.getElementById('chart-s4-margin-trend');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s4-margin-trend'];
    if (!chart) chart = State.charts['s4-margin-trend'] = echarts.init(el);

    const monthlyMap = {};
    data.forEach(o => {
      if (!monthlyMap[o.Month]) monthlyMap[o.Month] = { rev: 0, profit: 0 };
      monthlyMap[o.Month].rev += o.Revenue;
      monthlyMap[o.Month].profit += o.Profit;
    });

    const months = Object.keys(monthlyMap).sort();
    const margins = months.map(m => {
      const d = monthlyMap[m];
      return d.rev > 0 ? Number(((d.profit / d.rev) * 100).toFixed(1)) : 0;
    });

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        formatter: params => `<strong>${params[0].name}</strong><br/>Blended Margin: ${params[0].value}%`
      },
      grid: { top: 25, right: 15, bottom: 25, left: 45 },
      xAxis: { type: 'category', data: months, axisLabel: { color: '#64748b', fontSize: 12, rotate: 30 } },
      yAxis: { type: 'value', min: 30, max: 50, axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' } },
      series: [
        {
          name: 'Margin %',
          type: 'line',
          smooth: true,
          data: margins,
          itemStyle: { color: '#ef4444' },
          lineStyle: { width: 3 },
          markLine: {
            data: [
              { xAxis: '2026-01', label: { formatter: 'Jan 2026 Cost Surge (+3%)', position: 'end', color: '#b91c1c' }, lineStyle: { color: '#ef4444', type: 'dashed' } }
            ]
          }
        }
      ]
    });
  }

  function renderS4CategoryDonut(data) {
    const el = document.getElementById('chart-s4-category-donut');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s4-category-donut'];
    if (!chart) chart = State.charts['s4-category-donut'] = echarts.init(el);

    const catMap = { 'Meals': 0, 'Snacks': 0, 'Beverages': 0 };
    data.forEach(o => { catMap[o.Category] = (catMap[o.Category] || 0) + o.Revenue; });

    const pieData = Object.entries(catMap).map(([c, v]) => ({
      name: c,
      value: Math.round(v),
      itemStyle: { color: CATEGORY_COLORS[c] }
    }));

    chart.setOption({
      tooltip: {
        trigger: 'item',
        formatter: p => `<strong>${p.name}</strong><br/>Revenue: ₹${p.value.toLocaleString('en-IN')}<br/>Share: ${p.percent}%`
      },
      legend: { bottom: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      series: [
        {
          type: 'pie',
          radius: ['45%', '70%'],
          center: ['50%', '45%'],
          label: { show: false },
          emphasis: { label: { show: true, fontSize: 12, fontWeight: 'bold' } },
          data: pieData
        }
      ]
    });
  }

  function renderS4Heatmap(data) {
    const el = document.getElementById('chart-s4-heatmap');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s4-heatmap'];
    if (!chart) chart = State.charts['s4-heatmap'] = echarts.init(el);

    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const dayparts = ['Breakfast', 'Lunch', 'Snack', 'Dinner', 'Late night'];

    const matrix = {};
    dayparts.forEach((dp, dpIdx) => {
      weekdays.forEach((wd, wdIdx) => {
        matrix[`${wdIdx}_${dpIdx}`] = 0;
      });
    });

    data.forEach(o => {
      const wdIdx = weekdays.indexOf(o.Weekday);
      const dpIdx = dayparts.indexOf(o.DayPart);
      if (wdIdx !== -1 && dpIdx !== -1) {
        matrix[`${wdIdx}_${dpIdx}`]++;
      }
    });

    const seriesData = [];
    weekdays.forEach((wd, wdIdx) => {
      dayparts.forEach((dp, dpIdx) => {
        seriesData.push([wdIdx, dpIdx, matrix[`${wdIdx}_${dpIdx}`] || 0]);
      });
    });

    chart.setOption({
      tooltip: {
        position: 'top',
        formatter: p => `<strong>${weekdays[p.value[0]]} · ${dayparts[p.value[1]]}</strong><br/>Orders: ${formatNum(p.value[2])}`
      },
      grid: { top: 15, right: 15, bottom: 25, left: 65 },
      xAxis: { type: 'category', data: weekdays, axisLabel: { color: '#64748b', fontSize: 12 } },
      yAxis: { type: 'category', data: dayparts, axisLabel: { color: '#64748b', fontSize: 12 } },
      visualMap: {
        min: 50,
        max: 850,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        show: false,
        inRange: { color: ['#f8fafc', '#93c5fd', '#3b82f6', '#1e3a8a'] }
      },
      series: [
        {
          type: 'heatmap',
          data: seriesData,
          label: { show: true, fontSize: 12, color: '#334155' }
        }
      ]
    });
  }

  // -------------------------------------------------------------------------
  // SLIDE 5: Product Performance & Pareto
  // -------------------------------------------------------------------------
  function renderSlide5() {
    const data = State.filteredOrders;
    const prodMap = {};

    data.forEach(o => {
      const p = o.ProductName;
      if (!prodMap[p]) {
        prodMap[p] = { name: p, pid: o.ProductID, cat: o.Category, units: 0, rev: 0, cost: 0, disc: 0 };
      }
      prodMap[p].units += o.Quantity;
      prodMap[p].rev += o.Revenue;
      prodMap[p].cost += o.Cost;
      prodMap[p].disc += o.DiscountImpact;
    });

    const totalProfit = Object.values(prodMap).reduce((acc, d) => acc + (d.rev - d.cost), 0);

    let prodList = Object.values(prodMap).map(d => {
      const profit = d.rev - d.cost;
      const margin = d.rev > 0 ? (profit / d.rev) : 0;
      const contrib = totalProfit > 0 ? (profit / totalProfit) : 0;
      return { ...d, profit, margin, contrib };
    });

    // Sort by profit or revenue
    if (State.currentRankMode === 'profit') {
      prodList.sort((a, b) => b.profit - a.profit);
    } else {
      prodList.sort((a, b) => b.rev - a.rev);
    }

    let displayList = prodList;
    if (State.isTopBottom5) {
      displayList = [...prodList.slice(0, 5), ...prodList.slice(-5)];
    }

    renderS5ProductBars(displayList);
    renderS5Pareto(prodList, totalProfit);
    renderS5Table(prodList);
  }

  function renderS5ProductBars(list) {
    const el = document.getElementById('chart-s5-product-bars');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s5-prod-bars'];
    if (!chart) chart = State.charts['s5-prod-bars'] = echarts.init(el);

    const names = list.map(p => p.name).reverse();
    const profits = list.map(p => Math.round(p.profit / 1000)).reverse();
    const revs = list.map(p => Math.round(p.rev / 1000)).reverse();

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => `<strong>${params[0].name}</strong><br/>` +
          params.map(p => `${p.marker} ${p.seriesName}: ₹${p.value}k`).join('<br/>')
      },
      legend: { data: ['Net Profit (₹k)', 'Net Revenue (₹k)'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      grid: { top: 30, right: 25, bottom: 15, left: 140 },
      xAxis: { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '₹{value}k' } },
      yAxis: { type: 'category', data: names, axisLabel: { color: '#1e293b', fontSize: 12 } },
      series: [
        {
          name: 'Net Profit (₹k)',
          type: 'bar',
          data: profits,
          itemStyle: { color: '#10b981' }
        },
        {
          name: 'Net Revenue (₹k)',
          type: 'bar',
          data: revs,
          itemStyle: { color: '#e0e7ff', borderColor: '#6366f1' }
        }
      ]
    });
  }

  function renderS5Pareto(fullList, totalProfit) {
    const el = document.getElementById('chart-s5-pareto');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s5-pareto'];
    if (!chart) chart = State.charts['s5-pareto'] = echarts.init(el);

    const sorted = [...fullList].sort((a, b) => b.profit - a.profit);
    const names = sorted.map(p => p.name);
    const profits = sorted.map(p => Math.round(p.profit / 1000));

    let runTotal = 0;
    const cumPcts = sorted.map(p => {
      runTotal += p.profit;
      return totalProfit > 0 ? Number(((runTotal / totalProfit) * 100).toFixed(1)) : 0;
    });

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        formatter: params => `<strong>${params[0].name}</strong><br/>` +
          `Net Profit: ₹${params[0].value}k<br/>Cumulative Contribution: ${params[1].value}%`
      },
      legend: { data: ['Profit (₹k)', 'Cumulative %'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      grid: { top: 30, right: 40, bottom: 65, left: 45 },
      xAxis: {
        type: 'category',
        data: names,
        axisLabel: { color: '#64748b', fontSize: 12, rotate: 45 }
      },
      yAxis: [
        { type: 'value', name: '₹k', axisLabel: { color: '#64748b', fontSize: 12 } },
        { type: 'value', min: 0, max: 100, axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' } }
      ],
      series: [
        { name: 'Profit (₹k)', type: 'bar', data: profits, itemStyle: { color: '#6366f1' } },
        {
          name: 'Cumulative %',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          data: cumPcts,
          itemStyle: { color: '#f59e0b' },
          lineStyle: { width: 3 },
          markLine: {
            data: [{ yAxis: 80, label: { formatter: '80% Threshold', position: 'middle', color: '#f59e0b' }, lineStyle: { color: '#f59e0b', type: 'dashed' } }]
          }
        }
      ]
    });
  }

  function renderS5Table(list) {
    const tbody = document.getElementById('tbody-s5-products');
    if (!tbody) return;
    tbody.innerHTML = '';

    list.forEach(p => {
      const tr = document.createElement('tr');
      const marginPct = (p.margin * 100).toFixed(1);
      const marginColor = p.margin >= 0.5 ? 'green' : (p.margin < 0.2 ? 'coral' : 'amber');

      tr.innerHTML = `
        <td><strong>${escapeHTML(p.name)}</strong></td>
        <td><span class="badge-cat ${p.cat}">${p.cat}</span></td>
        <td class="tabular-nums">${formatNum(p.units)}</td>
        <td class="tabular-nums">${formatINR(p.rev)}</td>
        <td class="tabular-nums">${formatINR(p.cost)}</td>
        <td class="tabular-nums" style="font-weight: 700; color: ${p.profit > 0 ? '#10b981' : '#ef4444'};">${formatINR(p.profit)}</td>
        <td>
          <div class="databar-container">
            <span class="tabular-nums" style="width: 42px; font-weight: 600;">${marginPct}%</span>
            <div class="databar-bg">
              <div class="databar-fill ${marginColor}" style="width: ${Math.min(100, Math.max(0, p.margin * 100))}%;"></div>
            </div>
          </div>
        </td>
        <td class="tabular-nums">${(p.contrib * 100).toFixed(1)}%</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // -------------------------------------------------------------------------
  // SLIDE 6: Category Analysis & Drill-Down
  // -------------------------------------------------------------------------
  function renderSlide6() {
    const data = State.filteredOrders;
    const catMap = {
      'Meals': { rev: 0, cost: 0, profit: 0, units: 0 },
      'Snacks': { rev: 0, cost: 0, profit: 0, units: 0 },
      'Beverages': { rev: 0, cost: 0, profit: 0, units: 0 }
    };

    data.forEach(o => {
      const c = o.Category;
      if (catMap[c]) {
        catMap[c].rev += o.Revenue;
        catMap[c].cost += o.Cost;
        catMap[c].profit += o.Profit;
        catMap[c].units += o.Quantity;
      }
    });

    const totRev = Object.values(catMap).reduce((a, b) => a + b.rev, 0);
    const totProf = Object.values(catMap).reduce((a, b) => a + b.profit, 0);

    document.getElementById('kpi-cat-meals-rev').textContent = formatINR(catMap['Meals'].rev, true);
    document.getElementById('kpi-cat-snacks-rev').textContent = formatINR(catMap['Snacks'].rev, true);
    document.getElementById('kpi-cat-bev-rev').textContent = formatINR(catMap['Beverages'].rev, true);

    renderS6ShareGapChart(catMap, totRev, totProf);
    renderS6DrilldownChart(data);
  }

  function renderS6ShareGapChart(catMap, totRev, totProf) {
    const el = document.getElementById('chart-s6-share-gap');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s6-share-gap'];
    if (!chart) chart = State.charts['s6-share-gap'] = echarts.init(el);

    const cats = ['Meals', 'Snacks', 'Beverages'];
    const revShares = cats.map(c => Number(((catMap[c].rev / totRev) * 100).toFixed(1)));
    const profShares = cats.map(c => Number(((catMap[c].profit / totProf) * 100).toFixed(1)));

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: params => `<strong>${params[0].name}</strong><br/>` +
          params.map(p => `${p.marker} ${p.seriesName}: ${p.value}%`).join('<br/>')
      },
      legend: { data: ['Revenue Share %', 'Profit Share %'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      grid: { top: 30, right: 15, bottom: 20, left: 45 },
      xAxis: { type: 'category', data: cats, axisLabel: { color: '#1e293b', fontSize: 12, fontWeight: 'bold' } },
      yAxis: { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' } },
      series: [
        { name: 'Revenue Share %', type: 'bar', data: revShares, itemStyle: { color: '#94a3b8' } },
        { name: 'Profit Share %', type: 'bar', data: profShares, itemStyle: { color: '#10b981' } }
      ]
    });
  }

  function renderS6DrilldownChart(data) {
    const el = document.getElementById('chart-s6-drilldown');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s6-drilldown'];
    if (!chart) {
      chart = State.charts['s6-drilldown'] = echarts.init(el);
      chart.on('click', params => {
        if (!State.categoryDrillDown && ['Meals', 'Snacks', 'Beverages'].includes(params.name)) {
          State.categoryDrillDown = params.name;
          document.getElementById('drilldown-status').textContent = `Drilldown: ${params.name} (Click to reset)`;
          renderS6DrilldownChart(State.filteredOrders);
        } else if (State.categoryDrillDown) {
          State.categoryDrillDown = null;
          document.getElementById('drilldown-status').textContent = 'Level: Category Overview';
          renderS6DrilldownChart(State.filteredOrders);
        }
      });
    }

    if (!State.categoryDrillDown) {
      // Top Level: Categories
      const catMap = { 'Meals': { rev: 0, profit: 0 }, 'Snacks': { rev: 0, profit: 0 }, 'Beverages': { rev: 0, profit: 0 } };
      data.forEach(o => {
        catMap[o.Category].rev += o.Revenue;
        catMap[o.Category].profit += o.Profit;
      });

      const cats = ['Meals', 'Snacks', 'Beverages'];
      const margins = cats.map(c => Number(((catMap[c].profit / catMap[c].rev) * 100).toFixed(1)));
      const profits = cats.map(c => Math.round(catMap[c].profit / 1000));

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          formatter: p => `<strong>${p[0].name}</strong><br/>Blended Margin: ${p[0].value}%<br/>Net Profit: ₹${p[1].value}k<br/><em>(Click bar to view products)</em>`
        },
        legend: { data: ['Margin %', 'Net Profit (₹k)'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
        grid: { top: 30, right: 35, bottom: 20, left: 45 },
        xAxis: { type: 'category', data: cats, axisLabel: { color: '#1e293b', fontSize: 12 } },
        yAxis: [
          { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' } },
          { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '₹{value}k' } }
        ],
        series: [
          { name: 'Margin %', type: 'bar', data: margins, itemStyle: { color: p => CATEGORY_COLORS[p.name] } },
          { name: 'Net Profit (₹k)', type: 'line', yAxisIndex: 1, smooth: true, data: profits, itemStyle: { color: '#1e293b' } }
        ]
      });
    } else {
      // Drilled Level: Products in selected category
      const targetCat = State.categoryDrillDown;
      const subData = data.filter(o => o.Category === targetCat);
      const prodMap = {};
      subData.forEach(o => {
        const p = o.ProductName;
        if (!prodMap[p]) prodMap[p] = { rev: 0, profit: 0 };
        prodMap[p].rev += o.Revenue;
        prodMap[p].profit += o.Profit;
      });

      const prods = Object.keys(prodMap).sort((a, b) => prodMap[b].profit - prodMap[a].profit);
      const margins = prods.map(p => Number(((prodMap[p].profit / prodMap[p].rev) * 100).toFixed(1)));
      const profits = prods.map(p => Math.round(prodMap[p].profit / 1000));

      chart.setOption({
        tooltip: {
          trigger: 'axis',
          formatter: p => `<strong>${p[0].name}</strong> (${targetCat})<br/>Margin: ${p[0].value}%<br/>Profit: ₹${p[1].value}k`
        },
        legend: { data: ['Margin %', 'Profit (₹k)'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
        grid: { top: 30, right: 35, bottom: 50, left: 45 },
        xAxis: { type: 'category', data: prods, axisLabel: { color: '#64748b', fontSize: 12, rotate: 30 } },
        yAxis: [
          { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' } },
          { type: 'value', axisLabel: { color: '#64748b', fontSize: 12, formatter: '₹{value}k' } }
        ],
        series: [
          { name: 'Margin %', type: 'bar', data: margins, itemStyle: { color: CATEGORY_COLORS[targetCat] } },
          { name: 'Profit (₹k)', type: 'line', yAxisIndex: 1, smooth: true, data: profits, itemStyle: { color: '#1e293b' } }
        ]
      });
    }
  }

  // -------------------------------------------------------------------------
  // SLIDE 7: Discount Impact & Leakage Analysis
  // -------------------------------------------------------------------------
  function renderSlide7() {
    const data = State.filteredOrders;
    renderS7MarginCollapse(data);
    renderS7Treemap(data);
  }

  function renderS7MarginCollapse(data) {
    const el = document.getElementById('chart-s7-margin-collapse');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s7-collapse'];
    if (!chart) chart = State.charts['s7-collapse'] = echarts.init(el);

    const bands = ['0%', '1-10%', '11-20%', '21-25%'];
    const bandMap = {
      '0%': { rev: 0, profit: 0, orders: 0, units: 0 },
      '1-10%': { rev: 0, profit: 0, orders: 0, units: 0 },
      '11-20%': { rev: 0, profit: 0, orders: 0, units: 0 },
      '21-25%': { rev: 0, profit: 0, orders: 0, units: 0 }
    };

    data.forEach(o => {
      const b = o.DiscountBand;
      if (bandMap[b]) {
        bandMap[b].rev += o.Revenue;
        bandMap[b].profit += o.Profit;
        bandMap[b].orders++;
        bandMap[b].units += o.Quantity;
      }
    });

    const margins = bands.map(b => Number(((bandMap[b].profit / bandMap[b].rev) * 100).toFixed(1)));
    const upos = bands.map(b => Number((bandMap[b].units / bandMap[b].orders).toFixed(2)));

    chart.setOption({
      tooltip: {
        trigger: 'axis',
        formatter: p => `<strong>Discount Band: ${p[0].name}</strong><br/>` +
          `Profit Margin: ${p[0].value}%<br/>Units / Order: ${p[1].value}`
      },
      legend: { data: ['Profit Margin %', 'Units per Order'], top: 0, textStyle: { color: '#64748b', fontSize: 12 } },
      grid: { top: 30, right: 35, bottom: 25, left: 45 },
      xAxis: { type: 'category', data: bands, axisLabel: { color: '#1e293b', fontSize: 12, fontWeight: 'bold' } },
      yAxis: [
        { type: 'value', min: 0, max: 60, axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' } },
        { type: 'value', min: 1.0, max: 2.5, axisLabel: { color: '#64748b', fontSize: 12 } }
      ],
      series: [
        {
          name: 'Profit Margin %',
          type: 'bar',
          data: margins,
          itemStyle: {
            color: p => p.dataIndex === 0 ? '#10b981' : (p.dataIndex === 3 ? '#ef4444' : '#6366f1')
          }
        },
        {
          name: 'Units per Order',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          data: upos,
          itemStyle: { color: '#f59e0b' },
          lineStyle: { width: 3 }
        }
      ]
    });
  }

  function renderS7Treemap(data) {
    const el = document.getElementById('chart-s7-treemap');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s7-treemap'];
    if (!chart) chart = State.charts['s7-treemap'] = echarts.init(el);

    const catProds = { 'Meals': {}, 'Snacks': {}, 'Beverages': {} };
    data.forEach(o => {
      const c = o.Category;
      const p = o.ProductName;
      if (!catProds[c][p]) catProds[c][p] = 0;
      catProds[c][p] += o.DiscountImpact;
    });

    const treeData = Object.entries(catProds).map(([cat, prods]) => ({
      name: cat,
      itemStyle: { color: CATEGORY_COLORS[cat] },
      children: Object.entries(prods).map(([name, val]) => ({
        name,
        value: Math.round(val)
      }))
    }));

    chart.setOption({
      tooltip: {
        formatter: p => `<strong>${p.name}</strong><br/>Promo Discount Giveaway: ₹${formatNum(p.value)}`
      },
      series: [
        {
          type: 'treemap',
          data: treeData,
          leafDepth: 1,
          roam: false,
          label: { show: true, formatter: '{b}' }
        }
      ]
    });
  }

  // -------------------------------------------------------------------------
  // SLIDE 8: Volume vs Profit (Hidden Drains & Stars)
  // -------------------------------------------------------------------------
  function renderSlide8() {
    const data = State.filteredOrders;
    const el = document.getElementById('chart-s8-quadrant');
    if (!el || typeof echarts === 'undefined') return;
    let chart = State.charts['s8-quadrant'];
    if (!chart) chart = State.charts['s8-quadrant'] = echarts.init(el);

    const prodMap = {};
    data.forEach(o => {
      const p = o.ProductName;
      if (!prodMap[p]) prodMap[p] = { name: p, cat: o.Category, units: 0, rev: 0, cost: 0 };
      prodMap[p].units += o.Quantity;
      prodMap[p].rev += o.Revenue;
      prodMap[p].cost += o.Cost;
    });

    const points = Object.values(prodMap).map(d => {
      const profit = d.rev - d.cost;
      const margin = d.rev > 0 ? (profit / d.rev) * 100 : 0;
      return {
        name: d.name,
        category: d.cat,
        units: d.units,
        margin: Number(margin.toFixed(1)),
        profit: Math.round(profit)
      };
    });

    // Compute Medians
    const sortedUnits = points.map(p => p.units).sort((a, b) => a - b);
    const sortedMargins = points.map(p => p.margin).sort((a, b) => a - b);
    const medianUnits = sortedUnits[Math.floor(sortedUnits.length / 2)] || 1035;
    const medianMargin = sortedMargins[Math.floor(sortedMargins.length / 2)] || 50.7;

    const seriesData = points.map(p => ({
      name: p.name,
      value: [p.units, p.margin, p.profit, p.category],
      itemStyle: {
        color: CATEGORY_COLORS[p.category] || '#6366f1',
        shadowBlur: 6,
        shadowColor: 'rgba(0,0,0,0.15)'
      }
    }));

    chart.setOption({
      tooltip: {
        formatter: p => {
          const d = p.data;
          return `<strong>${d.name}</strong> (${d.value[3]})<br/>` +
            `Units Sold: ${formatNum(d.value[0])}<br/>` +
            `Profit Margin: ${d.value[1]}%<br/>` +
            `Net Profit: ₹${formatNum(d.value[2])}`;
        }
      },
      grid: { top: 40, right: 30, bottom: 40, left: 55 },
      xAxis: {
        name: 'Units Sold (Volume)',
        nameLocation: 'middle',
        nameGap: 24,
        type: 'value',
        axisLabel: { color: '#64748b', fontSize: 12 }
      },
      yAxis: {
        name: 'Profit Margin (%)',
        nameLocation: 'middle',
        nameGap: 35,
        type: 'value',
        axisLabel: { color: '#64748b', fontSize: 12, formatter: '{value}%' }
      },
      series: [
        {
          type: 'scatter',
          symbolSize: val => Math.max(12, Math.min(48, Math.sqrt(Math.abs(val[2])) / 9)),
          data: seriesData,
          label: {
            show: true,
            formatter: p => ['Veg Burger Meal', 'Cold Coffee', 'French Fries', 'Chicken Biryani', 'Garlic Bread'].includes(p.name) ? p.name : '',
            position: 'top',
            fontSize: 12,
            fontWeight: 'bold',
            color: '#1e293b'
          },
          markLine: {
            silent: true,
            lineStyle: { type: 'dashed', color: '#94a3b8' },
            data: [
              { xAxis: medianUnits, label: { formatter: `Median Vol: ${medianUnits}`, position: 'end' } },
              { yAxis: medianMargin, label: { formatter: `Median Margin: ${medianMargin}%`, position: 'end' } }
            ]
          }
        }
      ]
    });
  }

  // -------------------------------------------------------------------------
  // SLIDE 9: Price Adjustment & Elasticity Lab
  // -------------------------------------------------------------------------
  function renderSlide9() {
    updatePriceSimulator();
  }

  function updatePriceSimulator() {
    const selProd = document.getElementById('sim-select-product');
    const slider = document.getElementById('sim-price-slider');
    const sliderValBadge = document.getElementById('sim-slider-val');
    const warningBadge = document.getElementById('sim-warning-badge');
    const inputElast = document.getElementById('sim-input-elasticity');

    if (!selProd || !slider) return;

    const prodName = selProd.value;
    const priceDeltaPct = parseFloat(slider.value) || 0;
    const elasticity = parseFloat(inputElast.value) || -1.0;

    sliderValBadge.textContent = (priceDeltaPct > 0 ? '+' : '') + priceDeltaPct.toFixed(1) + '%';
    warningBadge.style.display = Math.abs(priceDeltaPct) > 10 ? 'inline-flex' : 'none';

    // Baseline stats for selected target
    let targetOrders = State.filteredOrders;
    if (prodName !== 'ALL') {
      targetOrders = targetOrders.filter(o => o.ProductName === prodName);
    }

    const baseUnits = targetOrders.reduce((a, o) => a + o.Quantity, 0);
    const baseRev = targetOrders.reduce((a, o) => a + o.Revenue, 0);
    const baseCost = targetOrders.reduce((a, o) => a + o.Cost, 0);
    const baseProfit = baseRev - baseCost;

    // Projected Volume response: % Delta Units = % Delta Price * Elasticity
    const unitDeltaPct = (priceDeltaPct / 100.0) * elasticity;
    const projUnits = Math.round(baseUnits * (1.0 + unitDeltaPct));

    // Projected Unit Price and Revenue
    const avgPrice = baseUnits > 0 ? (baseRev / baseUnits) : 0;
    const newAvgPrice = avgPrice * (1.0 + priceDeltaPct / 100.0);
    const projRev = projUnits * newAvgPrice;

    // Unit Cost stays constant
    const avgCost = baseUnits > 0 ? (baseCost / baseUnits) : 0;
    const projCost = projUnits * avgCost;
    const projProfit = projRev - projCost;

    const deltaUnits = projUnits - baseUnits;
    const deltaRev = projRev - baseRev;
    const deltaProfit = projProfit - baseProfit;

    document.getElementById('sim-out-units').textContent = formatNum(projUnits);
    document.getElementById('sim-delta-units').textContent = (deltaUnits >= 0 ? '+' : '') + formatNum(deltaUnits) + ' Units';

    document.getElementById('sim-out-rev').textContent = formatINR(projRev, true);
    document.getElementById('sim-delta-rev').textContent = (deltaRev >= 0 ? '+' : '') + formatINR(deltaRev, true);

    document.getElementById('sim-out-profit').textContent = formatINR(projProfit, true);
    document.getElementById('sim-delta-profit').textContent = (deltaProfit >= 0 ? '+' : '') + formatINR(deltaProfit, true);
  }

  // -------------------------------------------------------------------------
  // SLIDE 10: Recommendations & Smart Bundle Builder
  // -------------------------------------------------------------------------
  function renderSlide10() {
    updateBundleBuilder();
  }

  function updateBundleBuilder() {
    const mealSel = document.getElementById('bundle-meal-select');
    const snackSel = document.getElementById('bundle-snack-select');
    const bevSel = document.getElementById('bundle-bev-select');
    const discSlider = document.getElementById('bundle-disc-slider');
    const discBadge = document.getElementById('bundle-disc-val');

    if (!mealSel || !snackSel || !bevSel || !discSlider) return;

    const discPct = parseFloat(discSlider.value) || 0;
    discBadge.textContent = discPct + '%';

    // Catalog lookup dictionary
    const catalog = {
      'Veg Burger Meal': { price: 220, cost: 178 },
      'Chicken Biryani': { price: 280, cost: 150 },
      'Margherita Pizza (Medium)': { price: 320, cost: 150 },
      'Paneer Butter Masala Combo': { price: 300, cost: 138 },
      'French Fries': { price: 110, cost: 38 },
      'Garlic Bread': { price: 130, cost: 46 },
      'Veg Samosa (2pc)': { price: 50, cost: 17 },
      'Spring Rolls': { price: 150, cost: 60 },
      'Cold Coffee': { price: 140, cost: 108 },
      'Filter Coffee': { price: 70, cost: 20 },
      'Masala Chai': { price: 60, cost: 18 },
      'Fresh Lime Soda': { price: 80, cost: 24 }
    };

    const m = catalog[mealSel.value] || { price: 220, cost: 178 };
    const s = catalog[snackSel.value] || { price: 110, cost: 38 };
    const b = catalog[bevSel.value] || { price: 140, cost: 108 };

    const separatePrice = m.price + s.price + b.price;
    const combinedCost = m.cost + s.cost + b.cost;
    const discountedComboPrice = separatePrice * (1.0 - discPct / 100.0);
    const comboProfit = discountedComboPrice - combinedCost;
    const comboMargin = discountedComboPrice > 0 ? (comboProfit / discountedComboPrice) * 100 : 0;

    // Breakeven Volume Lift: required % volume increase to match separate a la carte profit
    const separateProfit = separatePrice - combinedCost;
    const breakevenLift = comboProfit > 0 ? ((separateProfit - comboProfit) / comboProfit) * 100 : 999;

    document.getElementById('bundle-combo-price').textContent = `₹${Math.round(discountedComboPrice)}`;
    document.getElementById('bundle-alacarte-price').textContent = `Separate: ₹${separatePrice}`;
    document.getElementById('bundle-combo-margin').textContent = `${comboMargin.toFixed(1)}%`;
    document.getElementById('bundle-breakeven-lift').textContent = breakevenLift > 0 ? `+${breakevenLift.toFixed(1)}%` : '0.0%';
  }

  // -------------------------------------------------------------------------
  // SLIDE 12 (Appendix A2): Master Product Performance Table
  // -------------------------------------------------------------------------
  function renderSlide12() {
    const tbody = document.getElementById('tbody-a2-master');
    const searchInput = document.getElementById('input-search-a2');
    if (!tbody) return;

    const query = (searchInput ? searchInput.value : '').toLowerCase().trim();
    const data = State.filteredOrders;
    const prodMap = {};

    data.forEach(o => {
      const p = o.ProductName;
      if (!prodMap[p]) {
        prodMap[p] = { pid: o.ProductID, name: p, cat: o.Category, orders: 0, units: 0, prices: [], costs: [], rev: 0, profit: 0, disc: 0 };
      }
      prodMap[p].orders++;
      prodMap[p].units += o.Quantity;
      prodMap[p].prices.push(o.UnitPrice);
      prodMap[p].costs.push(o.CostPerUnit);
      prodMap[p].rev += o.Revenue;
      prodMap[p].profit += o.Profit;
      prodMap[p].disc += o.DiscountImpact;
    });

    tbody.innerHTML = '';
    const prods = Object.values(prodMap).filter(p => {
      if (!query) return true;
      return p.name.toLowerCase().includes(query) || p.cat.toLowerCase().includes(query) || p.pid.toLowerCase().includes(query);
    }).sort((a, b) => b.profit - a.profit);

    prods.forEach(p => {
      const avgPrice = p.prices.reduce((a, b) => a + b, 0) / p.prices.length;
      const avgCost = p.costs.reduce((a, b) => a + b, 0) / p.costs.length;
      const margin = p.rev > 0 ? ((p.profit / p.rev) * 100).toFixed(1) : '0.0';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><code>${p.pid}</code></td>
        <td><strong>${escapeHTML(p.name)}</strong></td>
        <td><span class="badge-cat ${p.cat}">${p.cat}</span></td>
        <td class="tabular-nums">${formatNum(p.orders)}</td>
        <td class="tabular-nums">${formatNum(p.units)}</td>
        <td class="tabular-nums">₹${avgPrice.toFixed(0)}</td>
        <td class="tabular-nums">₹${avgCost.toFixed(0)}</td>
        <td class="tabular-nums">${formatINR(p.rev)}</td>
        <td class="tabular-nums" style="font-weight: 700; color: ${p.profit > 0 ? '#10b981' : '#ef4444'};">${formatINR(p.profit)}</td>
        <td class="tabular-nums">${margin}%</td>
        <td class="tabular-nums">${formatINR(p.disc)}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // -------------------------------------------------------------------------
  // SLIDE 13 (Appendix A3): 24-Month Category Trajectory Matrix
  // -------------------------------------------------------------------------
  function renderSlide13() {
    const tbody = document.getElementById('tbody-a3-matrix');
    if (!tbody) return;

    const data = State.filteredOrders;
    const matrix = {};

    data.forEach(o => {
      const m = o.Month;
      const c = o.Category;
      if (!matrix[m]) {
        matrix[m] = {
          'Meals': { rev: 0, profit: 0 },
          'Snacks': { rev: 0, profit: 0 },
          'Beverages': { rev: 0, profit: 0 },
          totRev: 0,
          totProfit: 0
        };
      }
      matrix[m][c].rev += o.Revenue;
      matrix[m][c].profit += o.Profit;
      matrix[m].totRev += o.Revenue;
      matrix[m].totProfit += o.Profit;
    });

    tbody.innerHTML = '';
    const months = Object.keys(matrix).sort().reverse();

    months.forEach(m => {
      const d = matrix[m];
      const mMargin = d['Meals'].rev > 0 ? (d['Meals'].profit / d['Meals'].rev * 100).toFixed(1) : '0.0';
      const sMargin = d['Snacks'].rev > 0 ? (d['Snacks'].profit / d['Snacks'].rev * 100).toFixed(1) : '0.0';
      const bMargin = d['Beverages'].rev > 0 ? (d['Beverages'].profit / d['Beverages'].rev * 100).toFixed(1) : '0.0';
      const totMargin = d.totRev > 0 ? (d.totProfit / d.totRev * 100).toFixed(1) : '0.0';

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${m}</strong></td>
        <td class="tabular-nums">${formatINR(d['Meals'].rev)}</td>
        <td class="tabular-nums">${formatINR(d['Meals'].profit)}</td>
        <td class="tabular-nums">${mMargin}%</td>
        <td class="tabular-nums">${formatINR(d['Snacks'].rev)}</td>
        <td class="tabular-nums">${formatINR(d['Snacks'].profit)}</td>
        <td class="tabular-nums">${sMargin}%</td>
        <td class="tabular-nums">${formatINR(d['Beverages'].rev)}</td>
        <td class="tabular-nums">${formatINR(d['Beverages'].profit)}</td>
        <td class="tabular-nums">${bMargin}%</td>
        <td class="tabular-nums" style="font-weight: 700;">${formatINR(d.totRev)}</td>
        <td class="tabular-nums" style="font-weight: 700; color: #10b981;">${formatINR(d.totProfit)}</td>
        <td class="tabular-nums" style="font-weight: 700;">${totMargin}%</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // =========================================================================
  // 4. Utility Functions & Event Listeners
  // =========================================================================

  function setupEventListeners() {
    // Slicer Pill Groups
    setupPillGroup('filter-category', 'category');
    setupPillGroup('filter-customertype', 'customerType');
    setupPillGroup('filter-payment', 'paymentMode');
    setupPillGroup('filter-discband', 'discountBand');
    setupPillGroup('filter-year', 'year');

    // Slicer Selects
    const prodSel = document.getElementById('filter-product');
    if (prodSel) {
      prodSel.addEventListener('change', e => {
        State.slicers.product = e.target.value;
        applyFiltersAndRender();
      });
    }

    const daypartSel = document.getElementById('filter-daypart');
    if (daypartSel) {
      daypartSel.addEventListener('change', e => {
        State.slicers.dayPart = e.target.value;
        applyFiltersAndRender();
      });
    }

    // Reset Filters
    const resetBtn = document.getElementById('reset-filters-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        State.slicers = {
          category: 'ALL',
          product: 'ALL',
          customerType: 'ALL',
          paymentMode: 'ALL',
          discountBand: 'ALL',
          year: 'ALL',
          dayPart: 'ALL'
        };
        document.querySelectorAll('.slicer-pill-group').forEach(grp => {
          grp.querySelectorAll('.slicer-pill').forEach(pill => {
            pill.classList.toggle('active', pill.dataset.val === 'ALL');
          });
        });
        if (prodSel) prodSel.value = 'ALL';
        if (daypartSel) daypartSel.value = 'ALL';
        applyFiltersAndRender();
      });
    }

    // Missing Discount Treatment Toggle (Slide 3 & Sidebar)
    const btnZero = document.getElementById('toggle-treatment-zero');
    const btnMedian = document.getElementById('toggle-treatment-median');
    const selectSidebar = document.getElementById('slicer-treatment-select');

    if (btnZero && btnMedian) {
      btnZero.addEventListener('click', () => setTreatment('zero'));
      btnMedian.addEventListener('click', () => setTreatment('median'));
    }
    if (selectSidebar) {
      selectSidebar.addEventListener('change', e => setTreatment(e.target.value));
    }

    function setTreatment(mode) {
      State.discountTreatment = mode;
      if (btnZero) btnZero.classList.toggle('active', mode === 'zero');
      if (btnMedian) btnMedian.classList.toggle('active', mode === 'median');
      if (selectSidebar) selectSidebar.value = mode;
      processAndCleanData();
      applyFiltersAndRender();
    }

    // Slide 5 Rank Mode Toggles
    const btnRankProfit = document.getElementById('btn-prod-rank-profit');
    const btnRankRev = document.getElementById('btn-prod-rank-rev');
    const btnTop5 = document.getElementById('btn-prod-toggle-top5');

    if (btnRankProfit && btnRankRev && btnTop5) {
      btnRankProfit.addEventListener('click', () => {
        State.currentRankMode = 'profit';
        btnRankProfit.classList.add('active');
        btnRankRev.classList.remove('active');
        renderSlide5();
      });
      btnRankRev.addEventListener('click', () => {
        State.currentRankMode = 'rev';
        btnRankRev.classList.add('active');
        btnRankProfit.classList.remove('active');
        renderSlide5();
      });
      btnTop5.addEventListener('click', () => {
        State.isTopBottom5 = !State.isTopBottom5;
        btnTop5.classList.toggle('active', State.isTopBottom5);
        renderSlide5();
      });
    }

    // Slide 9 Simulator Controls
    const simProdSel = document.getElementById('sim-select-product');
    const simSlider = document.getElementById('sim-price-slider');
    const simElast = document.getElementById('sim-input-elasticity');

    if (simProdSel && simSlider && simElast) {
      simProdSel.addEventListener('change', () => {
        // Set indicative elasticity
        const elastMap = {
          'Veg Burger Meal': 0.21,
          'Cold Coffee': -1.5,
          'Chicken Biryani': 0.29,
          'French Fries': 0.1,
          'Garlic Bread': 4.23,
          'ALL': -1.0
        };
        simElast.value = elastMap[simProdSel.value] !== undefined ? elastMap[simProdSel.value] : -1.0;
        updatePriceSimulator();
      });
      simSlider.addEventListener('input', updatePriceSimulator);
      simElast.addEventListener('input', updatePriceSimulator);
    }

    // Slide 10 Bundle Controls
    const mSel = document.getElementById('bundle-meal-select');
    const sSel = document.getElementById('bundle-snack-select');
    const bSel = document.getElementById('bundle-bev-select');
    const bSlider = document.getElementById('bundle-disc-slider');

    if (mSel && sSel && bSel && bSlider) {
      mSel.addEventListener('change', updateBundleBuilder);
      sSel.addEventListener('change', updateBundleBuilder);
      bSel.addEventListener('change', updateBundleBuilder);
      bSlider.addEventListener('input', updateBundleBuilder);
    }

    // Appendix A2 Search Filter
    const searchA2 = document.getElementById('input-search-a2');
    if (searchA2) searchA2.addEventListener('input', renderSlide12);

    // CSV Download Buttons
    setupCSVDownload('btn-download-s5-csv', 'tastybites_product_profitability.csv', getProductTableCSV);
    setupCSVDownload('btn-download-a2-csv', 'tastybites_master_product_catalog.csv', getMasterCatalogCSV);
    setupCSVDownload('btn-download-a3-csv', 'tastybites_monthly_category_matrix.csv', getMonthlyMatrixCSV);

    // Navigation Controls
    document.getElementById('nav-prev-btn').addEventListener('click', () => navigateSlide(State.currentSlide - 1));
    document.getElementById('nav-next-btn').addEventListener('click', () => navigateSlide(State.currentSlide + 1));

    // Keyboard Navigation
    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        navigateSlide(State.currentSlide + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        navigateSlide(State.currentSlide - 1);
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'p' || e.key === 'P') {
        toggleSlicer();
      }
    });

    // Slicer Toggle Button
    document.getElementById('toggle-slicer-btn').addEventListener('click', toggleSlicer);

    // Fullscreen Toggle
    document.getElementById('fullscreen-btn').addEventListener('click', toggleFullscreen);

    // Modal Triggers
    document.getElementById('open-dq-modal-btn').addEventListener('click', () => {
      document.getElementById('modal-dq').classList.add('open');
    });
    document.getElementById('open-methods-modal-btn').addEventListener('click', () => {
      document.getElementById('modal-methods').classList.add('open');
    });

    document.querySelectorAll('.modal-close-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const modalId = btn.dataset.close;
        if (modalId) document.getElementById(modalId).classList.remove('open');
      });
    });

    document.querySelectorAll('.modal-backdrop').forEach(modal => {
      modal.addEventListener('click', e => {
        if (e.target === modal) modal.classList.remove('open');
      });
    });

    // Create Navigation Dots
    createNavigationDots();

    // Responsive Chart Auto-Resize
    window.addEventListener('resize', debounce(resizeAllCharts, 100));

    // Hash Navigation Listeners
    window.addEventListener('hashchange', checkHashNavigation);
    checkHashNavigation();
  }

  function setupPillGroup(containerId, slicerKey) {
    const el = document.getElementById(containerId);
    if (!el) return;
    el.querySelectorAll('.slicer-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        el.querySelectorAll('.slicer-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        State.slicers[slicerKey] = pill.dataset.val;
        applyFiltersAndRender();
      });
    });
  }

  function navigateSlide(targetIndex) {
    if (targetIndex < 1 || targetIndex > State.totalSlides) return;
    const currentEl = document.getElementById(`slide-${State.currentSlide}`);
    const targetEl = document.getElementById(`slide-${targetIndex}`);
    if (currentEl) currentEl.classList.remove('active');
    if (targetEl) targetEl.classList.add('active');

    State.currentSlide = targetIndex;
    if (window.location.hash !== `#slide-${targetIndex}`) {
      window.location.hash = `#slide-${targetIndex}`;
    }
    renderCurrentSlide();
  }

  function checkHashNavigation() {
    if (window.location.hash) {
      const match = window.location.hash.match(/slide-(\d+)/);
      if (match) {
        const target = parseInt(match[1], 10);
        if (target >= 1 && target <= State.totalSlides) {
          navigateSlide(target);
        }
      }
    }
  }

  function createNavigationDots() {
    const dotsCont = document.getElementById('nav-dots');
    if (!dotsCont) return;
    dotsCont.innerHTML = '';
    for (let i = 1; i <= State.totalSlides; i++) {
      const dot = document.createElement('button');
      dot.className = `dot-btn ${i === 1 ? 'active' : ''}`;
      dot.title = `Go to Slide ${i}`;
      dot.addEventListener('click', () => navigateSlide(i));
      dotsCont.appendChild(dot);
    }
  }

  function toggleSlicer() {
    const panel = document.getElementById('slicer-panel');
    const btn = document.getElementById('toggle-slicer-btn');
    if (panel) panel.classList.toggle('collapsed');
    if (btn) btn.classList.toggle('active');
    setTimeout(resizeAllCharts, 320);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => console.warn(err));
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
    }
  }

  function resizeAllCharts() {
    Object.values(State.charts).forEach(ch => {
      if (ch && typeof ch.resize === 'function') ch.resize();
    });
  }

  function animateValue(elementId, targetVal, isCurrency = false, suffix = '') {
    const el = document.getElementById(elementId);
    if (!el) return;
    if (isCurrency) {
      el.textContent = formatINR(targetVal, true);
    } else {
      el.textContent = (targetVal).toFixed(2) + suffix;
    }
  }

  function setupCSVDownload(btnId, filename, dataGetter) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener('click', () => {
      const csvStr = dataGetter();
      const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
    });
  }

  function getProductTableCSV() {
    const headers = ['ProductName', 'Category', 'UnitsSold', 'NetRevenue', 'TotalCost', 'NetProfit', 'ProfitMargin', 'ProfitContribPct'];
    const rows = [];
    const prodMap = {};
    State.filteredOrders.forEach(o => {
      const p = o.ProductName;
      if (!prodMap[p]) prodMap[p] = { cat: o.Category, units: 0, rev: 0, cost: 0 };
      prodMap[p].units += o.Quantity;
      prodMap[p].rev += o.Revenue;
      prodMap[p].cost += o.Cost;
    });

    const totProfit = Object.values(prodMap).reduce((a, b) => a + (b.rev - b.cost), 0);
    Object.entries(prodMap).forEach(([p, d]) => {
      const profit = d.rev - d.cost;
      const margin = d.rev > 0 ? (profit / d.rev) : 0;
      const contrib = totProfit > 0 ? (profit / totProfit) : 0;
      rows.push([p, d.cat, d.units, d.rev.toFixed(2), d.cost.toFixed(2), profit.toFixed(2), (margin * 100).toFixed(2) + '%', (contrib * 100).toFixed(2) + '%']);
    });
    return [headers.join(','), ...rows.map(r => r.map(c => `"${c}"`).join(','))].join('\n');
  }

  function getMasterCatalogCSV() {
    return getProductTableCSV();
  }

  function getMonthlyMatrixCSV() {
    const headers = ['Month', 'MealsRev', 'MealsProfit', 'SnacksRev', 'SnacksProfit', 'BeveragesRev', 'BeveragesProfit', 'TotalRev', 'TotalProfit'];
    const matrix = {};
    State.filteredOrders.forEach(o => {
      const m = o.Month;
      const c = o.Category;
      if (!matrix[m]) matrix[m] = { MealsRev: 0, MealsProfit: 0, SnacksRev: 0, SnacksProfit: 0, BeveragesRev: 0, BeveragesProfit: 0 };
      if (c === 'Meals') { matrix[m].MealsRev += o.Revenue; matrix[m].MealsProfit += o.Profit; }
      else if (c === 'Snacks') { matrix[m].SnacksRev += o.Revenue; matrix[m].SnacksProfit += o.Profit; }
      else if (c === 'Beverages') { matrix[m].BeveragesRev += o.Revenue; matrix[m].BeveragesProfit += o.Profit; }
    });

    const rows = Object.entries(matrix).sort().map(([m, d]) => {
      const totRev = d.MealsRev + d.SnacksRev + d.BeveragesRev;
      const totProfit = d.MealsProfit + d.SnacksProfit + d.BeveragesProfit;
      return [m, d.MealsRev.toFixed(2), d.MealsProfit.toFixed(2), d.SnacksRev.toFixed(2), d.SnacksProfit.toFixed(2), d.BeveragesRev.toFixed(2), d.BeveragesProfit.toFixed(2), totRev.toFixed(2), totProfit.toFixed(2)];
    });
    return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  }

  function escapeHTML(str) {
    if (!str) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function debounce(fn, ms) {
    let timer;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  // =========================================================================
  // Application Entrypoint
  // =========================================================================
  window.addEventListener('DOMContentLoaded', loadDataPipeline);

})();
