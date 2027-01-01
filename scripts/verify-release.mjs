// SPDX-License-Identifier: MPL-2.0
// See docs/VERIFY-RELEASE.adoc. No file writes or registry mutations.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const repo = "stuff-of-awe/prover-images";
const namespace = "ghcr.io/" + repo;
const source = "https://github.com/" + repo;
const workflow = repo + "/.github/workflows/prover-images.yml";
const ref = "refs/heads/main";
const provenance = "https://slsa.dev/provenance/v1";
const schema = "prover-images/remote-access/v1";
const platform = "linux/amd64";
const commands = {
  candle: "candle", metamath: "check-mm", "pwg1-receipt": "check-pwg1-receipt",
  spark: "gnatprove", idris2: "idris2", ats2: "patsopt", lean: "lean", agda: "agda",
  rocq: "rocq compile", "rust-provers": "cargo creusot", aeneas: "aeneas", creusot: "cargo creusot", verus: "verus",
};
const manifests = [
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.v2+json",
];
const configs = ["application/vnd.oci.image.config.v1+json", "application/vnd.docker.container.image.v1+json"];
const layers = [
  "application/vnd.oci.image.layer.v1.tar", "application/vnd.oci.image.layer.v1.tar+gzip",
  "application/vnd.oci.image.layer.v1.tar+zstd", "application/vnd.docker.image.rootfs.diff.tar.gzip",
];
const digestPattern = /^sha256:[0-9a-f]{64}$/;
const hash = bytes => "sha256:" + createHash("sha256").update(bytes).digest("hex");
const today = () => new Date().toISOString().slice(0, 10);

function validateIndex(index, revision, check) {
  assert.match(revision, /^[0-9a-f]{40}$/, "Supply a full lowercase trusted push SHA");
  assert.equal(index.schema, schema);
  assert.equal(index.platform, platform);
  assert(Array.isArray(index.images), "Missing images");
  assert.deepEqual(index.images.map(row => row.name).sort(), Object.keys(commands).sort(),
    "Expected the 13 release images exactly once each");
  for (const row of index.images) {
    assert.equal(row.checker_command, commands[row.name], row.name + " checker command");
    assert(typeof row.description === "string" && row.description.trim(), row.name + " description");
    assert(row.name === "aeneas" ? row.version === null : typeof row.version === "string" && row.version.trim(),
      row.name + " version");
    assert(Array.isArray(row.default_cmd) && row.default_cmd.length > 0 &&
      row.default_cmd.every(arg => typeof arg === "string" && arg), row.name + " default command");
  }
  if (check) {
    assert.equal(index.namespace_live, namespace, "Release requires the stuff-of-awe namespace");
    assert.equal(index.revision, revision, "Index revision differs from trusted push");
    assert.match(index.verified, /^\d{4}-\d{2}-\d{2}$/);
    assert(index.verified <= today() && new Date(index.verified).toISOString().slice(0, 10) === index.verified,
      "Invalid verification date");
    for (const row of index.images) {
      assert.match(row.digest, digestPattern);
      assert.equal(row.reference, namespace + "/" + row.name + "@" + row.digest, row.name + " pin");
    }
  }
}

export function attestationArgs(reference, revision) {
  return ["attestation", "verify", "oci://" + reference, "--hostname", "github.com", "--repo", repo,
    "--signer-workflow", workflow, "--signer-digest", revision, "--source-ref", ref,
    "--source-digest", revision, "--deny-self-hosted-runners", "--predicate-type", provenance, "--format", "json"];
}

function gh(args) {
  return JSON.parse(execFileSync("gh", args, {
    encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
  }));
}

function attest(verify, image, digest, revision) {
  const results = verify(attestationArgs(image + "@" + digest, revision));
  assert(Array.isArray(results) && results.some(({ verificationResult: result }) => {
    const certificate = result?.signature?.certificate;
    const claims = certificate?.extensions ?? certificate;
    const statement = result?.statement;
    const subjects = statement?.subject;
    return claims?.buildTrigger === "push" &&
      claims.buildSignerURI === "https://github.com/" + workflow + "@" + ref &&
      claims.buildSignerDigest === revision && claims.sourceRepositoryURI === source &&
      claims.sourceRepositoryRef === ref && claims.sourceRepositoryDigest === revision &&
      statement?.predicateType === provenance && Array.isArray(subjects) && subjects.length === 1 &&
      subjects[0].name === image && subjects[0].digest?.sha256 === digest.slice(7);
  }), "No verified main push provenance for " + image + "@" + digest);
}

function descriptor(entry, mediaTypes) {
  assert(mediaTypes.includes(entry.mediaType), "Unexpected descriptor type");
  assert.match(entry.digest, digestPattern);
  assert(Number.isSafeInteger(entry.size) && entry.size > 0, "Invalid descriptor size");
}

async function inspect(row, revision, check, request, verify) {
  const path = repo + "/" + row.name;
  const image = "ghcr.io/" + path;
  async function get(url, headers = {}) {
    const response = await request(url, { headers, signal: AbortSignal.timeout(30_000) });
    assert.equal(response.status, 200, "Anonymous GHCR request failed for " + url + " (HTTP " + response.status + ")");
    return response;
  }
  const auth = await get("https://ghcr.io/token?service=ghcr.io&scope=repository:" + path + ":pull");
  const { token } = await auth.json();
  assert(typeof token === "string" && token.length, "Missing anonymous registry token");
  const base = "https://ghcr.io/v2/" + path;
  const authorization = "Bearer " + token;
  async function manifest(selector) {
    const response = await get(base + "/manifests/" + selector, { authorization, accept: manifests.join(", ") });
    const bytes = Buffer.from(await response.arrayBuffer());
    const digest = hash(bytes);
    assert.equal(response.headers.get("docker-content-digest"), digest, "Incorrect manifest digest header");
    return { digest, bytes };
  }
  const { digest } = await manifest("sha-" + revision);
  if (check) assert.equal(digest, row.digest, "Commit tag differs from pinned digest");
  const pinned = await manifest(digest);
  assert.equal(pinned.digest, digest, "Digest lookup differs from commit tag");
  const data = JSON.parse(pinned.bytes);
  assert(data.schemaVersion === 2 && manifests.includes(data.mediaType), "Expected a single image manifest");
  descriptor(data.config, configs);
  assert(Array.isArray(data.layers) && data.layers.length, "Missing layers");
  let size = 0;
  for (const layer of data.layers) {
    descriptor(layer, layers);
    size += layer.size;
    assert(Number.isSafeInteger(size), "Invalid total layer size");
  }
  const response = await get(base + "/blobs/" + data.config.digest, { authorization });
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length, data.config.size, "Config size mismatch");
  assert.equal(hash(bytes), data.config.digest, "Config digest mismatch");
  const { os, architecture, config, rootfs } = JSON.parse(bytes);
  assert.equal(os + "/" + architecture, platform);
  assert(rootfs?.type === "layers" && Array.isArray(rootfs.diff_ids) &&
    rootfs.diff_ids.length === data.layers.length && rootfs.diff_ids.every(id => digestPattern.test(id)),
    "Root filesystem and manifest layer counts or digests invalid");
  assert(["prover", "1001"].includes(config.User), "Expected prover or UID 1001");
  assert(!config.Entrypoint || config.Entrypoint.length === 0, "Unexpected entrypoint");
  assert.deepEqual(config.Cmd, row.default_cmd, "Default command mismatch");
  const label = key => config.Labels["org.opencontainers.image." + key];
  assert.equal(label("revision"), revision, "Revision mismatch");
  assert.equal(label("source"), source, "Source mismatch");
  assert.equal(label("title"), "prover-images/" + row.name, "Image title mismatch");
  assert.equal(label("description"), row.description, "Description mismatch");
  assert.equal(label("version") ?? null, row.version, "Version mismatch");
  attest(verify, image, digest, revision);
  return {
    checker_command: row.checker_command, default_cmd: row.default_cmd, description: row.description,
    digest, layers_bytes: size, name: row.name, reference: image + "@" + digest, version: row.version,
  };
}

export async function inventory(mode, revision, raw, request = fetch, verify = gh) {
  assert(["--prepare", "--check"].includes(mode), "Select --prepare or --check");
  const check = mode === "--check";
  const index = JSON.parse(raw);
  assert.equal(raw, JSON.stringify(index) + "\n", "Expected compact index JSON with unique keys and final LF");
  validateIndex(index, revision, check);
  const images = [];
  for (const row of index.images) {
    try {
      const image = await inspect(row, revision, check, request, verify);
      if (check) assert.deepEqual(row, image, "Image metadata mismatch");
      images.push(image);
    } catch (error) {
      throw new Error(row.name + " verification failed. " + error.message);
    }
  }
  const verified = check ? index.verified : today();
  const candidate = JSON.stringify({ images, namespace_live: namespace, platform, revision, schema, verified }) + "\n";
  if (check) assert.equal(raw, candidate, "Release index contains unexpected fields or noncanonical ordering");
  return candidate;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert.equal(process.argv.length, 4, "Usage: node scripts/verify-release.mjs --prepare|--check <main-push-sha>");
    const raw = readFileSync(new URL("../index/remote-access.json", import.meta.url), "utf8");
    const result = await inventory(process.argv[2], process.argv[3], raw);
    if (process.argv[2] === "--prepare") process.stdout.write(result);
    console.error("Verified 13 public image manifests, configs and attestations for " + process.argv[3]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
