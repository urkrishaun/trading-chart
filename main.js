import { createChart, CandlestickSeries } from 'lightweight-charts';

const chart = createChart(document.getElementById('chart'), {
  autoSize: true,
  layout: { background: { color: '#101a24' }, textColor: '#dbe4ec' },
  grid: { vertLines: { color: '#1b2937' }, horzLines: { color: '#1b2937' } },
  timeScale: { timeVisible: true },
});
const series = chart.addSeries(CandlestickSeries);
const symbol = document.getElementById('symbol');
const interval = document.getElementById('interval');
const status = document.getElementById('status');
let socket;
let request = 0;

const candle = (time, o, h, l, c) => ({ time: time / 1000, open: +o, high: +h, low: +l, close: +c });

async function load() {
  const id = ++request;
  socket?.close();
  series.setData([]);
  status.textContent = 'Loading…';
  const s = symbol.value, i = interval.value;
  try {
    const res = await fetch(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${i}&limit=500`);
    if (!res.ok) throw new Error(res.status);
    const rows = await res.json();
    if (id !== request) return; // a newer selection replaced this one
    series.setData(rows.map(r => candle(r[0], r[1], r[2], r[3], r[4])));
    chart.timeScale().fitContent();

    socket = new WebSocket(`wss://data-stream.binance.vision/ws/${s.toLowerCase()}@kline_${i}`);
    socket.onopen = () => (status.textContent = 'Live');
    socket.onmessage = (e) => {
      const { k } = JSON.parse(e.data);
      series.update(candle(k.t, k.o, k.h, k.l, k.c));
    };
    socket.onclose = () => {
      if (id === request) status.textContent = 'Disconnected. Refresh to reconnect.';
    };
  } catch {
    if (id === request) status.textContent = 'Could not load data. Check your connection and refresh.';
  }
}

symbol.onchange = interval.onchange = load;
load();
