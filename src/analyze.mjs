import { parseScript } from "meriyah";
import { IDENTIFIER, validateEntry } from "./schema.mjs";

const functionNode = (n) =>
  [
    "FunctionDeclaration",
    "FunctionExpression",
    "ArrowFunctionExpression",
  ].includes(n.type);
function children(node) {
  return Object.values(node).flatMap((v) =>
    Array.isArray(v) ? v.filter((x) => x?.type) : v?.type ? [v] : [],
  );
}
function walk(root, callback, stopFunctions = false) {
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    callback(n);
    if (stopFunctions && n !== root && functionNode(n)) continue;
    for (const child of children(n)) stack.push(child);
  }
}
function constant(n, env, depth = 0) {
  if (!n || depth > 12) return undefined;
  const next = (x) => constant(x, env, depth + 1);
  if (
    n.type === "Literal" &&
    ["number", "string", "boolean"].includes(typeof n.value)
  )
    return n.value;
  if (n.type === "Identifier") return env.get(n.name);
  if (n.type === "ArrayExpression" && n.elements.length <= 20000)
    return n.elements.map(next);
  if (n.type === "UnaryExpression") {
    const x = next(n.argument);
    if (x === undefined) return undefined;
    if (n.operator === "!") return !x;
    if (typeof x === "number") {
      if (n.operator === "-") return -x;
      if (n.operator === "+") return +x;
      if (n.operator === "~") return ~x;
    }
  }
  if (n.type === "MemberExpression" && n.computed) {
    const a = next(n.object),
      k = next(n.property);
    if (Array.isArray(a) && Number.isInteger(k)) return a[k];
  }
  if (
    n.type === "CallExpression" &&
    n.callee.type === "MemberExpression" &&
    !n.callee.computed &&
    n.callee.property.name === "split" &&
    n.arguments.length === 1
  ) {
    const s = next(n.callee.object),
      delimiter = next(n.arguments[0]);
    if (
      typeof s === "string" &&
      typeof delimiter === "string" &&
      s.length <= 300000
    )
      return s.split(delimiter);
  }
  if (n.type === "BinaryExpression") {
    const a = next(n.left),
      b = next(n.right);
    if (typeof a !== "number" || typeof b !== "number") return undefined;
    switch (n.operator) {
      case "+":
        return a + b;
      case "-":
        return a - b;
      case "^":
        return a ^ b;
      case "&":
        return a & b;
      case "|":
        return a | b;
      case "<<":
        return a << b;
      case ">>":
        return a >> b;
      case ">>>":
        return a >>> b;
      case "%":
        return a % b;
    }
  }
}
const property = (n, env) =>
  n?.type === "MemberExpression"
    ? n.computed
      ? constant(n.property, env)
      : n.property.name
    : undefined;
const selector = (n) => Number.isInteger(n) && n >= 0 && n <= 2147483647;
function scopeConstants(root, inherited) {
  const env = new Map(inherited),
    declarations = new Map(),
    writes = new Set();
  const add = (id, value) => {
    if (id?.type !== "Identifier") return;
    env.delete(id.name);
    if (declarations.has(id.name)) writes.add(id.name);
    declarations.set(id.name, value);
  };
  for (const p of root.params ?? [])
    if (p.type === "Identifier") env.delete(p.name);
  walk(
    root,
    (n) => {
      if (n.type === "VariableDeclarator") add(n.id, n.init);
      if (n.type === "AssignmentExpression" && n.left.type === "Identifier")
        writes.add(n.left.name);
      if (n.type === "UpdateExpression" && n.argument.type === "Identifier")
        writes.add(n.argument.name);
    },
    true,
  );
  for (const name of writes) env.delete(name);
  // A few passes resolve aliases without arbitrary evaluation.
  for (let i = 0; i < 3; i++)
    for (const [name, value] of declarations) {
      if (!writes.has(name)) {
        const v = constant(value, env);
        if (v !== undefined) env.set(name, v);
      }
    }
  return env;
}
export function analyze(source, hash, alias) {
  const ast = parseScript(source, { ranges: true });
  const timestamps = new Set(),
    pairs = new Map();
  walk(ast, (n) => {
    if (
      n.type === "Property" &&
      (n.key.name ?? n.key.value) === "signatureTimestamp" &&
      selector(n.value.value) &&
      n.value.value > 0
    )
      timestamps.add(n.value.value);
    if (
      n.type === "AssignmentExpression" &&
      property(n.left, new Map()) === "signatureTimestamp" &&
      selector(n.right.value) &&
      n.right.value > 0
    )
      timestamps.add(n.right.value);
  });
  if (timestamps.size !== 1)
    return { status: "unsupported-timestamp", candidates: [] };
  const [sts] = timestamps;
  const scopes = [[ast, new Map()]];
  while (scopes.length) {
    const [root, inherited] = scopes.pop();
    const env = scopeConstants(root, inherited);
    let anchor = false;
    const sigs = new Set(),
      constructors = new Set();
    walk(
      root,
      (n) => {
        if (n !== root && functionNode(n)) {
          scopes.push([n, env]);
          return;
        }
        if (n.type === "CallExpression") {
          const args = n.arguments;
          if (
            property(n.callee, env) === "set" &&
            constant(args[0], env) === "alr" &&
            constant(args[1], env) === "yes"
          )
            anchor = true;
          if (
            args.length === 3 &&
            n.callee.type === "Identifier" &&
            IDENTIFIER.test(n.callee.name)
          ) {
            const a = constant(args[0], env),
              b = constant(args[1], env);
            if (selector(a) && selector(b) && args[2].type === "CallExpression")
              sigs.add(n.callee.name + "(" + a + "," + b + ",INPUT)");
          }
        }
        if (
          n.type === "NewExpression" &&
          n.callee.type === "MemberExpression" &&
          n.callee.object.type === "Identifier" &&
          n.callee.object.name === "g" &&
          constant(n.arguments[1], env) === true
        ) {
          const name = property(n.callee, env);
          if (typeof name === "string" && IDENTIFIER.test(name))
            constructors.add(name);
        }
      },
      true,
    );
    if (!anchor) continue;
    if (sigs.size * constructors.size > 64)
      return { status: "ambiguous-cap", candidates: [] };
    for (const sig of sigs)
      for (const nClass of constructors) {
        const entry = {
          sig,
          nClass,
          sts,
          aliases: alias === hash ? [] : [alias],
        };
        validateEntry(hash, entry, { newEntry: true });
        pairs.set(sig + ":" + nClass, entry);
        if (pairs.size > 64) return { status: "ambiguous-cap", candidates: [] };
      }
  }
  return {
    status: pairs.size ? "unverified" : "unsupported-structure",
    candidates: [...pairs.values()],
  };
}
