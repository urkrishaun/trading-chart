import { createChart, CandlestickSeries, LineSeries, HistogramSeries } from 'lightweight-charts';

const $ = (id) => document.getElementById(id);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const set = { sma: false, ema: false, vol: true, rsi: false, light: false, gridlines: true, log: false,
  up: '#26a69a', down: '#ef5350', layout: '2', ...read('settings', {}) };
const drawings = read('drawings', {});
const views = read('views', [['BTCUSDT','1h'],['ETHUSDT','1h'],['SOLUSDT','15m'],['BNBUSDT','1d']]);
let cells = [], active, tool = '', ticker = [];

const sma = (d, n) => d.slice(n - 1).map((c, i) => ({ time: c.time, value: d.slice(i, i + n).reduce((s, x) => s + x.close, 0) / n }));
const ema = (d, n) => { let v = d[0]?.close; return d.map((c) => ({ time: c.time, value: (v += (c.close - v) * 2 / (n + 1)) })); };
const rsi = (d, n = 14) => {
  let up = 0, down = 0;
  return d.slice(1).map((c, i) => {
    const change = c.close - d[i].close, k = Math.min(i + 1, n);
    up += (Math.max(change, 0) - up) / k;
    down += (Math.max(-change, 0) - down) / k;
    return { time: c.time, value: up + down ? 100 * up / (up + down) : 50 };
  }).slice(n - 1);
};

function theme() {
  const bg = set.light ? '#ffffff' : '#0b1124', text = set.light ? '#17232e' : '#dbe4ec';
  const line = { color: set.light ? '#e8edf5' : '#141c38', visible: set.gridlines };
  return { layout: { background: { color: bg }, textColor: text }, grid: { vertLines: line, horzLines: line },
    timeScale: { timeVisible: true }, rightPriceScale: { mode: set.log ? 1 : 0, minimumWidth: 80 } };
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
  if (set.vol) add(HistogramSeries, (d) => d.map((x) => ({ time: x.time, value: x.volume, color: (x.close >= x.open ? set.up : set.down) + '66' })), { priceScaleId: 'vol' })
    .priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  if (set.rsi) add(LineSeries, rsi, { color: '#b58cf0', lineWidth: 1 }, 1);
}

function style(c) {
  c.chart.applyOptions(theme());
  c.series.applyOptions({ upColor: set.up, downColor: set.down, wickUpColor: set.up, wickDownColor: set.down, borderVisible: false });
  indicators(c);
}

// Drawings are stored as time and price so they stay put when you scroll or change timeframe.
const step = (d) => d[1].time - d[0].time;
const toTime = (d, i) => d[0].time + i * step(d) + (d[i] ? d[i].time - d[0].time - i * step(d) : 0);
function toX(c, t) {
  const d = c.data;
  let i = d.findIndex((x) => x.time > t) - 1;
  if (i < 0) i = t < d[0].time ? (t - d[0].time) / step(d) : d.length - 1 + (t - d.at(-1).time) / step(d);
  return c.chart.timeScale().logicalToCoordinate(Math.round(i));
}

function paint(c) {
  const width = c.el.clientWidth, height = c.el.clientHeight;
  if (c.canvas.width !== width || c.canvas.height !== height) Object.assign(c.canvas, { width, height });
  const g = c.canvas.getContext('2d');
  g.clearRect(0, 0, width, height);
  if (c.data.length < 2) return;
  g.save();
  g.beginPath();
  g.rect(0, 0, c.chart.timeScale().width(), c.chart.panes()[0].getHeight());
  g.clip();
  g.strokeStyle = g.fillStyle = '#3d9be9';
  const list = [...(drawings[c.symbol] || []), ...(c.start ? [{ type: 'dot', a: c.start }] : [])];
  for (const { type, a, b = a } of list) {
    const x1 = toX(c, a.t), x2 = toX(c, b.t), y1 = c.series.priceToCoordinate(a.p), y2 = c.series.priceToCoordinate(b.p);
    g.beginPath();
    if (type === 'dot') g.arc(x1, y1, 4, 0, 7);
    if (type === 'hline') { g.moveTo(0, y1); g.lineTo(width, y1); }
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
  const i = c.chart.timeScale().coordinateToLogical(e.point.x);
  const p = c.series.coordinateToPrice(e.point.y);
  if (i === null || p === null) return;
  const point = { t: toTime(c.data, i), p };
  if (tool !== 'hline' && !c.start) { c.start = point; return; }
  (drawings[c.symbol] ||= []).push({ type: tool, a: c.start || point, b: point });
  c.start = null;
  write('drawings', drawings);
}

async function load(c) {
  const id = ++c.request;
  const [s, i] = [c.symbol, c.interval];
  c.socket?.close();
  c.data = []; c.start = null; c.series.setData([]); indicators(c);
  c.label.textContent = `${s} ${i}: loading…`;
  const candle = (t, o, h, l, cl, v) => ({ time: t / 1000, open: +o, high: +h, low: +l, close: +cl, volume: +v });
  try {
    const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${i}&limit=500`);
    if (!res.ok) throw new Error(res.status);
    const rows = await res.json();
    if (id !== c.request) return;
    c.data = rows.map((r) => candle(...r));
    c.series.setData(c.data); indicators(c); c.chart.timeScale().fitContent();
    c.label.textContent = `${s} ${i}`; showOhlc(c);
    c.socket = new WebSocket(`wss://data-stream.binance.vision/ws/${s.toLowerCase()}@kline_${i}`);
    c.socket.onmessage = (e) => {
      if (id !== c.request) return;
      const { k } = JSON.parse(e.data), bar = candle(k.t, k.o, k.h, k.l, k.c, k.v);
      if (c.data.at(-1).time === bar.time) c.data[c.data.length - 1] = bar; else c.data.push(bar);
      c.series.update(bar); if (!c.hover) showOhlc(c);
      c.extra.forEach(([s, calc]) => s.setData(calc(c.data)));
    };
    c.socket.onopen = () => setLive(true);
    c.socket.onclose = () => { setLive(false); if (id === c.request) c.label.textContent = `${s} ${i}: disconnected, refresh`; };
  } catch {
    if (id === c.request) c.label.textContent = `${s} ${i}: could not load, refresh`;
  }
}

function select(c) {
  active = c;
  cells.forEach((x) => x.el.classList.toggle('active', x === c));
  $('symbol').value = c.symbol; paintWatch(); $('interval').value = c.interval;
}

function build() {
  cells.forEach((c) => { c.request++; c.socket?.close(); c.chart.remove(); });
  $('grid').replaceChildren();
  const n = +set.layout;
  $('grid').style.gridTemplate = `repeat(${n === 4 ? 2 : 1}, minmax(0, 1fr)) / repeat(${n === 1 ? 1 : 2}, minmax(0, 1fr))`;
  cells = views.slice(0, n).map(([symbol, interval], index) => {
    const el = document.createElement('div');
    el.className = 'cell';
    el.innerHTML = '<div class="chart"></div><canvas class="draw"></canvas><span class="name"></span><span class="ohlc"></span>';
    $('grid').append(el);
    const [host, canvas, label, ohlc] = el.children;
    const chart = createChart(host, { autoSize: true });
    const c = { el: host, canvas, label, ohlc, chart, symbol, interval, index, data: [], extra: [], request: 0, series: chart.addSeries(CandlestickSeries) };
    c.el = host;
    el.addEventListener('pointerdown', () => select(c), true);
    chart.subscribeClick((e) => click(c, e));
    chart.subscribeCrosshairMove((p) => { c.hover = !!p.time; showOhlc(c, p.seriesData?.get(c.series)); });
    style(c); load(c);
    return Object.assign(c, { el: host });
  });
  cells.forEach((c) => (c.el = c.el.parentElement));
  select(cells[0]);
}

for (const key of ['sma', 'ema', 'vol', 'rsi', 'light', 'gridlines', 'log', 'up', 'down', 'layout']) {
  const input = $(key), box = input.type === 'checkbox';
  input[box ? 'checked' : 'value'] = set[key];
  input.onchange = () => {
    set[key] = input[box ? 'checked' : 'value'];
    write('settings', set);
    document.documentElement.classList.toggle('light', set.light);
    key === 'layout' ? build() : cells.forEach(style);
  };
}
for (const key of ['symbol', 'interval']) $(key).onchange = () => {
  active[key] = $(key).value.trim().toUpperCase();
  views[active.index] = [active.symbol, active.interval];
  write('views', views);
  load(active);
};
document.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => {
  tool = b.dataset.tool;
  cells.forEach((c) => (c.start = null));
  document.querySelectorAll('[data-tool]').forEach((x) => x.setAttribute('aria-pressed', x === b));
}));
$('undo').onclick = () => { drawings[active.symbol]?.pop(); write('drawings', drawings); };
$('clear').onclick = () => { delete drawings[active.symbol]; write('drawings', drawings); };


function setLive(on) { $('live').classList.toggle('on', on); $('dot').classList.toggle('on', on); $('conn').textContent = on ? 'Connected' : 'Reconnecting…'; }
function showOhlc(c, b = c.data.at(-1)) {
  if (!b) { c.ohlc.textContent = ''; return; }
  const k = b.close >= b.open ? 'up' : 'dn', f = (n) => (+n).toFixed(n >= 100 ? 2 : 5);
  c.ohlc.innerHTML = `<span class="${k}">O ${f(b.open)} H ${f(b.high)} L ${f(b.low)} C ${f(b.close)}</span>`;
}
const watchList = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT'];
const fmt = (n) => (+n).toFixed(n >= 100 ? 2 : n >= 1 ? 3 : 5);
function paintWatch() {
  const wl = $('wl');
  for (const t of ticker) {
    let row = wl.querySelector(`[data-s="${t.symbol}"]`);
    if (!row) {
      row = document.createElement('div');
      row.className = 'row'; row.dataset.s = t.symbol; row.innerHTML = '<b></b><span></span><span></span>';
      row.onclick = () => { $('symbol').value = t.symbol; $('symbol').onchange(); };
      wl.append(row);
    }
    const [a, p, ch] = row.children, old = +p.dataset.v;
    a.textContent = t.symbol; p.textContent = fmt(t.lastPrice); p.dataset.v = t.lastPrice;
    ch.textContent = (+t.priceChangePercent >= 0 ? '+' : '') + (+t.priceChangePercent).toFixed(2) + '%';
    ch.className = +t.priceChangePercent >= 0 ? 'up' : 'dn';
    row.classList.toggle('sel', active && t.symbol === active.symbol);
    if (old && old !== +t.lastPrice) { row.classList.remove('fu', 'fd'); void row.offsetWidth; row.classList.add(old < +t.lastPrice ? 'fu' : 'fd'); }
  }
  const d = ticker.find((t) => active && t.symbol === active.symbol);
  if (d) {
    $('dname').textContent = d.symbol; $('big').textContent = fmt(d.lastPrice);
    $('dchg').className = +d.priceChangePercent >= 0 ? 'up' : 'dn';
    $('dchg').textContent = `${(+d.priceChange >= 0 ? '+' : '') + fmt(d.priceChange)}  (${(+d.priceChangePercent).toFixed(2)}% 24h)`;
  }
}
async function watch() {
  try {
    const list = [...new Set([...watchList, ...(active ? [active.symbol] : [])])];
    const r = await fetch('https://data-api.binance.vision/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(list)));
    if (r.ok) { ticker = await r.json(); paintWatch(); }
  } catch {}
}
document.querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => {
  const c = active, sec = +b.dataset.r, last = c.data.at(-1)?.time;
  try { sec && last ? c.chart.timeScale().setVisibleRange({ from: last - sec, to: last }) : c.chart.timeScale().fitContent(); }
  catch { c.chart.timeScale().fitContent(); }
}));
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
$('shot').onclick = () => active.chart.takeScreenshot().toBlob((b) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `${active.symbol}-${active.interval}.png`; a.click();
});
watch(); setInterval(watch, 5000);
document.documentElement.classList.toggle('light', set.light);
build();
(function frame() { cells.forEach(paint); requestAnimationFrame(frame); })();
