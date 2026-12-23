/* Dashboard tab of the health app. The numbers come from getDashboard() in the Apps Script
   project "Workout Logger" (repo pgp-rental-system, apps-script/workout-logger/Dashboard.js). */
window.Dash = (function () {
// Colorblind-safe palette: blue / orange / purple / yellow / cyan. No red-green pairs.
const C = { blue:'#38bdf8', orange:'#fb923c', purple:'#c084fc', yellow:'#facc15', cyan:'#67e8f9', magenta:'#f472b6', amber:'#fbbf24', slate:'#94a3b8',
  deepBlue:'#3b82f6', deepOrange:'#ea6a12', white:'#f1f5f9' };
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

let DATA = null, chartConfigs = {}, modalChart = null, moreBuilt = false, charts = [], shown = false;

/* ------------------------------- helpers -------------------------------- */
function n(v){ return typeof v === 'number' && isFinite(v) ? v : null; }
function fmt(v, d){ return n(v) === null ? '—' : Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d }); }
function avg(a){ const x = a.filter(v => n(v) !== null); return x.length ? x.reduce((s,v)=>s+v,0)/x.length : null; }
function dayNum(key){ const p = key.split('-').map(Number); return Math.round(Date.UTC(p[0], p[1]-1, p[2]) / 86400000); }
function dayLabel(x, withYear){ const d = new Date(x * 86400000); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate() + (withYear ? ', ' + d.getUTCFullYear() : ''); }
function monthStarts(min, max){
  const out = [], d = new Date(min * 86400000);
  for (let y = d.getUTCFullYear(), m = d.getUTCMonth(); ; m++) {
    const x = Math.round(Date.UTC(y, m, 1) / 86400000);
    if (x > max) break;
    if (x >= min) out.push(x);
  }
  const step = Math.ceil(out.length / 6);
  return out.filter((_, i) => (out.length - 1 - i) % step === 0);
}
function tickLabel(x){ const d = new Date(x * 86400000); return MONTHS[d.getUTCMonth()] + " '" + String(d.getUTCFullYear()).slice(2); }

/** Points {x,y} for rows where key has a value. Missing rows are simply absent. */
function pts(rows, key, extra){
  return rows.filter(r => n(r[key]) !== null).map(r => Object.assign({ x: dayNum(r.date), y: r[key] }, extra ? extra(r) : {}));
}
/** Axis range covering every week, so the scale stays put while swiping. */
function fixedRange(rows, keys, step){
  const v = rows.flatMap(r => keys.map(k => n(r[k]))).filter(x => x !== null);
  return v.length ? { min: Math.floor(Math.min(...v) / step) * step, max: Math.ceil(Math.max(...v) / step) * step } : {};
}
function ptsFromArray(rows, arr){
  return rows.map((r,i) => ({ x: dayNum(r.date), y: arr[i] })).filter(p => n(p.y) !== null);
}

/**
 * Line dataset. maxGapDays: gaps longer than this break the line
 * (so nothing is drawn across long stretches with no data).
 */
function line(label, data, color, o){
  o = o || {};
  return {
    type: 'line', label, data, borderColor: color, backgroundColor: color + '33',
    yAxisID: o.y || 'y', borderWidth: o.width || 2.5, tension: 0.3,
    pointRadius: o.points ? 3 : o.shape ? 4 : 0, pointStyle: o.shape || 'circle', pointBackgroundColor: color, pointHoverRadius: 6, pointHitRadius: 18,
    borderDash: o.dash || [], fill: false,
    spanGaps: o.maxGapDays || 10, isGoal: !!o.goal, order: o.goal ? 9 : 1
  };
}
function goalLine(label, value, color, axis, xmin, xmax){
  return line(label, [{ x: xmin, y: value }, { x: xmax, y: value }], color, { y: axis, dash: [6,6], width: 1.5, goal: true, maxGapDays: 100000 });
}
function bars(label, data, color, axis){
  return { type: 'bar', label, data, backgroundColor: color + 'aa', borderColor: color, borderWidth: 1, yAxisID: axis || 'y', barThickness: 5, order: 2 };
}

function options(o, isModal){
  o = o || {};
  const fs = isModal ? 13 : 11;
  const axis = (title, pos, extra) => Object.assign({
    position: pos, grace: '5%',
    ticks: { color: '#94a3b8', font: { size: fs } },
    grid: pos === 'left' ? { color: 'rgba(255,255,255,.06)' } : { drawOnChartArea: false },
    title: { display: !!title, text: title, color: '#94a3b8', font: { size: fs, weight: '600' } }
  }, extra || {});
  const scales = {
    x: {
      type: 'linear', min: o.recentDays ? Math.max(o.xmin, o.xmax - o.recentDays) : o.xmin, max: o.xmax,
      afterBuildTicks: o.recentDays ? s => { s.ticks = monthStarts(s.min, s.max).map(value => ({ value })); } : undefined,
      ticks: { color: '#94a3b8', font: { size: fs }, maxTicksLimit: isModal ? 10 : 7, callback: v => tickLabel(v) },
      grid: { color: 'rgba(255,255,255,.04)' }
    },
    y: axis(o.yTitle, 'left', o.yExtra)
  };
  if (o.y1Title) scales.y1 = axis(o.y1Title, 'right', o.y1Extra);
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    plugins: {
      legend: { labels: { color: '#dbeafe', boxWidth: 12, usePointStyle: true, padding: 12, font: { size: isModal ? 13 : 12 },
        filter: (item, data) => !data.datasets[item.datasetIndex].isGoal || !!o.showGoalsInLegend } },
      tooltip: {
        backgroundColor: 'rgba(15,23,42,.96)', borderColor: 'rgba(255,255,255,.15)', borderWidth: 1, padding: 10,
        filter: item => !item.dataset.isGoal,
        callbacks: {
          title: items => items.length ? (o.weekly ? 'Week of ' : '') + dayLabel(items[0].parsed.x, true) : '',
          label: o.tooltipLabel || (item => item.dataset.label + ': ' + fmt(item.parsed.y, o.digits === undefined ? 1 : o.digits))
        }
      },
      zoom: isModal ? {
        pan: { enabled: true, mode: 'x', onPanComplete: o.recentDays ? hideTooltip : undefined },
        zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' },
        limits: { x: o.recentDays ? { min: o.xmin, max: o.xmax, minRange: 28 } : { min: 'original', max: 'original' } }
      } : { zoom: { wheel: { enabled: false }, pinch: { enabled: false } }, pan: { enabled: false } }
    },
    scales
  };
}

/** After a swipe the last tapped week may be off screen, so its box goes away. */
function hideTooltip(ctx){ ctx.chart.setActiveElements([]); ctx.chart.tooltip.setActiveElements([], { x: 0, y: 0 }); ctx.chart.update('none'); }

function makeChart(canvasId, datasets, o, isModal){
  const el = document.getElementById(canvasId);
  if (!el) return null;
  const c = new Chart(el, { type: 'line', data: { datasets }, options: options(o, isModal) });
  if (!isModal) charts.push(c);
  return c;
}

/* ------------------------------- indexes -------------------------------- */
function rollingAvg(rows, key, w){ return rows.map((_,i) => avg(rows.slice(Math.max(0,i-w+1), i+1).map(r => r[key]))); }
function zSeries(vals){
  const xs = vals.filter(v => n(v) !== null); if (!xs.length) return vals.map(() => null);
  const m = avg(xs), sd = Math.sqrt(avg(xs.map(x => (x-m)*(x-m))) || 0);
  return vals.map(v => n(v) === null || !sd ? null : (v-m)/sd);
}
/** Body Comp Index: abdomen 50%, tape body fat 30%, weight 20%. Higher = leaner. */
function bodyCompIndex(rows){
  const wz = zSeries(rollingAvg(rows,'weight',4)), az = zSeries(rollingAvg(rows,'abdomen',4)), bz = zSeries(rollingAvg(rows,'bfTape',4));
  return rows.map((r,i) => {
    if (n(r.weight) === null && n(r.abdomen) === null) return null;   // no new body data that week: no point
    const p = [];
    if (n(wz[i]) !== null) p.push(-0.20*wz[i]);
    if (n(az[i]) !== null) p.push(-0.50*az[i]);
    if (n(bz[i]) !== null) p.push(-0.30*bz[i]);
    return p.length ? 100 + p.reduce((a,b)=>a+b,0)*10 : null;
  });
}
function recoveryIndex(rows){
  const h = zSeries(rollingAvg(rows,'hrv',4)), r = zSeries(rollingAvg(rows,'rhr',4)), s = zSeries(rollingAvg(rows,'sleepScore',4));
  return rows.map((row,i) => {
    if (n(row.hrv) === null && n(row.sleepScore) === null) return null;
    const p = [];
    if (n(h[i]) !== null) p.push(0.40*h[i]);
    if (n(r[i]) !== null) p.push(-0.30*r[i]);
    if (n(s[i]) !== null) p.push(0.30*s[i]);
    return p.length ? Math.max(0, Math.min(100, 65 + p.reduce((a,b)=>a+b,0)*12)) : null;
  });
}

/* --------------------------------- KPIs --------------------------------- */
function ageText(k){
  if (!k.date) return 'No data';
  const when = dayLabel(dayNum(k.date), false);
  const ago = k.ageDays === 0 ? 'today' : k.ageDays === 1 ? 'yesterday' : k.ageDays + ' days ago';
  return (k.stale ? '⚠ ' : '') + (k.dateLabel ? k.dateLabel + ' ' : '') + when + ' · ' + ago;
}
function kpiHtml(k){
  const delta = n(k.delta) === null ? '' :
    `<div class="delta ${k.state}">${k.delta > 0 ? '↑' : k.delta < 0 ? '↓' : '→'} ${fmt(Math.abs(k.delta), 1)} ${k.deltaLabel}</div>`;
  return `<div class="kpi ${k.stale ? 'stale' : ''}">
    <div class="label">${k.label}</div>
    <div class="value">${fmt(k.value, k.digits)}<span class="unit">${k.unit || ''}</span></div>
    <div class="sub">${k.sub || ''}</div>
    ${delta}
    <div class="age">${ageText(k)}</div>
  </div>`;
}

/* -------------------------------- layout -------------------------------- */
function card(id, title, caption, cls, info){
  const infoBtn = info ? `<button class="icon-btn" title="How this is calculated" onclick="event.stopPropagation(); Dash.openInfo('${id}')">i</button>` : '';
  return `<div class="card ${cls || ''}" onclick="Dash.openModal('${id}')">
    <div class="card-head"><h3>${title}</h3>${infoBtn}</div>
    <div class="caption">${caption}</div>
    <div class="chartBox"><canvas id="${id}"></canvas></div>
  </div>`;
}

function render(data){
  const wasOpen = !!(document.getElementById('dash-more') || {}).open, y = window.scrollY;
  charts.forEach(c => c.destroy()); charts = [];
  DATA = data; moreBuilt = false;
  document.getElementById('dash-kpis').innerHTML = data.kpis.map(kpiHtml).join('');

  const content = document.getElementById('dash-content');
  content.className = '';
  content.innerHTML =
    card('lead', 'Abdomen & Weight', 'Abdomen tape readings (orange, right axis) and weekly average weight (blue, left axis). Dashed lines are the goals: 33.5 in and 175 lb. Tap a dot for the tape body-fat estimate.', 'lead') +
    card('recovery', 'HRV & Resting Heart Rate', 'Weekly averages from Oura. HRV up and resting HR down means better recovery.') +
    `<details class="more" id="dash-more" ontoggle="if(this.open) Dash.buildMore()">
      <summary>More charts</summary>
      <div class="subhead">Body, food, sleep, training</div>
      <div class="grid">
        ${card('bfTape', 'Body Fat (tape estimate)', 'US Navy formula from abdomen, neck and height. Goal 15%. Replaces Renpho body fat.', '', 'bfTape')}
        ${card('nutrition', 'Calories & Macros', 'Last 3 months, weekly average of logged days. Calories left, grams right. Tap to open and swipe back to older weeks.')}
        ${card('sleep', 'Sleep Score', 'Weekly average Oura sleep score.')}
        ${card('training', 'Training', 'Days trained per week (bars) and weekly volume (line).')}
        ${card('last30', 'Last 30 Days', 'Daily calories, sleep score and training volume. Empty days are days with no data.')}
        ${card('recoveryIndex', 'Recovery Index', 'Blend of HRV, resting HR and sleep, scored against your own history.', '', 'recoveryIndex')}
      </div>
      <div class="subhead">Body Comp vs …</div>
      <div class="grid">
        ${card('bcCalories', 'Body Comp vs Calories', 'Body Comp Index against weekly average calories.', '', 'bodyComp')}
        ${card('bcWorkout', 'Body Comp vs Workout Load', 'Body Comp Index against weekly training volume.', '', 'bodyComp')}
        ${card('bcRecoveryMetrics', 'Body Comp vs Recovery Metrics', 'Body Comp Index against HRV, resting HR and sleep score.', '', 'bodyComp')}
        ${card('bcRecoveryIndex', 'Body Comp vs Recovery Index', 'Is body composition improving with better or worse recovery?', '', 'bodyComp')}
        ${card('bcSleepHrv', 'Body Comp vs Sleep / HRV', 'Body Comp Index against sleep score and HRV.', '', 'bodyComp')}
      </div>
    </details>`;

  buildConfigs();
  drawCharts();
  if (wasOpen) document.getElementById('dash-more').open = true;
  window.scrollTo(0, y);
}

/** Charts need the chart library, which loads after the numbers are already on screen. */
function drawCharts(){
  loadLibs().then(() => {
    if (!DATA || !shown || charts.length) return;
    chartConfigs.lead.build('lead', false);
    chartConfigs.recovery.build('recovery', false);
    if ((document.getElementById('dash-more') || {}).open) buildMore();
  }).catch(() => status('Charts could not load. Tap to retry.', true));
}

/* -------------------------------- charts -------------------------------- */
function buildConfigs(){
  const d = DATA, g = d.goals;
  const weekly = d.weeklyRows;
  const daily = d.dailyRows;
  const xmin = dayNum(d.startDate), xmax = dayNum(d.today);
  const W = { weekly: true, xmin, xmax };

  const abdPts = pts(daily, 'abdomen', r => ({ bf: r.bfTape }));
  const bfPts  = pts(daily, 'bfTape', r => ({ abd: r.abdomen, neck: r.neckUsed }));
  const bci = bodyCompIndex(weekly), ri = recoveryIndex(weekly);
  const bciDS = () => line('Body Comp Index', ptsFromArray(weekly, bci), C.cyan, { width: 3, maxGapDays: 35 });

  chartConfigs = {
    lead: {
      title: 'Abdomen & Weight',
      caption: 'Abdomen readings (right axis) and weekly average weight (left axis). Dashed = goals (33.5 in, 175 lb).',
      build: (id, m) => makeChart(id, [
        line('Weight (lb, weekly avg)', pts(weekly, 'weight'), C.blue, { maxGapDays: 35 }),
        line('Abdomen (in)', abdPts, C.orange, { y: 'y1', points: true, maxGapDays: 120, width: 3 }),
        goalLine('Goal weight 175 lb', g.weight, C.blue, 'y', xmin, xmax),
        goalLine('Goal abdomen 33.5 in', g.abdomen, C.orange, 'y1', xmin, xmax)
      ], {
        xmin, xmax, yTitle: 'lb', y1Title: 'in',
        yExtra: { suggestedMin: 160, suggestedMax: 185 }, y1Extra: { suggestedMin: 32, suggestedMax: 40 },
        tooltipLabel: item => {
          const p = item.raw;
          if (item.dataset.label.indexOf('Abdomen') === 0)
            return 'Abdomen: ' + fmt(p.y, 1) + ' in' + (n(p.bf) !== null ? '  (≈' + fmt(p.bf, 1) + '% body fat)' : '');
          return 'Weight, week of ' + dayLabel(p.x) + ': ' + fmt(p.y, 1) + ' lb';
        }
      }, m)
    },

    recovery: {
      title: 'HRV & Resting Heart Rate',
      caption: 'Weekly averages from Oura. HRV in ms (left), resting HR in bpm (right).',
      build: (id, m) => makeChart(id, [
        line('HRV (ms)', pts(weekly, 'hrv'), C.blue, { maxGapDays: 21 }),
        line('Resting HR (bpm)', pts(weekly, 'rhr'), C.orange, { y: 'y1', maxGapDays: 21 })
      ], Object.assign({ yTitle: 'ms', y1Title: 'bpm' }, W), m)
    },

    bfTape: {
      title: 'Body Fat (tape estimate)',
      caption: 'US Navy formula: abdomen, neck, height 67.85 in. Dashed = 15% goal.',
      build: (id, m) => makeChart(id, [
        line('Body fat % (tape)', bfPts, C.purple, { points: true, maxGapDays: 120, width: 3 }),
        goalLine('Goal 15%', g.bodyFat, C.purple, 'y', xmin, xmax)
      ], { xmin, xmax, yTitle: '%', yExtra: { suggestedMin: 12, suggestedMax: 26 },
           tooltipLabel: item => fmt(item.raw.y, 1) + '%  (abdomen ' + fmt(item.raw.abd, 1) + ', neck ' + fmt(item.raw.neck, 1) + ')' }, m)
    },

    nutrition: {
      title: 'Calories & Macros',
      caption: 'Weekly averages. Calories left axis, grams right axis. Swipe right for older weeks, pinch to see more at once. Reset returns to the last 3 months.',
      build: (id, m) => makeChart(id, [
        // Told apart by brightness, marker shape and dashes as well as color.
        line('Calories', pts(weekly, 'calories'), C.yellow, { width: 3.5 }),
        line('Protein (g)', pts(weekly, 'protein'), C.deepBlue, { y: 'y1', shape: 'circle' }),
        line('Fat (g)', pts(weekly, 'fat'), C.deepOrange, { y: 'y1', shape: 'rect' }),
        line('Carbs (g)', pts(weekly, 'carbs'), C.white, { y: 'y1', shape: 'triangle', dash: [5,4] })
      ], Object.assign({ yTitle: 'kcal', y1Title: 'grams', recentDays: 91,
        yExtra: fixedRange(weekly, ['calories'], 200), y1Extra: fixedRange(weekly, ['protein', 'fat', 'carbs'], 20), digits: 0 }, W), m)
    },

    sleep: {
      title: 'Sleep Score',
      caption: 'Weekly average Oura sleep score.',
      build: (id, m) => makeChart(id, [
        line('Sleep score', pts(weekly, 'sleepScore'), C.purple, { maxGapDays: 21, width: 3 })
      ], Object.assign({ yTitle: 'score' }, W), m)
    },

    training: {
      title: 'Training',
      caption: 'Days trained per week (bars, left) and weekly volume (line, right).',
      build: (id, m) => makeChart(id, [
        bars('Days trained', weekly.map(r => ({ x: dayNum(r.date), y: r.workoutDays })), C.amber, 'y'),
        line('Volume', pts(weekly, 'workoutLoad'), C.blue, { y: 'y1', maxGapDays: 10 })
      ], Object.assign({ yTitle: 'days', y1Title: 'volume', digits: 0, y1Extra: { min: 0 }, yExtra: { min: 0, suggestedMax: 5, ticks: { stepSize: 1, color: '#94a3b8' } } }, W), m)
    },

    last30: (() => {
      const end = dayNum(d.today), start = end - 29;
      const rows = daily.filter(r => dayNum(r.date) >= start);
      return {
        title: 'Last 30 Days',
        caption: 'Daily calories and training volume (left), sleep score (right). Gaps are days with no data.',
        build: (id, m) => makeChart(id, [
          line('Calories', pts(rows, 'calories'), C.yellow, { points: true, maxGapDays: 1 }),
          bars('Training volume', pts(rows, 'workoutVolume'), C.blue, 'y'),
          line('Sleep score', pts(rows, 'sleepScore'), C.purple, { y: 'y1', points: true, maxGapDays: 1 })
        ], { xmin: start, xmax: end, yTitle: 'kcal / volume', y1Title: 'score', digits: 0,
             yExtra: { min: 0 } }, m)
      };
    })(),

    recoveryIndex: {
      title: 'Recovery Index',
      caption: '0–100, scored against your own history. 80+ strong · 60–79 normal · below 60 under-recovered.',
      build: (id, m) => makeChart(id, [
        line('Recovery Index', ptsFromArray(weekly, ri), C.cyan, { width: 3, maxGapDays: 21 })
      ], Object.assign({ yTitle: '0–100', yExtra: { min: 0, max: 100 }, digits: 0 }, W), m)
    },

    bcCalories: {
      title: 'Body Comp vs Calories', caption: 'Body Comp Index (left) against weekly average calories (right).',
      build: (id, m) => makeChart(id, [ bciDS(), line('Calories', pts(weekly, 'calories'), C.yellow, { y: 'y1' }) ],
        Object.assign({ yTitle: 'index', y1Title: 'kcal', digits: 0 }, W), m)
    },
    bcWorkout: {
      title: 'Body Comp vs Workout Load', caption: 'Body Comp Index (left) against weekly training volume (right).',
      build: (id, m) => makeChart(id, [ bciDS(), line('Workout volume', pts(weekly, 'workoutLoad'), C.orange, { y: 'y1' }) ],
        Object.assign({ yTitle: 'index', y1Title: 'volume', digits: 0, y1Extra: { min: 0 } }, W), m)
    },
    bcRecoveryMetrics: {
      title: 'Body Comp vs Recovery Metrics', caption: 'Body Comp Index (left) against HRV, resting HR and sleep score (right).',
      build: (id, m) => makeChart(id, [ bciDS(),
        line('HRV (ms)', pts(weekly, 'hrv'), C.blue, { y: 'y1', maxGapDays: 21 }),
        line('Resting HR (bpm)', pts(weekly, 'rhr'), C.orange, { y: 'y1', maxGapDays: 21 }),
        line('Sleep score', pts(weekly, 'sleepScore'), C.purple, { y: 'y1', maxGapDays: 21 })
      ], Object.assign({ yTitle: 'index', y1Title: 'recovery' }, W), m)
    },
    bcRecoveryIndex: {
      title: 'Body Comp vs Recovery Index', caption: 'Body Comp Index (left) against Recovery Index (right).',
      build: (id, m) => makeChart(id, [ bciDS(), line('Recovery Index', ptsFromArray(weekly, ri), C.purple, { y: 'y1', width: 3, maxGapDays: 21 }) ],
        Object.assign({ yTitle: 'body comp', y1Title: 'recovery 0–100' }, W), m)
    },
    bcSleepHrv: {
      title: 'Body Comp vs Sleep / HRV', caption: 'Body Comp Index (left) against sleep score and HRV (right).',
      build: (id, m) => makeChart(id, [ bciDS(),
        line('HRV (ms)', pts(weekly, 'hrv'), C.blue, { y: 'y1', maxGapDays: 21 }),
        line('Sleep score', pts(weekly, 'sleepScore'), C.purple, { y: 'y1', maxGapDays: 21 })
      ], Object.assign({ yTitle: 'body comp', y1Title: 'sleep / HRV' }, W), m)
    }
  };
}

function buildMore(){
  if (moreBuilt || !DATA || !window.Chart) return;
  moreBuilt = true;
  ['bfTape','nutrition','sleep','training','last30','recoveryIndex','bcCalories','bcWorkout','bcRecoveryMetrics','bcRecoveryIndex','bcSleepHrv']
    .forEach(id => { try { chartConfigs[id].build(id, false); } catch (e) { console.error(id, e); } });
}

/* -------------------------------- modals -------------------------------- */
function openModal(id){
  const cfg = chartConfigs[id]; if (!cfg || !window.Chart) return;
  document.getElementById('dash-modalTitle').textContent = cfg.title;
  document.getElementById('dash-modalCaption').textContent = cfg.caption;
  if (modalChart) { modalChart.destroy(); modalChart = null; }
  document.getElementById('dash-modalWrap').innerHTML = '<canvas id="dash-modalCanvas"></canvas>';
  document.getElementById('dash-modal').classList.add('open');
  requestAnimationFrame(() => { modalChart = cfg.build('dash-modalCanvas', true); });
}
function closeModal(){
  document.getElementById('dash-modal').classList.remove('open');
  if (modalChart) { modalChart.destroy(); modalChart = null; }
}
function resetModalZoom(){ if (modalChart && modalChart.resetZoom) modalChart.resetZoom(); }
document.addEventListener('keydown', e => { if (shown && e.key === 'Escape') { closeModal(); closeInfo(); } });

const INFO = {
  bfTape: { title: 'Tape body-fat estimate', body: `
    <p>US Navy circumference formula for men, using your abdomen reading, your most recent neck reading on or before that date, and height 67.85 in.</p>
    <div class="formula">BF% = 86.010 × log10(abdomen − neck)
      − 70.041 × log10(height) + 36.76</div>
    <p>Roughly 2 points of body fat per inch of abdomen. It's an estimate; a DEXA scan would anchor it.</p>
    <p><strong>Measure your neck with each abdomen reading.</strong> The last neck reading is from Dec 2025, so recent estimates reuse it.</p>` },
  recoveryIndex: { title: 'Recovery Index', body: `
    <p>Weekly HRV, resting HR and sleep score, each smoothed over 4 weeks and scored against your own history (z-score).</p>
    <div class="formula">Index = 65 + 12 × ( 0.40·z(HRV) − 0.30·z(RHR) + 0.30·z(Sleep) )
clamped to 0–100</div>
    <p>It is relative to your own past, so the same week can score differently as history grows. Use it for direction, not as an absolute number.</p>` },
  bodyComp: { title: 'Body Comp Index', body: `
    <p>Weekly abdomen (50%), tape body fat (30%) and weight (20%), each smoothed over 4 weeks and scored against your own history. Higher = leaner.</p>
    <div class="formula">Index = 100 − 10 × ( 0.50·z(abdomen) + 0.30·z(tape BF) + 0.20·z(weight) )</div>
    <p>Renpho body fat is no longer part of it. Weeks with no weigh-in and no tape reading have no point.</p>` }
};
function openInfo(id){
  const i = INFO[id]; if (!i) return;
  document.getElementById('dash-infoTitle').textContent = i.title;
  document.getElementById('dash-infoBody').innerHTML = i.body;
  document.getElementById('dash-infoModal').classList.add('open');
}
function closeInfo(){ document.getElementById('dash-infoModal').classList.remove('open'); }

/* ------------------------ loading and phone copy ------------------------
   The last numbers are kept on the phone (dash:data). Opening the tab shows them
   at once, then the sheet's current numbers replace them when Google answers. */
const COPY = 'dash:data';
let loading = false, fetchedAt = 0, libs = null, mounted = false;

function readCopy(){ try { const c = JSON.parse(localStorage.getItem(COPY) || 'null'); return c && c.kpis && c.weeklyRows ? c : null; } catch (e) { return null; } }
function saveCopy(d){ try { localStorage.setItem(COPY, JSON.stringify(d)); } catch (e) {} }
function same(a, b){ return JSON.stringify(Object.assign({}, a, { generatedAt: '' })) === JSON.stringify(Object.assign({}, b, { generatedAt: '' })); }

function localDay(){ const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
/** A saved copy may be from an earlier day: recount "days ago" and the amber warning for today. */
function reAge(d){
  const today = localDay();
  d.kpis.forEach(k => {
    if (!k.date) return;
    k.ageDays = Math.max(0, dayNum(today) - dayNum(k.date));
    if (typeof k.staleDays === 'number') k.stale = k.ageDays > k.staleDays;
  });
  return d;
}

function loadLibs(){
  if (window.Chart && window.ChartZoom) return Promise.resolve();
  if (libs) return libs;
  const add = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); });
  libs = add('chart.umd.min.js').then(() => add('hammer.min.js')).then(() => add('chartjs-plugin-zoom.min.js')).catch(e => { libs = null; throw e; });
  return libs;
}

function when(d){ const p = String(d.generatedAt).split(' '), t = (p[1] || '0:0').split(':'), h = +t[0]; return (p[0] === localDay() ? '' : dayLabel(dayNum(p[0])) + ', ') + (h % 12 || 12) + ':' + t[1] + (h < 12 ? ' AM' : ' PM'); }
function status(text, old){ const el = document.getElementById('dash-generated'); el.textContent = text; el.classList.toggle('old', !!old); }

function mount(){
  if (mounted) return; mounted = true;
  document.getElementById('dash').innerHTML = `
  <div class="wrap">
    <div class="hero"><div class="pill" id="dash-generated">Loading…</div></div>
    <div id="dash-kpis" class="kpis"></div>
    <div id="dash-content" class="loading">Loading data…</div>
  </div>
  <div id="dash-modal" class="modal" role="dialog" aria-modal="true">
    <div class="modal-header"><div class="modal-title" id="dash-modalTitle"></div>
      <div><button onclick="Dash.resetModalZoom()">Reset</button><button onclick="Dash.closeModal()">Close</button></div></div>
    <div class="modal-body"><div class="modal-caption" id="dash-modalCaption"></div><div class="modal-canvas-wrap" id="dash-modalWrap"></div></div>
  </div>
  <div id="dash-infoModal" class="info-modal" role="dialog" aria-modal="true">
    <div class="info-box"><h3 id="dash-infoTitle"></h3><div id="dash-infoBody"></div><button class="info-close" onclick="Dash.closeInfo()">Got it</button></div>
  </div>`;
  document.getElementById('dash-generated').onclick = () => { if (DATA) drawCharts(); refresh(true); };
}

function refresh(force){
  if (loading || (!force && Date.now() - fetchedAt < 60000)) return Promise.resolve();
  loading = true;
  if (shown && DATA) status('Saved copy from ' + when(DATA) + ' · updating…', false);
  return window.__wlApi('getDashboard', []).then(d => {
    loading = false; fetchedAt = Date.now(); saveCopy(d);
    if (!shown) { DATA = null; return; }
    if (!DATA || !same(d, DATA)) render(d); else DATA = d;
    status('Updated ' + when(d), false);
  }).catch(e => {
    loading = false;
    if (!shown) return;
    if (DATA) status('Saved copy from ' + when(DATA) + ' · could not update, tap to retry', true);
    else { const c = document.getElementById('dash-content'); c.className = 'error'; c.textContent = 'Dashboard failed to load: ' + (e && e.message ? e.message : e); status('Tap to retry', true); }
  });
}

function show(){
  mount(); shown = true;
  document.getElementById('dash').classList.add('on');
  if (!DATA) { const c = readCopy(); if (c) { render(reAge(c)); status((Date.now() - fetchedAt < 60000 ? 'Updated ' : 'Saved copy from ') + when(c), false); } }
  else if (!charts.length) drawCharts();
  refresh(false);
}
function hide(){ if (!mounted) return; shown = false; closeModal(); closeInfo(); document.getElementById('dash').classList.remove('on'); }
/** First time only: fetch the numbers quietly so the tab opens with something in it. */
function prefetch(){ if (!readCopy()) refresh(false); }
document.addEventListener('visibilitychange', () => { if (shown && document.visibilityState === 'visible') refresh(false); });

return { show, hide, prefetch, openModal, closeModal, resetModalZoom, openInfo, closeInfo, buildMore };
})();
