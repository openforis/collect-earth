// Collect's expressions evaluated as Collect evaluates them, for the survey designer's preview of the form
// (web/src/project/previewFormServer.ts): what a hand-written condition, check, default or calculated value gives on
// the answers typed, also across the rows a person adds (`parent()/change[idm:position($context) - 1]/from_lu`).
//
// Collect evaluates with JXPath (XPath 1.0) and its own pieces, which this follows (collect-core's
// org.openforis.idm.model.expression.internal):
// - a name is the context entity's children of that name, entities all, attributes only the answered ones
//   (NodePropertyHandler); `parent()` is the entity above; `$this` the attribute itself, `$context` its entity;
// - a comparison (ModelRelationalExpression) holds when ANY node of a side matches; a side with no value makes it
//   false, `!=` included; two texts compare as texts, anything with a number as numbers; yes/no compare as numbers;
// - `and`, `or` and `not()` read a path as "there is such a node" (InfoSetUtil.booleanValue), but a yes/no attribute
//   by its answer (ModelLocationPath); a condition that is a path alone gives the node's own value (BooleanExpression);
// - in arithmetic a path with no node counts as 0 (JXPath is lenient: a null pointer, whose text is empty);
// - a function with a prefix (idm:, math:...) gets the values of its arguments (ModelExtensionFunction).
// What it does not know (lookups in the server's tables, sampling point data, dates, geometry) throws
// UnsupportedExpression: the preview then leaves that expression untried, as it did every one before.

import { parseExpression, type Expr, type Step } from './expression.js';

export type Scalar = string | number | boolean;

export interface EvalEntity {
  kind: 'entity';
  name: string;
  parent: EvalEntity | null;
  /** Its place among its parent's entities of the same name, from 0 */
  index: number;
  children: Map<string, EvalNode[]>;
}

export interface EvalAttribute {
  kind: 'attribute';
  name: string;
  parent: EvalEntity;
  index: number;
  /** The main value as Collect compares it: a code, a text, a number, yes/no; null: not answered */
  value: Scalar | null;
}

export type EvalNode = EvalEntity | EvalAttribute;

/** An expression the preview cannot evaluate: a function or a kind of path outside what it knows */
export class UnsupportedExpression extends Error {}

/** What an expression gives while it is computed: a value, nodes (in document order), or values of a function */
type X = Scalar | null | { nodes: EvalNode[] } | { values: Array<Scalar | EvalEntity | null> };

interface Env {
  /** The node relative paths start from */
  node: EvalNode;
  /** Its place in the nodes a predicate filters (position(), last()) */
  position: number;
  size: number;
  context: EvalEntity;
  self: EvalNode | null;
}

const isNodes = (x: X): x is { nodes: EvalNode[] } => typeof x === 'object' && x !== null && 'nodes' in x;
const isValues = (x: X): x is { values: Array<Scalar | EvalEntity | null> } => typeof x === 'object' && x !== null && 'values' in x;

/** A node's value: an attribute's main value, an entity itself */
const nodeValue = (n: EvalNode): Scalar | EvalEntity | null => (n.kind === 'attribute' ? n.value : n);

const parsed = new Map<string, Expr>();
function parse(text: string): Expr {
  let e = parsed.get(text);
  if (!e) {
    e = parseExpression(text);
    if (parsed.size > 2000) parsed.clear();
    parsed.set(text, e);
  }
  return e;
}

// ---- JXPath's conversions (InfoSetUtil) ----

function stringOf(v: Scalar | EvalEntity | null): string {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return Number.isNaN(v) ? 'NaN' : Number.isInteger(v) ? String(v) : String(v);
  return `[${v.name}]`;
}

function stringValue(x: X): string {
  if (isNodes(x)) return x.nodes.length ? stringOf(nodeValue(x.nodes[0])) : '';
  if (isValues(x)) return x.values.length ? stringOf(x.values[0]) : '';
  return stringOf(x);
}

function numberOf(v: Scalar | EvalEntity | null): number {
  if (typeof v === 'number') return v;
  // JXPath's own: true is 0 and false is 1 (InfoSetUtil.doubleValue), on both sides of a comparison alike
  if (typeof v === 'boolean') return v ? 0 : 1;
  const s = stringOf(v);
  if (s.trim() === '') return 0;
  const n = Number(s);
  return Number.isNaN(n) ? NaN : n;
}

function numberValue(x: X): number {
  // no node: a null pointer, whose text is empty, which is 0
  if (isNodes(x)) return x.nodes.length ? numberOf(nodeValue(x.nodes[0])) : 0;
  if (isValues(x)) return x.values.length ? numberOf(x.values[0]) : NaN;
  return numberOf(x);
}

function booleanValue(x: X): boolean {
  if (x === null) return false;
  if (typeof x === 'number') return x !== 0 && !Number.isNaN(x);
  if (typeof x === 'boolean') return x;
  if (typeof x === 'string') return x.length !== 0;
  // a path: there is such a node, whatever its value; but a yes/no attribute's answer (ModelLocationPath)
  if (isNodes(x)) {
    const first = x.nodes[0];
    return first === undefined ? false : first.kind === 'attribute' && typeof first.value === 'boolean' ? first.value : true;
  }
  return x.values.length > 0;
}

// ---- Comparisons (ModelRelationalExpression) ----

type Relation = '=' | '!=' | '<' | '<=' | '>' | '>=';

/** Java's Double.compareTo: NaN equals NaN and is above every number */
function compareNumbers(a: number, b: number): number {
  if (Number.isNaN(a)) return Number.isNaN(b) ? 0 : 1;
  if (Number.isNaN(b)) return -1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function relate(c: number, op: Relation): boolean {
  switch (op) {
    case '=': return c === 0;
    case '!=': return c !== 0;
    case '<': return c < 0;
    case '<=': return c <= 0;
    case '>': return c > 0;
    case '>=': return c >= 0;
  }
}

function compareValues(left: Scalar | EvalEntity | null, right: Scalar | EvalEntity | null, op: Relation): boolean {
  const value = (v: Scalar | EvalEntity | null): string | number | null =>
    v === null ? null : typeof v === 'boolean' ? (v ? 0 : 1) : typeof v === 'object' ? null : v;
  const l = value(left);
  const r = value(right);
  if (l === null || r === null) return false;
  if (typeof l === 'string' && typeof r === 'string') return relate(l < r ? -1 : l > r ? 1 : 0, op);
  return relate(compareNumbers(numberOf(l), numberOf(r)), op);
}

function compare(left: X, right: X, op: Relation): boolean {
  const each = (x: X): Array<Scalar | EvalEntity | null> | null => (isNodes(x) ? x.nodes.map(nodeValue) : isValues(x) ? x.values : null);
  const ls = each(left);
  const rs = each(right);
  if (ls && rs) return ls.some((l) => rs.some((r) => compareValues(l, r, op)));
  if (ls) return ls.some((l) => compareValues(l, right as Scalar | null, op));
  if (rs) return rs.some((r) => compareValues(left as Scalar | null, r, op));
  return compareValues(left as Scalar | null, right as Scalar | null, op);
}

// ---- Paths ----

function childrenOf(node: EvalNode, name: string): EvalNode[] {
  if (name === '__parent') return node.parent ? [node.parent] : [];
  if (node.kind !== 'entity') throw new UnsupportedExpression(`@${name}`);
  // entities all; attributes only the answered ones
  return (node.children.get(name) ?? []).filter((c) => c.kind === 'entity' || c.value !== null);
}

function applySteps(start: EvalNode[], steps: Step[], env: Env): EvalNode[] {
  let nodes = start;
  for (const step of steps) {
    const next: EvalNode[] = [];
    for (const node of nodes) {
      let found: EvalNode[];
      if (step.axis === 'child' && step.test !== '*' && !step.test.endsWith('()')) found = childrenOf(node, step.test);
      else if (step.axis === 'self' && step.test === 'node()') found = [node];
      else if (step.axis === 'parent' && step.test === 'node()') found = node.parent ? [node.parent] : [];
      else throw new UnsupportedExpression(`${step.axis}::${step.test}`);
      for (const predicate of step.predicates) found = filter(found, predicate, env);
      for (const f of found) if (!next.includes(f)) next.push(f);
    }
    nodes = next;
  }
  return nodes;
}

/** A predicate: a number picks the node at that place, anything else keeps the nodes it holds for */
function filter(nodes: EvalNode[], predicate: Expr, env: Env): EvalNode[] {
  return nodes.filter((node, i) => {
    const x = compute(predicate, { ...env, node, position: i + 1, size: nodes.length });
    return typeof x === 'number' ? x === i + 1 : booleanValue(x);
  });
}

function root(node: EvalNode): EvalEntity {
  let e: EvalNode = node;
  while (e.parent) e = e.parent;
  return e as EvalEntity;
}

// ---- Functions ----

const CORE: Record<string, (args: Expr[], env: Env) => X> = {
  true: () => true,
  false: () => false,
  null: () => null,
  not: ([a], env) => !booleanValue(compute(a, env)),
  boolean: ([a], env) => booleanValue(compute(a, env)),
  number: ([a], env) => (a ? numberValue(compute(a, env)) : numberOf(nodeValue(env.node))),
  string: ([a], env) => (a ? stringValue(compute(a, env)) : stringOf(nodeValue(env.node))),
  position: (_a, env) => env.position,
  last: (_a, env) => env.size,
  count: ([a], env) => {
    const x = compute(a, env);
    return isNodes(x) ? x.nodes.length : isValues(x) ? x.values.length : x === null ? 0 : 1;
  },
  sum: ([a], env) => {
    const x = compute(a, env);
    const values = isNodes(x) ? x.nodes.map(nodeValue) : isValues(x) ? x.values : [x as Scalar | null];
    return values.reduce<number>((total, v) => total + numberOf(v), 0);
  },
  concat: (args, env) => args.map((a) => stringValue(compute(a, env))).join(''),
  'starts-with': ([a, b], env) => stringValue(compute(a, env)).startsWith(stringValue(compute(b, env))),
  'ends-with': ([a, b], env) => stringValue(compute(a, env)).endsWith(stringValue(compute(b, env))),
  contains: ([a, b], env) => stringValue(compute(a, env)).includes(stringValue(compute(b, env))),
  'substring-before': ([a, b], env) => {
    const s = stringValue(compute(a, env));
    const at = s.indexOf(stringValue(compute(b, env)));
    return at < 0 ? '' : s.slice(0, at);
  },
  'substring-after': ([a, b], env) => {
    const s = stringValue(compute(a, env));
    const t = stringValue(compute(b, env));
    const at = s.indexOf(t);
    return at < 0 ? '' : s.slice(at + t.length);
  },
  substring: ([a, b, c], env) => {
    const s = stringValue(compute(a, env));
    const from = Math.round(numberValue(compute(b, env)));
    if (Number.isNaN(from)) return '';
    if (!c) return s.slice(Math.max(0, from - 1));
    const length = Math.round(numberValue(compute(c, env)));
    if (Number.isNaN(length)) return '';
    return s.slice(Math.max(0, from - 1), Math.max(0, from - 1 + length));
  },
  'string-length': ([a], env) => (a ? stringValue(compute(a, env)) : stringOf(nodeValue(env.node))).length,
  'normalize-space': ([a], env) => (a ? stringValue(compute(a, env)) : stringOf(nodeValue(env.node))).trim().replace(/\s+/g, ' '),
  translate: ([a, b, c], env) => {
    const from = stringValue(compute(b, env));
    const to = stringValue(compute(c, env));
    return [...stringValue(compute(a, env))].map((ch) => {
      const at = from.indexOf(ch);
      return at < 0 ? ch : (to[at] ?? '');
    }).join('');
  },
  floor: ([a], env) => Math.floor(numberValue(compute(a, env))),
  ceiling: ([a], env) => Math.ceil(numberValue(compute(a, env))),
  round: ([a], env) => Math.round(numberValue(compute(a, env))),
};

/** The values a prefixed function is given for an argument: none is null, one is itself, several a list */
function argument(a: Expr, env: Env): Scalar | EvalEntity | null | Array<Scalar | EvalEntity | null> {
  const x = compute(a, env);
  const values = isNodes(x) ? x.nodes.map(nodeValue) : isValues(x) ? x.values : [x as Scalar | null];
  return values.length === 0 ? null : values.length === 1 ? values[0] : values;
}

const list = (v: ReturnType<typeof argument>): Array<Scalar | EvalEntity | null> => (Array.isArray(v) ? v : v === null ? [] : [v]);
const isBlank = (v: ReturnType<typeof argument>): boolean => v === null || (typeof v === 'string' && v.trim() === '');
const numbers = (v: ReturnType<typeof argument>): number[] => list(v).filter((x) => x !== null && !(typeof x === 'string' && x.trim() === '')).map(numberOf);
const one = (v: ReturnType<typeof argument>): number | null => {
  const n = numbers(v);
  return n.length ? n[0] : null;
};
const entity = (v: ReturnType<typeof argument>, what: string): EvalEntity => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new UnsupportedExpression(what);
  return v;
};

const MATH: Record<string, (x: number) => number> = {
  abs: Math.abs, acos: (x) => (Math.acos(x) * 180) / Math.PI, asin: (x) => (Math.asin(x) * 180) / Math.PI, atan: (x) => (Math.atan(x) * 180) / Math.PI,
  cos: (x) => Math.cos((x * Math.PI) / 180), cosrad: Math.cos, deg: (x) => (x * 180) / Math.PI, log: Math.log, log10: Math.log10,
  rad: (x) => (x * Math.PI) / 180, sin: (x) => Math.sin((x * Math.PI) / 180), sinrad: Math.sin, sqrt: Math.sqrt,
  tan: (x) => Math.tan((x * Math.PI) / 180), tanrad: Math.tan,
};

function prefixed(prefix: string, name: string, args: Expr[], env: Env): X {
  const arg = (i: number) => argument(args[i], env);
  if (prefix === 'idm') {
    switch (`${name}/${args.length}`) {
      case 'blank/1': return isBlank(arg(0));
      case 'not-blank/1': return !isBlank(arg(0));
      case 'position/0': return env.node.index + 1;
      case 'index/0': return env.node.index;
      case 'position/1': return entity(arg(0), 'idm:position of an attribute').index + 1;
      case 'index/1': return entity(arg(0), 'idm:index of an attribute').index;
      case 'distinct-values/1': {
        const seen = [...new Set(list(arg(0)).filter((v) => v !== null && !(typeof v === 'string' && v.trim() === '')))];
        return seen.length ? { values: seen } : null;
      }
      case 'count-distinct/1': return new Set(list(arg(0)).filter((v) => v !== null && !(typeof v === 'string' && v.trim() === ''))).size;
      case 'contains/2': {
        const values = arg(0);
        const item = arg(1);
        if (values === null || Array.isArray(item)) return false;
        const same = (v: Scalar | EvalEntity | null) => (typeof item === 'number' ? numberOf(v) === item : v === item);
        return list(values).some(same);
      }
    }
    if (name === 'array') return { values: args.flatMap((_a, i) => list(arg(i))) };
  } else if (prefix === 'math') {
    if (name === 'PI' && args.length === 0) return Math.PI;
    if (args.length === 1 && name in MATH) {
      const n = one(arg(0));
      return n === null ? null : MATH[name](n);
    }
    if (args.length === 1 && ['sum', 'min', 'max', 'avg'].includes(name)) {
      const n = numbers(arg(0));
      if (!n.length) return null;
      if (name === 'sum') return n.reduce((a, b) => a + b, 0);
      if (name === 'avg') return n.reduce((a, b) => a + b, 0) / n.length;
      return name === 'min' ? Math.min(...n) : Math.max(...n);
    }
    if (name === 'pow' && args.length === 2) {
      const base = one(arg(0));
      const exponent = one(arg(1));
      return base === null || exponent === null ? null : base ** exponent;
    }
  } else if (prefix === 'regex' && name === 'test' && (args.length === 2 || args.length === 3)) {
    const value = arg(0);
    const pattern = arg(1);
    if (value === null || typeof pattern !== 'string' || Array.isArray(value)) return false;
    try {
      return new RegExp(pattern, args.length === 3 ? String(arg(2) ?? '') : '').test(stringOf(value));
    } catch {
      throw new UnsupportedExpression(`regex:test ${pattern}`);
    }
  } else if (prefix === 'env' && args.length === 0) {
    // the form of Collect Earth: neither Collect's desktop nor its mobile
    if (name === 'desktop' || name === 'mobile') return false;
  }
  throw new UnsupportedExpression(`${prefix}:${name}()`);
}

// ---- The expression ----

function compute(e: Expr, env: Env): X {
  switch (e.type) {
    case 'number': return e.value;
    case 'literal': return e.value;
    case 'negate': return -numberValue(compute(e.arg, env));
    case 'variable':
      if (e.name === 'this') return { nodes: env.self ? [env.self] : [] };
      if (e.name === 'context') return { nodes: [env.context] };
      throw new UnsupportedExpression(`$${e.name}`);
    case 'path':
      return { nodes: applySteps([e.absolute ? absoluteStart(e, env) : env.node], e.absolute ? e.steps.slice(1) : e.steps, env) };
    case 'filter': {
      const x = compute(e.primary, env);
      if (!isNodes(x)) {
        if (e.predicates.length === 0 && e.steps.length === 0) return x;
        throw new UnsupportedExpression('a path after a value');
      }
      let nodes = x.nodes;
      for (const predicate of e.predicates) nodes = filter(nodes, predicate, env);
      return { nodes: applySteps(nodes, e.steps, env) };
    }
    case 'call':
      if (e.prefix !== null) return prefixed(e.prefix, e.name, e.args, env);
      if (!(e.name in CORE)) throw new UnsupportedExpression(`${e.name}()`);
      return CORE[e.name](e.args, env);
    case 'binary':
      switch (e.op) {
        case 'or': return booleanValue(compute(e.left, env)) || booleanValue(compute(e.right, env));
        case 'and': return booleanValue(compute(e.left, env)) && booleanValue(compute(e.right, env));
        case '=': case '!=': case '<': case '<=': case '>': case '>=':
          return compare(compute(e.left, env), compute(e.right, env), e.op);
        case '+': return numberValue(compute(e.left, env)) + numberValue(compute(e.right, env));
        case '-': return numberValue(compute(e.left, env)) - numberValue(compute(e.right, env));
        case '*': return numberValue(compute(e.left, env)) * numberValue(compute(e.right, env));
        case 'div': return numberValue(compute(e.left, env)) / numberValue(compute(e.right, env));
        case 'mod': return numberValue(compute(e.left, env)) % numberValue(compute(e.right, env));
        case '|': {
          const l = compute(e.left, env);
          const r = compute(e.right, env);
          if (!isNodes(l) || !isNodes(r)) throw new UnsupportedExpression('| of values');
          return { nodes: [...l.nodes, ...r.nodes.filter((n) => !l.nodes.includes(n))] };
        }
      }
  }
}

/** `/plot/x`: the record's own entity, named by the first step */
function absoluteStart(e: Extract<Expr, { type: 'path' }>, env: Env): EvalNode {
  const top = root(env.node);
  const first = e.steps[0];
  if (!first || first.axis !== 'child' || first.test !== top.name || first.predicates.length) throw new UnsupportedExpression('an absolute path');
  return top;
}

const IDM_KNOWN = new Set(['blank/1', 'not-blank/1', 'position/0', 'index/0', 'position/1', 'index/1', 'distinct-values/1', 'count-distinct/1', 'contains/2']);

/** Whether the preview can evaluate an expression: it reads, and every function and step of it is one known here */
export function canEvaluate(expression: string): boolean {
  let e: Expr;
  try {
    e = parse(expression);
  } catch {
    return false;
  }
  const step = (s: Step): boolean =>
    ((s.axis === 'child' && s.test !== '*' && !s.test.endsWith('()')) || ((s.axis === 'self' || s.axis === 'parent') && s.test === 'node()')) && s.predicates.every(known);
  const known = (x: Expr): boolean => {
    switch (x.type) {
      case 'number': case 'literal': return true;
      case 'variable': return x.name === 'this' || x.name === 'context';
      case 'negate': return known(x.arg);
      case 'binary': return known(x.left) && known(x.right);
      case 'path': return !x.absolute && x.steps.every(step);
      case 'filter': return known(x.primary) && x.predicates.every(known) && x.steps.every(step);
      case 'call': {
        if (!x.args.every(known)) return false;
        if (x.prefix === null) return x.name in CORE;
        const key = `${x.name}/${x.args.length}`;
        if (x.prefix === 'idm') return IDM_KNOWN.has(key) || x.name === 'array';
        if (x.prefix === 'math') return key === 'PI/0' || key === 'pow/2' || (x.args.length === 1 && (x.name in MATH || ['sum', 'min', 'max', 'avg'].includes(x.name)));
        if (x.prefix === 'regex') return x.name === 'test' && (x.args.length === 2 || x.args.length === 3);
        if (x.prefix === 'env') return x.args.length === 0 && (x.name === 'desktop' || x.name === 'mobile');
        return false;
      }
    }
  };
  return known(e);
}

const envOf = (context: EvalEntity, self: EvalNode | null): Env => ({ node: context, position: 1, size: 1, context, self });

/**
 * A value expression (a default, a calculated value), as ValueExpression: a path gives its first node's value; null
 * for none. Throws UnsupportedExpression (what it does not know) or ExpressionSyntaxError.
 */
export function evaluateValue(expression: string, context: EvalEntity, self: EvalNode | null): Scalar | null {
  const x = compute(parse(expression), envOf(context, self));
  if (isNodes(x)) {
    const v = x.nodes.length ? nodeValue(x.nodes[0]) : null;
    return v !== null && typeof v === 'object' ? null : v;
  }
  if (isValues(x)) {
    const v = x.values.length ? x.values[0] : null;
    return v !== null && typeof v === 'object' ? null : v;
  }
  return x;
}

/** A condition (relevant, required if, a check, a default's "if"), as BooleanExpression: no value is false */
export function evaluateBoolean(expression: string, context: EvalEntity, self: EvalNode | null): boolean {
  const x = compute(parse(expression), envOf(context, self));
  if (isNodes(x)) {
    // the first node's own value: a yes/no answered "no" is false, any other answer true
    const v = x.nodes.length ? nodeValue(x.nodes[0]) : null;
    return v === null ? false : typeof v === 'boolean' ? v : true;
  }
  if (isValues(x)) return x.values.length > 0 && x.values[0] !== null && x.values[0] !== false;
  return x === null ? false : typeof x === 'boolean' ? x : true;
}
