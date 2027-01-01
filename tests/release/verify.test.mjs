// SPDX-License-Identifier: MPL-2.0
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inventory } from "../../scripts/verify-release.mjs";

const initial = JSON.parse(readFileSync(new URL("../../index/remote-access.json", import.meta.url)));
const repo = "stuff-of-awe/prover-images";
const source = "https://github.com/" + repo;
const workflow = repo + "/.github/workflows/prover-images.yml";
const revision = "a".repeat(40);
const digest = bytes => "sha256:" + createHash("sha256").update(bytes).digest("hex");
const encode = object => JSON.stringify(object) + "\n";

// Build complete registry responses from one row at a time. Never contact GHCR or run gh.
function fixture(alter = () => {}) {
  let current;
  const verified = [];
  async function request(url, { headers }) {
    if (url.startsWith("https://ghcr.io/token?")) {
      const row = initial.images.find(item => url.endsWith("repository:" + repo + "/" + item.name + ":pull"));
      assert(row);
      assert.deepEqual(headers, {});
      const config = {
        architecture: "amd64", os: "linux", rootfs: { type: "layers", diff_ids: [digest("diff")] },
        config: { User: "prover", Cmd: row.default_cmd, Labels: {
          "org.opencontainers.image.revision": revision,
          "org.opencontainers.image.source": source,
          "org.opencontainers.image.title": "prover-images/" + row.name,
          "org.opencontainers.image.description": row.description,
          ...(row.version && { "org.opencontainers.image.version": row.version }),
        } },
      };
      alter({ config, row });
      const blob = JSON.stringify(config);
      const manifest = {
        schemaVersion: 2, mediaType: "application/vnd.oci.image.manifest.v1+json",
        layers: [{ mediaType: "application/vnd.oci.image.layer.v1.tar+gzip", digest: digest("layer"), size: 123 }],
        config: { mediaType: "application/vnd.oci.image.config.v1+json", digest: digest(blob), size: Buffer.byteLength(blob) },
      };
      alter({ manifest, row });
      const body = JSON.stringify(manifest);
      current = { row, body, blob, digest: digest(body), image: "ghcr.io/" + repo + "/" + row.name };
      return Response.json({ token: "anonymous" });
    }
    assert.equal(headers.authorization, "Bearer anonymous");
    const base = "https://ghcr.io/v2/" + repo + "/" + current.row.name;
    const path = url.slice(base.length);
    assert(url.startsWith(base));
    const result = { status: 200, body: current.body, headers: { "docker-content-digest": current.digest } };
    if (path.startsWith("/blobs/")) {
      assert.equal(path, "/blobs/" + digest(current.blob));
      result.body = current.blob;
    } else assert(["/manifests/sha-" + revision, "/manifests/" + current.digest].includes(path));
    alter({ result, path, row: current.row });
    return new Response(result.body, result);
  }
  function verify(args) {
    assert.deepEqual(args, ["attestation", "verify", "oci://" + current.image + "@" + current.digest,
      "--hostname", "github.com", "--repo", repo, "--signer-workflow", workflow,
      "--signer-digest", revision, "--source-ref", "refs/heads/main", "--source-digest", revision,
      "--deny-self-hosted-runners", "--predicate-type", "https://slsa.dev/provenance/v1", "--format", "json"]);
    const certificate = {
      buildTrigger: "push", buildSignerURI: "https://github.com/" + workflow + "@refs/heads/main",
      buildSignerDigest: revision, sourceRepositoryURI: source, sourceRepositoryRef: "refs/heads/main",
      sourceRepositoryDigest: revision,
    };
    const statement = { predicateType: "https://slsa.dev/provenance/v1",
      subject: [{ name: current.image, digest: { sha256: current.digest.slice(7) } }] };
    const results = [{ verificationResult: { signature: { certificate }, statement } }];
    alter({ results, certificate, statement, row: current.row });
    verified.push(current.row.name);
    return results;
  }
  return { verified, run: (mode = "--prepare", index = initial, sha = revision) =>
    inventory(mode, sha, encode(index), request, verify) };
}

test("prepare all images and verify again with an earlier verification date", async () => {
  const { run, verified } = fixture();
  const candidate = JSON.parse(await run());
  assert.equal(candidate.namespace_live, "ghcr.io/" + repo);
  assert.equal(candidate.revision, revision);
  assert.equal(candidate.namespace_pending, undefined);
  assert.equal(new Set(verified).size, 13);
  assert.equal(new Set(candidate.images.map(row => row.digest)).size, 13);
  assert(candidate.images.every(row => row.layers_bytes === 123));
  candidate.verified = "2025-01-01";
  assert.equal(await run("--check", candidate), encode(candidate));
  assert.equal(verified.length, 26);
});

test("reject incomplete, extra and duplicate rows, incorrect metadata and malformed revisions", async () => {
  const { run, verified } = fixture();
  for (const change of [
    rows => rows.pop(), rows => rows.push({ name: "other" }), rows => { rows[0] = rows[1]; },
    rows => { rows[1].checker_command = "other"; },
  ]) {
    const index = structuredClone(initial);
    change(index.images);
    await assert.rejects(run("--prepare", index));
  }
  await assert.rejects(run("--prepare", initial, "123abc"), /trusted push SHA/);
  assert.equal(verified.length, 0);
});

test("reject stale namespace, revision, pin, layer counts and unexpected fields", async () => {
  const { run } = fixture();
  const candidate = JSON.parse(await run());
  for (const change of [
    x => { x.namespace_live = "ghcr.io/hyperpolymath/prover-images"; },
    x => { x.revision = "b".repeat(40); }, x => { x.images[0].reference = "latest"; },
    x => { x.images[0].digest = digest("other"); x.images[0].reference = "ghcr.io/" + repo + "/candle@" + digest("other"); },
    x => { x.images[0].layers_bytes++; }, x => { x.namespace_pending = "stale"; },
  ]) {
    const index = structuredClone(candidate);
    change(index);
    await assert.rejects(run("--check", index));
  }
});

test("anonymous registry or config failure prevents preparation", async () => {
  for (const alter of [
    ({ result }) => { if (result) result.status = 403; },
    ({ result, path }) => { if (path?.startsWith("/manifests/sha256:")) result.headers["docker-content-digest"] = digest("other"); },
    ({ result, path }) => { if (path?.startsWith("/blobs/")) result.body = result.body.replace("amd64", "arm64"); },
    ({ manifest }) => { if (manifest) manifest.layers = []; },
    ({ config }) => { if (config) config.config.User = "root"; },
    ({ config }) => { if (config) config.architecture = "arm64"; },
    ...["source", "revision", "title", "description", "version"].map(key => ({ config }) => {
      if (config) config.config.Labels["org.opencontainers.image." + key] = "wrong";
    }),
  ]) await assert.rejects(fixture(alter).run(), /verification failed/);
});

test("reject missing or mismatched verified evidence even on the final image", async () => {
  for (const alter of [
    ({ results }) => { results.length = 0; },
    ({ statement }) => { statement.subject[0].name = "other"; },
    ({ statement }) => { statement.subject[0].digest.sha256 = "0".repeat(64); },
    ({ statement }) => { statement.predicateType = "other"; },
    ...["buildTrigger", "buildSignerURI", "buildSignerDigest", "sourceRepositoryURI",
      "sourceRepositoryDigest", "sourceRepositoryRef"].map(key => ({ certificate }) => { certificate[key] = "wrong"; }),
  ]) {
    const { run, verified } = fixture(data => {
      if (data.results && data.row.name === initial.images.at(-1).name) alter(data);
    });
    await assert.rejects(run(), /No verified main push provenance/);
    assert.equal(verified.length, 13);
  }
});
