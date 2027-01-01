// SPDX-License-Identifier: MPL-2.0
// Usage: node scripts/lattice.mjs [--write]. No network or third-party packages.
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { strict as assert } from "node:assert";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 1 && args[0] === "--write"));
const outputs = new Map();

// A single lattice form with string-valued attributes and node/edge clauses.
// Reject unrecognised tokens, duplicate attributes and trailing forms.
function parse(source) {
  const token = /\s+|;[^\n]*|[()]|:[\w-]+|[a-z]+|"(?:[^"\\]|\\.)*"/y;
  const tokens = [];
  while (token.lastIndex < source.length) {
    const offset = token.lastIndex;
    const match = token.exec(source);
    assert(match, "Invalid lattice token at " + offset);
    if (!/^[;\s]/.test(match[0])) tokens.push(match[0]);
  }
  let i = 0;
  function attributes() {
    const values = {};
    while (tokens[i]?.startsWith(":")) {
      const key = tokens[i++].slice(1).replaceAll("-", "_");
      assert(!Object.hasOwn(values, key) && key !== "__proto__", "Duplicate or unsafe key " + key);
      assert(tokens[i]?.startsWith('"'), "Missing string for " + key);
      values[key] = JSON.parse(tokens[i++]);
    }
    return values;
  }
  assert.equal(tokens[i++], "(");
  assert.equal(tokens[i++], "lattice");
  const meta = attributes();
  const nodes = [], edges = [];
  while (tokens[i] === "(") {
    i++;
    const type = tokens[i++];
    assert(type === "node" || type === "edge");
    (type === "node" ? nodes : edges).push(attributes());
    assert.equal(tokens[i++], ")");
  }
  assert.equal(tokens[i++], ")");
  assert.equal(i, tokens.length);
  return { meta, nodes, edges };
}

const { meta, nodes, edges } = parse(read("lattice/lattice.scm"));
const ids = nodes.map(n => n.id);
const kinds = { repository: "Repository", registry: "Registry", image: "Image", "absent-project": "AbsentProject" };
assert(meta.prov?.endsWith("/www.w3.org/ns/prov#"));
assert.equal(meta.schema_version, "1.0.0");
assert.equal(new Set(ids).size, ids.length, "Duplicate node id");
for (const n of nodes) {
  assert(n.id && Object.hasOwn(kinds, n.kind));
  if (n.kind !== "image") assert(!Object.hasOwn(n, "digest"));
}
for (const e of edges) {
  assert(ids.includes(e.from) && ids.includes(e.to), "Dangling edge " + JSON.stringify(e));
  assert(e.rel?.trim() && e.provenance?.trim(), "Missing relation or evidence");
}

const remote = JSON.parse(read("index/remote-access.json"));
const images = nodes.filter(n => n.kind === "image");
assert.equal(images.length, 13);
assert.equal(remote.images.length, images.length);
assert.equal(new Set(remote.images.map(x => x.name)).size, images.length);
for (const n of images) {
  const entry = remote.images.find(x => "image:" + x.name === n.id);
  assert(entry && /^sha256:[0-9a-f]{64}$/.test(n.digest), "Bad image " + n.id);
  assert.equal(n.reference, remote.namespace_live + "/" + entry.name + "@" + n.digest);
  assert.equal(n.recipe, "build/container/" + entry.name + "/Containerfile");
  assert(statSync(new URL(n.recipe, root)).isFile());
  assert(n.controls.startsWith("tests/") && statSync(new URL(n.controls, root)).isDirectory());
  assert.equal(entry.reference, n.reference);
  assert.equal(entry.digest, n.digest);
  assert(edges.some(e => e.from === n.id && e.rel === "published-in" &&
    e.to === "registry:ghcr-" + remote.namespace_live.split("/")[1]), "Missing publication edge for " + n.id);
}

// The schema contains only strings, objects and arrays.
function ordered(x) {
  if (Array.isArray(x)) return x.map(ordered);
  if (x === null || typeof x !== "object") return x;
  return Object.fromEntries(Object.keys(x).sort().map(k => [k, ordered(x[k])]));
}
const { generated, repo_head } = meta;
outputs.set("lattice/lattice.json", JSON.stringify(ordered({
  schema: "prover-images-lattice/1", generated, repo_head, nodes, edges
})) + "\n");
outputs.set("lattice/index.json", JSON.stringify(ordered({
  schema: "prover-images-index/1", generated, arch: "linux/amd64", images
})) + "\n");
outputs.set("lattice/lattice.jsonld", JSON.stringify({
  "@context": { "@vocab": "https://stuff-of-awe.github.io/prover-images/lattice#", prov: meta.prov },
  "@graph": [
    ...nodes.map(({ id, kind, ...attrs }) => ({ "@id": id, "@type": kind, ...attrs })),
    ...edges.map(e => ({ "@type": "Edge", ...e }))
  ]
}, null, 2) + "\n");

// Split proof terms so the elaborator need not reduce one enormous expression.
const char = c => "'" + c.replaceAll("\\", "\\\\").replaceAll("'", "\\'") + "'";
const chars = s => "[" + Array.from(s, char).join(",") + "]";
const member = (index, suffix = "") =>
  "(" + ("There" + suffix + " (").repeat(index) + "Here" + suffix + ")".repeat(index) + ")";
const chain = (cons, nil, terms) => terms.reduceRight((rest, term) => "(" + cons + " " + term + " " + rest + ")", nil);
function nodeProof(n) {
  if (n.kind !== "image") return { repository: "(NonImageOk)", registry: "(RegistryOk)", "absent-project": "(AbsentOk)" }[n.kind];
  const hex = n.digest.slice(7);
  const digits = Array.from(hex, c => member(parseInt(c, 16)));
  return "(ImageOk (MkDigestShape " + chars(hex) + " Refl " + chain("AllHexCons", "AllHexNil", digits) + " Refl))";
}
const lines = [
  "-- SPDX-License-Identifier: MPL-2.0",
  "||| Generated from lattice/lattice.scm by scripts/lattice.mjs.",
  "||| Edit the source and regenerate with --write.",
  "module LatticeData", "", "import Lattice", "import Data.List.Elem", "", "%default total", ""
];
const ref = i => "LatticeData.node" + i;
const list = xs => "[" + xs.join(", ") + "]";
const nodeNames = nodes.map((n, i) => {
  const digest = n.digest ? "(Just " + chars(n.digest) + ")" : "Nothing";
  lines.push("-- " + n.id + (n.digest ? " " + n.digest : ""),
    "public export %tcinline", "node" + i + " : Node",
    "node" + i + " = MkNode " + chars(n.id) + " " + kinds[n.kind] + " " + digest, "",
    "nodeOk" + i + " : NodeOk " + ref(i), "nodeOk" + i + " = " + nodeProof(n), "");
  return "node" + i;
});
lines.push("public export %tcinline", "latticeNodes : List Node", "latticeNodes = " + list(nodeNames), "");
const edgeNames = edges.map((e, i) => {
  const args = [e.from, e.to, e.rel, e.provenance].map(chars);
  const proof = [member(ids.indexOf(e.from), "Id"), member(ids.indexOf(e.to), "Id"),
    "(MkNonEmpty " + char(e.rel[0]) + ")", "(MkNonEmpty " + char(e.provenance[0]) + ")"];
  lines.push("-- " + e.from + " -" + e.rel + "-> " + e.to + " (" + e.provenance + ")",
    "public export %tcinline", "edge" + i + " : Edge",
    "edge" + i + " = MkEdge " + args.join(" "), "",
    "edgeOk" + i + " : EdgeOk LatticeData.latticeNodes LatticeData.edge" + i,
    "edgeOk" + i + " = MkEdgeOk " + proof.join(" "), "");
  return "edge" + i;
});
lines.push("public export %tcinline", "latticeEdges : List Edge", "latticeEdges = " + list(edgeNames), "");
for (let i = nodes.length - 1; i >= 0; i--) {
  const rest = nodes.slice(i + 1);
  const next = rest.length ? "nodup" + (i + 1) : "NoDupNil";
  const proof = chain("notInCons", "(notInNil)", rest.map(() => "(textNotEq Refl Refl)"));
  lines.push("nodup" + i + " : NoDupIds " + list(nodes.map((_, j) => ref(j)).slice(i)),
    "nodup" + i + " = NoDupCons " + proof + " " + next, "");
}
lines.push("||| Every endpoint exists, ids are distinct and digests have the required shape.",
  "public export",
  "latticeWellFormed : WellFormed LatticeData.latticeNodes LatticeData.latticeEdges",
  "latticeWellFormed = MkWellFormed " + chain("AllNodesOkCons", "AllNodesOkNil", nodes.map((_, i) => "nodeOk" + i)) +
  " nodup0 " + chain("AllEdgesOkCons", "AllEdgesOkNil", edges.map((_, i) => "edgeOk" + i)), "");
outputs.set("lattice/idris2/LatticeData.idr", lines.join("\n"));

for (const [path, data] of outputs) {
  if (args.length) writeFileSync(new URL(path, root), data);
  else assert(read(path) === data, "Stale " + path + ". Run node scripts/lattice.mjs --write");
}
console.log("Checked %d nodes, %d edges, %d image references", nodes.length, edges.length, images.length);
