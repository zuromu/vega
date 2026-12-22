import {extend, identity} from 'vega-util';

export function measureName(op, field, as) {
  return as || (op + (!field ? '' : '_' + field));
}

const noop = () => {};

const base_op = {
  init: noop,
  add:  noop,
  rem:  noop,
  idx:  0
};

export const AggregateOps = {
  values: {
    init:  m => m.cell.store = true,
    value: m => m.cell.data.values(),
    idx:  -1
  },
  count: {
    value: m => m.cell.num
  },
  __count__: {
    value: m => m.missing + m.valid
  },
  missing: {
    value: m => m.missing
  },
  valid: {
    value: m => m.valid
  },
  sum: {
    init:  m => m.sum = 0,
    value: m => m.valid ? m.sum : undefined,
    add:  (m, v) => m.sum += +v,
    rem:  (m, v) => m.sum -= v
  },
  product: {
    init:  m => m.product = 1,
    value: m => m.valid ? m.product : undefined,
    add:  (m, v) => m.product *= v,
    rem:  (m, v) => m.product /= v
  },
  mean: {
    init:  m => m.mean = 0,
    value: m => m.valid ? m.mean : undefined,
    add:  (m, v) => (m.mean_d = v - m.mean, m.mean += m.mean_d / m.valid),
    rem:  (m, v) => (m.mean_d = v - m.mean, m.mean -= m.valid ? m.mean_d / m.valid : m.mean)
  },
  average: {
    value: m => m.valid ? m.mean : undefined,
    req:  ['mean'], idx: 1
  },
  variance: {
    init:  m => {
      m.dev = 0;
      m._devDirty = true;
      m._devSum = m._devSumLo = m._devSq = m._devSqLo = 0;
    },
    value: m => m.valid > 1 ? Math.max(0, deviation(m)) / (m.valid - 1) : undefined,
    add:  (m, v) => {
      const x = +v, [p, e] = twoProduct(x, x);
      [m._devSum, m._devSumLo] = ddAdd(m._devSum, m._devSumLo, x, 0);
      [m._devSq, m._devSqLo] = ddAdd(m._devSq, m._devSqLo, p, e);
      m._devDirty = true;
    },
    rem:  (m, v) => {
      const x = +v, [p, e] = twoProduct(x, x);
      [m._devSum, m._devSumLo] = ddAdd(m._devSum, m._devSumLo, -x, 0);
      [m._devSq, m._devSqLo] = ddAdd(m._devSq, m._devSqLo, -p, -e);
      m._devDirty = true;
    },
    idx: 1
  },
  variancep: {
    value: m => m.valid ? Math.max(0, deviation(m)) / m.valid : undefined,
    req:  ['variance'], idx: 2
  },
  stdev: {
    value: m => m.valid > 1 ? Math.sqrt(Math.max(0, deviation(m)) / (m.valid - 1)) : undefined,
    req:  ['variance'], idx: 2
  },
  stdevp: {
    value: m => m.valid ? Math.sqrt(Math.max(0, deviation(m)) / m.valid) : undefined,
    req:  ['variance'], idx: 2
  },
  stderr: {
    value: m => m.valid > 1 ? Math.sqrt(Math.max(0, deviation(m)) / (m.valid * (m.valid - 1))) : undefined,
    req:  ['variance'], idx: 2
  },
  distinct: {
    value: m => m.cell.data.distinct(m.get),
    req:  ['values'], idx: 3
  },
  ci0: {
    value: m => m.cell.data.ci0(m.get),
    req:  ['values'], idx: 3
  },
  ci1: {
    value: m => m.cell.data.ci1(m.get),
    req:  ['values'], idx: 3
  },
  median: {
    value: m => m.cell.data.q2(m.get),
    req:  ['values'], idx: 3
  },
  q1: {
    value: m => m.cell.data.q1(m.get),
    req: ['values'], idx: 3
  },
  q3: {
    value: m => m.cell.data.q3(m.get),
    req:  ['values'], idx: 3
  },
  min: {
    init:  m => m.min = undefined,
    value: m => m.min = (Number.isNaN(m.min) ? m.cell.data.min(m.get) : m.min),
    add:  (m, v) => { if (v < m.min || m.min === undefined) m.min = v; },
    rem:  (m, v) => { if (v <= m.min) m.min = NaN; },
    req:  ['values'], idx: 4
  },
  max: {
    init:  m => m.max = undefined,
    value: m => m.max = (Number.isNaN(m.max) ? m.cell.data.max(m.get) : m.max),
    add:  (m, v) => { if (v > m.max || m.max === undefined) m.max = v; },
    rem:  (m, v) => { if (v >= m.max) m.max = NaN; },
    req:  ['values'], idx: 4
  },
  argmin: {
    init:  m => m.argmin = undefined,
    value: m => m.argmin || m.cell.data.argmin(m.get),
    add:  (m, v, t) => { if (v < m.min) m.argmin = t; },
    rem:  (m, v) => { if (v <= m.min) m.argmin = undefined; },
    req:  ['min', 'values'], idx: 3
  },
  argmax: {
    init:  m => m.argmax = undefined,
    value: m => m.argmax || m.cell.data.argmax(m.get),
    add:  (m, v, t) => { if (v > m.max) m.argmax = t; },
    rem:  (m, v) => { if (v >= m.max) m.argmax = undefined; },
    req:  ['max', 'values'], idx: 3
  },
  exponential: {
    init: (m, r) => { m.exp = 0; m.exp_r = r; },
    value: m => m.valid ? (m.exp * (1 - m.exp_r) / (1 - m.exp_r ** m.valid)) : undefined,
    add:  (m, v) => m.exp = m.exp_r * m.exp + v,
    rem:  (m, v) => m.exp = (m.exp - v / m.exp_r ** (m.valid - 1)) / m.exp_r
  },
  exponentialb: {
    value: m => m.valid ? (m.exp * (1 - m.exp_r)) : undefined,
    req:  ['exponential'], idx: 1
  }
};

// The window transform removes values as they leave the frame. Adjusting the
// sum of squared deviations in place loses precision when a removed value is
// much larger than the remaining spread, so the sum and the sum of squares
// are kept as double-double numbers and the variance is derived from them.

const SPLIT = 134217729; // 2^27 + 1

// exact sum: a + b = s + e
function twoSum(a, b) {
  const s = a + b, bb = s - a;
  return [s, (a - (s - bb)) + (b - bb)];
}

function quickTwoSum(a, b) {
  const s = a + b;
  return [s, b - (s - a)];
}

// exact product: a * b = p + e
function twoProduct(a, b) {
  const p = a * b,
        ca = SPLIT * a, ah = ca - (ca - a), al = a - ah,
        cb = SPLIT * b, bh = cb - (cb - b), bl = b - bh;
  return [p, ((ah * bh - p) + ah * bl + al * bh) + al * bl];
}

// double-double arithmetic on (hi, lo) pairs
function ddAdd(ah, al, bh, bl) {
  let [h, l] = twoSum(ah, bh);
  const [t, e] = twoSum(al, bl);
  l += t;
  [h, l] = quickTwoSum(h, l);
  l += e;
  return quickTwoSum(h, l);
}

function ddMul(ah, al, bh, bl) {
  const [h, l] = twoProduct(ah, bh);
  return quickTwoSum(h, l + ah * bl + al * bh);
}

function ddDiv(ah, al, b) {
  const q1 = ah / b,
        [p, e] = twoProduct(q1, b),
        [r, re] = twoSum(ah, -p),
        q2 = ((re + al) - e) / b;
  return quickTwoSum(q1, q2);
}

// sample sum of squared deviations, M2 = sum of squares - sum * sum / n
function deviation(m) {
  if (!m._devDirty) return m.dev;
  if (!m.valid) {
    m.dev = 0;
  } else {
    const [ph, pl] = ddMul(m._devSum, m._devSumLo, m._devSum, m._devSumLo),
          [qh, ql] = ddDiv(ph, pl, m.valid),
          [h, l] = ddAdd(m._devSq, m._devSqLo, -qh, -ql);
    m.dev = h + l;
  }
  m._devDirty = false;
  return m.dev;
}

export const ValidAggregateOps = Object.keys(AggregateOps).filter(d => d !== '__count__');

function measure(key, value) {
  return (out, aggregate_param) => extend({
    name: key,
    aggregate_param: aggregate_param,
    out: out || key
  }, base_op, value);
}

[...ValidAggregateOps, '__count__'].forEach(key => {
  AggregateOps[key] = measure(key, AggregateOps[key]);
});

export function createMeasure(op, param, name) {
  return AggregateOps[op](name, param);
}

function compareIndex(a, b) {
  return a.idx - b.idx;
}

function resolve(agg) {
  const map = {};
  agg.forEach(a => map[a.name] = a);

  const getreqs = a => {
    if (!a.req) return;
    a.req.forEach(key => {
      if (!map[key]) getreqs(map[key] = AggregateOps[key]());
    });
  };
  agg.forEach(getreqs);

  return Object.values(map).sort(compareIndex);
}

function init() {
  this.valid = 0;
  this.missing = 0;
  this._ops.forEach(op => (op.aggregate_param == null) ? op.init(this) : op.init(this, op.aggregate_param));
}

function add(v, t) {
  if (v == null || v === '') { ++this.missing; return; }
  if (v !== v) return;
  ++this.valid;
  this._ops.forEach(op => op.add(this, v, t));
}

function rem(v, t) {
  if (v == null || v === '') { --this.missing; return; }
  if (v !== v) return;
  --this.valid;
  this._ops.forEach(op => op.rem(this, v, t));
}

function set(t) {
  this._out.forEach(op => t[op.out] = op.value(this));
  return t;
}

export function compileMeasures(agg, field) {
  const get = field || identity,
        ops = resolve(agg),
        out = agg.slice().sort(compareIndex);

  function ctr(cell) {
    this._ops = ops;
    this._out = out;
    this.cell = cell;
    this.init();
  }

  ctr.prototype.init = init;
  ctr.prototype.add = add;
  ctr.prototype.rem = rem;
  ctr.prototype.set = set;
  ctr.prototype.get = get;
  ctr.fields = agg.map(op => op.out);

  return ctr;
}
