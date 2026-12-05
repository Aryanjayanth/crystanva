// Sales report (PDF) built from the order log: revenue, orders, products, colours, glitters, letters, customers.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const NAVY = rgb(0.075, 0.13, 0.29);
const GOLD = rgb(0.79, 0.64, 0.36);
const TEAL = rgb(0.2, 0.62, 0.62);
const MUTED = rgb(0.45, 0.47, 0.55);
const LINE = rgb(0.88, 0.87, 0.82);
const PAPER = rgb(0.97, 0.965, 0.93);

const clean = (s) => String(s ?? '').replace(/[^\x20-\x7E]/g, '').trim();
const money = (n) => `Rs. ${Math.round(n).toLocaleString('en-IN')}`;
const istDay = (iso) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const grab = (text, re) => [...String(text || '').matchAll(re)].map((m) => m[1].trim()).filter(Boolean);

// pieces of an order: [{ name, qty, total }]
function linesOf(o) {
  if (Array.isArray(o.lines) && o.lines.length) return o.lines;
  const parts = String(o.item || '').split(', ').map((s) => s.match(/^(.*) x(\d+)$/)).filter(Boolean).map((m) => ({ name: m[1], qty: +m[2] }));
  if (!parts.length) return [{ name: o.item || 'Other', qty: o.qty || 1, total: o.total || 0 }];
  const q = parts.reduce((s, p) => s + p.qty, 0) || 1;
  return parts.map((p) => ({ ...p, total: Math.round((o.total || 0) * p.qty / q) }));
}

const tally = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);
const top = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

export function stats(everyOrder, days = 0, now = Date.now()) {
  const allOrders = everyOrder.filter((o) => !o.removed);
  const since = days > 0 ? now - days * 86400e3 : 0;
  const orders = allOrders.filter((o) => new Date(o.date).getTime() >= since);
  const isPaid = (o) => Boolean(o.paid || o.txn);
  const revenue = orders.reduce((s, o) => s + (o.total || 0), 0);
  const paidRev = orders.filter(isPaid).reduce((s, o) => s + (o.total || 0), 0);
  const pieces = orders.reduce((s, o) => s + (o.qty || 1), 0);

  const product = new Map(); const productQty = new Map();
  const colour = new Map(); const glitter = new Map(); const style = new Map(); const letter = new Map(); const floral = new Map();
  const customers = new Map();
  for (const o of orders) {
    const ls = linesOf(o);
    for (const l of ls) { tally(product, l.name, l.total || 0); tally(productQty, l.name, l.qty || 1); }
    const w = ls.length === 1 ? (o.qty || 1) : 1;
    for (const c of grab(o.details, /Colour: ([^;|]+)/g)) tally(colour, c, w);
    for (const g of grab(o.details, /Glitter: ([^;|]+)/g)) tally(glitter, g, w);
    for (const s of grab(o.details, /Glitter style: ([^;|]+)/g)) tally(style, s, w);
    for (const l of grab(o.details, /Letter: ([^;|]+)/g)) tally(letter, l.toUpperCase(), w);
    for (const f of grab(o.details, /Floral add-on: (Yes|No)/g)) tally(floral, f, w);
    const key = String(o.phone || o.name);
    const c = customers.get(key) || { name: o.name, orders: 0, spent: 0 };
    c.orders += 1; c.spent += o.total || 0; customers.set(key, c);
  }

  // last 14 days (India time)
  const perDay = [];
  for (let i = 13; i >= 0; i--) {
    const d = istDay(new Date(now - i * 86400e3).toISOString());
    const day = allOrders.filter((o) => istDay(o.date) === d);
    perDay.push({ day: d, orders: day.length, revenue: day.reduce((s, o) => s + (o.total || 0), 0) });
  }
  const custList = [...customers.values()];
  return {
    orders, count: orders.length, revenue, paidRev, pending: revenue - paidRev, pieces,
    avg: orders.length ? revenue / orders.length : 0,
    unpaid: orders.filter((o) => !isPaid(o)).length, made: orders.filter((o) => o.made).length,
    product: top(product, 8), productQty, colour: top(colour, 8), glitter: top(glitter, 9), style: top(style, 3),
    letter: top(letter, 10), floral, perDay,
    customers: custList.length, repeat: custList.filter((c) => c.orders > 1).length,
    topCustomers: custList.sort((a, b) => b.spent - a.spent).slice(0, 5),
  };
}

export async function buildReport(allOrders, days = 0) {
  const s = stats(allOrders, days);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595; const H = 842; const M = 40;
  let page; let y;

  const text = (t, x, yy, size = 10, f = font, color = NAVY) => page.drawText(clean(t), { x, y: yy, size, font: f, color });
  const textR = (t, xr, yy, size = 10, f = font, color = NAVY) => { const c = clean(t); page.drawText(c, { x: xr - f.widthOfTextAtSize(c, size), y: yy, size, font: f, color }); };
  const newPage = () => {
    page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - 70, width: W, height: 70, color: NAVY });
    text('CRYSTANVA', M, H - 36, 20, bold, rgb(1, 1, 1));
    text('Sales report', M, H - 54, 10, font, GOLD);
    const stamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    textR(`Generated ${stamp}`, W - M, H - 36, 9, font, rgb(1, 1, 1));
    textR(days > 0 ? `Last ${days} days` : 'All time', W - M, H - 54, 9, bold, GOLD);
    y = H - 100;
  };
  const need = (h) => { if (y - h < 50) newPage(); };
  const heading = (t) => { need(100); text(t, M, y, 13, bold); page.drawLine({ start: { x: M, y: y - 6 }, end: { x: W - M, y: y - 6 }, thickness: 1, color: GOLD }); y -= 26; };

  // horizontal bars: rows = [label, value]; fmt formats the value
  const bars = (rows, fmt, color = TEAL) => {
    if (!rows.length) { text('No data yet', M, y, 10, font, MUTED); y -= 20; return; }
    const max = Math.max(...rows.map((r) => r[1])) || 1;
    for (const [label, v] of rows) {
      need(20);
      text(label.length > 26 ? `${label.slice(0, 25)}.` : label, M, y, 9.5);
      const w = Math.max(2, (v / max) * 270);
      page.drawRectangle({ x: M + 150, y: y - 3, width: w, height: 11, color });
      text(fmt(v), M + 150 + w + 6, y, 9, bold);
      y -= 19;
    }
    y -= 8;
  };

  newPage();
  // KPI cards
  const cards = [
    ['Revenue', money(s.revenue)], ['Orders', String(s.count)], ['Pieces sold', String(s.pieces)],
    ['Paid', money(s.paidRev)], ['Waiting for payment', money(s.pending)], ['Average order', money(s.avg)],
  ];
  const cw = (W - 2 * M - 20) / 3;
  cards.forEach(([k, v], i) => {
    const cx = M + (i % 3) * (cw + 10); const cy = y - Math.floor(i / 3) * 70;
    page.drawRectangle({ x: cx, y: cy - 56, width: cw, height: 60, color: PAPER, borderColor: LINE, borderWidth: 1 });
    text(k, cx + 12, cy - 18, 9, font, MUTED);
    text(v, cx + 12, cy - 42, 17, bold);
  });
  y -= 150;

  // daily chart
  heading('Last 14 days');
  const maxRev = Math.max(1, ...s.perDay.map((d) => d.revenue));
  const chartH = 110; const bw = (W - 2 * M) / 14;
  s.perDay.forEach((d, i) => {
    const h = (d.revenue / maxRev) * chartH;
    page.drawRectangle({ x: M + i * bw + 5, y: y - chartH, width: bw - 10, height: Math.max(1, h), color: d.revenue ? GOLD : LINE });
    if (d.revenue) textR(String(d.revenue), M + i * bw + bw - 5, y - chartH + h + 4, 7, font, MUTED);
    if (d.orders) text(`${d.orders}`, M + i * bw + bw / 2 - 2, y - chartH - 12, 8, bold, TEAL);
    text(d.day.slice(8) + '/' + d.day.slice(5, 7), M + i * bw + 4, y - chartH - 24, 7, font, MUTED);
  });
  text('Bars = revenue (Rs.), teal number = orders that day', M, y - chartH - 40, 8, font, MUTED);
  y -= chartH + 66;

  heading('Revenue by product');
  bars(s.product, money, GOLD);
  heading('Pieces sold by product');
  bars([...s.productQty.entries()].sort((a, b) => b[1] - a[1]), (v) => `${v}`, TEAL);

  heading('Orders status');
  text(`Paid: ${s.count - s.unpaid}   |   Not paid yet: ${s.unpaid}   |   Made: ${s.made}   |   Still to make: ${s.count - s.made}`, M, y, 10);
  y -= 30;

  heading('Most chosen colours');
  bars(s.colour, (v) => `${v}`);
  heading('Most chosen glitter and foil');
  bars(s.glitter, (v) => `${v}`, GOLD);
  heading('Glitter style');
  bars(s.style, (v) => `${v}`);
  heading('Letters (personalized keychains)');
  bars(s.letter, (v) => `${v}`, GOLD);
  const fl = s.floral;
  heading('Floral add-on');
  text(`With flowers: ${fl.get('Yes') || 0}   |   Without: ${fl.get('No') || 0}`, M, y, 10);
  y -= 30;

  heading('Customers');
  text(`${s.customers} customers   |   ${s.repeat} ordered more than once`, M, y, 10);
  y -= 22;
  s.topCustomers.forEach((c, i) => {
    need(18);
    text(`${i + 1}. ${c.name}`, M, y, 10);
    text(`${c.orders} order${c.orders > 1 ? 's' : ''}`, M + 220, y, 10, font, MUTED);
    textR(money(c.spent), W - M, y, 10, bold);
    y -= 18;
  });

  return pdf.save();
}
