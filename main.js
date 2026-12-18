import { createChart, CandlestickSeries, LineSeries, HistogramSeries } from 'lightweight-charts';

const $ = (id) => document.getElementById(id);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const API = 'https://data-api.binance.vision/api/v3';

const set = { sma: false, ema: false, vol: true, rsi: false, light: false, gridlines: true, log: false,
  up: '#20c997', down: '#f0506e', layout: '2', ...read('settings', {}) };
const drawings = read('drawings', {});
const views = read('views2', [['BTCUSDT','1h'],['ETHUSDT','1h'],['SOLUSDT','15m'],['BNBUSDT','1d']]);
let watchList = read('watch', ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT','ADAUSDT']);
const known = new Set();
let cells = [], active, tool = '', ticker = [];

const sma = (d, n) => d.slice(n - 1).map((c, i) => ({ time: c.time, value: d.slice(i, i + n).reduce((s, x) => s + x.close, 0) / n }));
const ema = (d, n) => { let v = d[0]?.close; return d.map((c) => ({ time: c.time, value: (v += (c.close - v) * 2 / (n + 1)) })); };
const rsi = (d, n = 14) => {
  let up = 0, down = 0;
  return d.slice(1).map((c, i) => {
    const ch = c.close - d[i].close, k = Math.min(i + 1, n);
    up += (Math.max(ch, 0) - up) / k; down += (Math.max(-ch, 0) - down) / k;
    return { time: c.time, value: up + down ? 100 * up / (up + down) : 50 };
  }).slice(n - 1);
};
const fmt = (n) => (+n).toFixed(n >= 100 ? 2 : n >= 1 ? 3 : n >= .01 ? 5 : 8);
const base = (s) => s.replace(/(USDT|USDC|FDUSD|TUSD|BUSD|USDP|BTC|ETH|BNB|EUR|TRY|BRL|GBP|JPY|AUD|RUB|ARS)$/, '') || s;
const hue = (s) => [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 7);
function badge(el, s) { el.textContent = base(s).slice(0, 3); el.style.background = `linear-gradient(135deg,hsl(${hue(s)} 75% 55%),hsl(${(hue(s) + 40) % 360} 75% 42%))`; }

function theme() {
  const bg = set.light ? '#ffffff' : 'rgba(0,0,0,0)', text = set.light ? '#12203c' : '#9fb0d4';
  const line = { color: set.light ? '#e8edf5' : '#121b36', visible: set.gridlines };
  return { layout: { background: { color: bg }, textColor: text, fontFamily: 'Inter, system-ui, sans-serif' }, grid: { vertLines: line, horzLines: line },
    timeScale: { timeVisible: true, borderVisible: false }, rightPriceScale: { mode: set.log ? 1 : 0, minimumWidth: 80, borderVisible: false },
    crosshair: { vertLine: { color: '#3b7bff88', labelBackgroundColor: '#3b7bff' }, horzLine: { color: '#3b7bff88', labelBackgroundColor: '#3b7bff' } } };
}

function indicators(c) {
  c.extra.forEach(([s]) => c.chart.removeSeries(s));
  c.extra = [];
  const add = (type, calc, opts, pane = 0) => {
    const s = c.chart.addSeries(type, { priceLineVisible: false, lastValueVisible: false, ...opts }, pane);
    s.setData(calc(c.data)); c.extra.push([s, calc]); return s;
  };
  if (set.sma) add(LineSeries, (d) => sma(d, 20), { color: '#f2b134', lineWidth: 1 });
  if (set.ema) add(LineSeries, (d) => ema(d, 50), { color: '#7aa2ff', lineWidth: 1 });
  if (set.vol) add(HistogramSeries, (d) => d.map((x) => ({ time: x.time, value: x.volume, color: (x.close >= x.open ? set.up : set.down) + '55' })), { priceScaleId: 'vol' })
    .priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  if (set.rsi) add(LineSeries, rsi, { color: '#b58cf0', lineWidth: 1 }, 1);
}
function style(c) {
  c.chart.applyOptions(theme());
  c.series.applyOptions({ upColor: set.up, downColor: set.down, wickUpColor: set.up, wickDownColor: set.down, borderVisible: false });
  indicators(c);
}

const step = (d) => d[1].time - d[0].time;
const toTime = (d, i) => d[0].time + i * step(d);
function toX(c, t) {
  const d = c.data;
  let i = d.findIndex((x) => x.time > t) - 1;
  if (i < 0) i = t < d[0].time ? (t - d[0].time) / step(d) : d.length - 1 + (t - d.at(-1).time) / step(d);
  return c.chart.timeScale().logicalToCoordinate(Math.round(i));
}
function paint(c) {
  const w = c.el.clientWidth, h = c.el.clientHeight;
  if (c.canvas.width !== w || c.canvas.height !== h) Object.assign(c.canvas, { width: w, height: h });
  const g = c.canvas.getContext('2d');
  g.clearRect(0, 0, w, h);
  if (c.data.length < 2) return;
  g.save(); g.beginPath(); g.rect(0, 0, c.chart.timeScale().width(), c.chart.panes()[0].getHeight()); g.clip();
  g.strokeStyle = g.fillStyle = '#4d8dff'; g.lineWidth = 1.5;
  const list = [...(drawings[c.symbol] || []), ...(c.start ? [{ type: 'dot', a: c.start }] : [])];
  for (const { type, a, b = a } of list) {
    const x1 = toX(c, a.t), x2 = toX(c, b.t), y1 = c.series.priceToCoordinate(a.p), y2 = c.series.priceToCoordinate(b.p);
    g.beginPath();
    if (type === 'dot') g.arc(x1, y1, 4, 0, 7);
    if (type === 'hline') { g.moveTo(0, y1); g.lineTo(w, y1); }
    if (type === 'trend') { g.moveTo(x1, y1); g.lineTo(x2, y2); }
    if (type === 'rect') g.rect(x1, y1, x2 - x1, y2 - y1);
    if (type === 'fib') for (const r of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
      const y = c.series.priceToCoordinate(b.p + (a.p - b.p) * r);
      g.moveTo(x1, y); g.lineTo(x2, y); g.fillText(r, Math.max(x1, x2) + 4, y + 3);
    }
    g.stroke();
  }
  g.restore();
}
function click(c, e) {
  if (!tool || !e.point || e.paneIndex || c.data.length < 2) return;
  const i = c.chart.timeScale().coordinateToLogical(e.point.x), p = c.series.coordinateToPrice(e.point.y);
  if (i === null || p === null) return;
  const pt = { t: toTime(c.data, i), p };
  if (tool !== 'hline' && !c.start) { c.start = pt; return; }
  (drawings[c.symbol] ||= []).push({ type: tool, a: c.start || pt, b: pt });
  c.start = null; write('drawings', drawings);
}

function showOhlc(c, b = c.data.at(-1)) {
  if (!b) { c.ohlc.textContent = ''; return; }
  const k = b.close >= b.open ? 'up' : 'dn';
  c.ohlc.innerHTML = `<span class="${k}">O ${fmt(b.open)}  H ${fmt(b.high)}  L ${fmt(b.low)}  C ${fmt(b.close)}</span>`;
}
function updateLive() {
  const on = cells.length && cells.every((c) => c.live);
  $('live').classList.toggle('on', on); $('dot').classList.toggle('on', on);
  $('livet').textContent = $('conn').textContent = on ? 'Live' : 'Connecting';
}

// One socket per chart. It is only replaced when its symbol or timeframe changes,
// and it reconnects with a growing delay if the connection drops.
function connect(c) {
  const id = c.request;
  clearTimeout(c.timer);
  if (c.socket) { c.socket.onclose = null; c.socket.close(); }
  const ws = (c.socket = new WebSocket(`wss://data-stream.binance.vision/ws/${c.symbol.toLowerCase()}@kline_${c.interval}`));
  ws.onopen = () => { c.live = true; c.retry = 0; updateLive(); };
  ws.onmessage = (e) => {
    if (id !== c.request || !c.data.length) return;
    const { k } = JSON.parse(e.data), bar = candle(k.t, k.o, k.h, k.l, k.c, k.v);
    if (c.data.at(-1).time === bar.time) c.data[c.data.length - 1] = bar; else c.data.push(bar);
    c.series.update(bar); c.extra.forEach(([s, f]) => s.setData(f(c.data)));
    c.px.textContent = fmt(bar.close);
    if (!c.hover) showOhlc(c);
  };
  ws.onclose = () => {
    c.live = false; updateLive();
    if (id === c.request) c.timer = setTimeout(() => connect(c), Math.min(1000 * 2 ** c.retry++, 15000));
  };
}
const candle = (t, o, h, l, cl, v) => ({ time: t / 1000, open: +o, high: +h, low: +l, close: +cl, volume: +v });

async function load(c) {
  const id = ++c.request;
  c.socket && (c.socket.onclose = null, c.socket.close()); clearTimeout(c.timer); c.live = false; updateLive();
  c.data = []; c.start = null; c.series.setData([]); indicators(c);
  c.msg.textContent = 'Loading…';
  try {
    const res = await fetch(`${API}/klines?symbol=${c.symbol}&interval=${c.interval}&limit=500`);
    if (!res.ok) throw new Error(res.status);
    const rows = await res.json();
    if (id !== c.request) return;
    c.data = rows.map((r) => candle(...r));
    c.series.setData(c.data); indicators(c); requestAnimationFrame(() => c.chart.timeScale().fitContent());
    c.msg.textContent = ''; c.px.textContent = fmt(c.data.at(-1).close); showOhlc(c);
    connect(c);
  } catch {
    if (id === c.request) c.msg.textContent = 'Could not load this pair. Try another symbol.';
  }
}

function select(c) {
  active = c;
  cells.forEach((x) => x.cell.classList.toggle('active', x === c));
  paintWatch();
}

function make(index) {
  const [symbol, interval] = views[index] || views[0];
  const cell = document.createElement('div');
  cell.className = 'cell';
  cell.innerHTML = `<div class="ch"><span class="badge"></span><input type="text" class="sym" list="syms" aria-label="Symbol" autocomplete="off">
    <select class="tf" aria-label="Timeframe">${['1m','5m','15m','1h','4h','1d'].map((x) => `<option>${x}</option>`).join('')}</select><span class="sp"></span><b class="px"></b></div>
    <div class="ohlc"></div><div class="body"><div class="chart"></div><canvas class="draw"></canvas><div class="msg"></div></div>`;
  $('grid').append(cell);
  const q = (s) => cell.querySelector(s);
  const chart = createChart(q('.chart'), { autoSize: true });
  const c = { cell, el: q('.chart'), canvas: q('canvas.draw'), msg: q('.msg'), ohlc: q('.ohlc'), px: q('.px'), badge: q('.badge'),
    chart, symbol, interval, index, data: [], extra: [], request: 0, retry: 0, live: false, series: chart.addSeries(CandlestickSeries) };
  const sym = q('.sym'), tf = q('.tf');
  sym.value = symbol; tf.value = interval; badge(c.badge, symbol);
  const apply = () => {
    const s = sym.value.trim().toUpperCase();
    if (known.size && !known.has(s)) { sym.value = c.symbol; return; }
    c.symbol = sym.value = s; c.interval = tf.value; badge(c.badge, s);
    views[c.index] = [s, c.interval]; write('views2', views); select(c); load(c);
  };
  sym.onchange = tf.onchange = apply;
  sym.onfocus = () => sym.select();
  cell.addEventListener('pointerdown', () => select(c), true);
  chart.subscribeClick((e) => click(c, e));
  chart.subscribeCrosshairMove((p) => { c.hover = !!p.time; showOhlc(c, p.seriesData?.get(c.series)); });
  style(c); load(c);
  return c;
}
function dispose(c) {
  c.request++; clearTimeout(c.timer);
  if (c.socket) { c.socket.onclose = null; c.socket.close(); }
  c.chart.remove(); c.cell.remove();
}
function build() {
  const n = +set.layout;
  $('grid').style.gridTemplate = `repeat(${n === 4 ? 2 : 1}, minmax(0, 1fr)) / repeat(${n === 1 ? 1 : 2}, minmax(0, 1fr))`;
  while (cells.length > n) dispose(cells.pop());
  while (cells.length < n) cells.push(make(cells.length));
  setTimeout(() => cells.forEach((c) => c.data.length && c.chart.timeScale().fitContent()), 80);
  document.querySelectorAll('[data-layout]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.layout === set.layout));
  if (!cells.includes(active)) select(cells[0]); else updateLive();
}

function paintWatch() {
  const wl = $('wl');
  for (const t of ticker) {
    if (!watchList.includes(t.symbol)) continue;
    let row = wl.querySelector(`[data-s="${t.symbol}"]`);
    if (!row) {
      row = document.createElement('div');
      row.className = 'row'; row.dataset.s = t.symbol;
      row.innerHTML = '<span class="badge"></span><b></b><span></span><span></span><em title="Remove">×</em>';
      badge(row.children[0], t.symbol);
      row.onclick = (e) => {
        if (e.target.tagName === 'EM') { watchList = watchList.filter((s) => s !== t.symbol); write('watch', watchList); row.remove(); return; }
        active.cell.querySelector('.sym').value = t.symbol; active.cell.querySelector('.sym').onchange();
      };
      wl.append(row);
    }
    const [, a, p, ch] = row.children, old = +p.dataset.v;
    a.textContent = base(t.symbol); p.textContent = fmt(t.lastPrice); p.dataset.v = t.lastPrice;
    ch.textContent = (+t.priceChangePercent >= 0 ? '+' : '') + (+t.priceChangePercent).toFixed(2) + '%';
    ch.className = +t.priceChangePercent >= 0 ? 'up' : 'dn';
    row.classList.toggle('sel', active?.symbol === t.symbol);
    if (old && old !== +t.lastPrice) { row.classList.remove('fu', 'fd'); void row.offsetWidth; row.classList.add(old < +t.lastPrice ? 'fu' : 'fd'); }
  }
  const d = ticker.find((t) => t.symbol === active?.symbol);
  if (d) {
    $('dname').textContent = d.symbol; $('big').textContent = fmt(d.lastPrice);
    $('dchg').className = +d.priceChangePercent >= 0 ? 'up' : 'dn';
    $('dchg').textContent = `${+d.priceChange >= 0 ? '+' : ''}${fmt(d.priceChange)} (${(+d.priceChangePercent).toFixed(2)}% 24h)`;
  }
}
async function watch() {
  try {
    const list = [...new Set([...watchList, ...(active ? [active.symbol] : [])])];
    const r = await fetch(`${API}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(list))}`);
    if (r.ok) { ticker = await r.json(); paintWatch(); }
  } catch {}
}
async function loadPairs() {
  try {
    const r = await fetch(`${API}/ticker/24hr`);
    const all = (await r.json()).filter((t) => +t.quoteVolume > 0).sort((a, b) => b.quoteVolume - a.quoteVolume);
    all.forEach((t) => known.add(t.symbol));
    $('syms').innerHTML = all.map((t) => `<option value="${t.symbol}">`).join('');
  } catch {}
}

for (const key of ['sma', 'ema', 'vol', 'rsi', 'light', 'gridlines', 'log', 'up', 'down']) {
  const input = $(key), box = input.type === 'checkbox';
  input[box ? 'checked' : 'value'] = set[key];
  input.onchange = () => {
    set[key] = input[box ? 'checked' : 'value']; write('settings', set);
    document.documentElement.classList.toggle('light', set.light); cells.forEach(style);
  };
}
document.querySelectorAll('[data-layout]').forEach((b) => (b.onclick = () => { set.layout = b.dataset.layout; write('settings', set); build(); }));
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => {
  tool = b.dataset.tool; cells.forEach((c) => (c.start = null));
  document.querySelectorAll('[data-tool]').forEach((x) => x.setAttribute('aria-pressed', x === b));
}));
document.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => {
  const c = active, sec = +b.dataset.r, last = c.data.at(-1)?.time;
  try { sec && last ? c.chart.timeScale().setVisibleRange({ from: last - sec, to: last }) : c.chart.timeScale().fitContent(); }
  catch { c.chart.timeScale().fitContent(); }
}));
$('undo').onclick = () => { drawings[active.symbol]?.pop(); write('drawings', drawings); };
$('clear').onclick = () => { delete drawings[active.symbol]; write('drawings', drawings); };
$('add').onclick = () => { if (!watchList.includes(active.symbol)) { watchList.push(active.symbol); write('watch', watchList); watch(); } };
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
$('shot').onclick = () => active.chart.takeScreenshot().toBlob((b) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${active.symbol}-${active.interval}.png`; a.click();
});

document.documentElement.classList.toggle('light', set.light);
build(); loadPairs(); watch(); setInterval(watch, 5000);
(function frame() { cells.forEach(paint); requestAnimationFrame(frame); })();
