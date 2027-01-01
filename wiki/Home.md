<!-- berrywiki
id: 2844cd7f-088f-468c-b0d5-05fc0119852a
parent: null
position: 0
kind: page
tags:
  - index
  - overview
archived: false
-->
<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# prover-images — Wiki Home

Pinned OCI container images of proof checkers — Agda, Rocq, Lean, Idris 2,
ATS2, SPARK/GNATprove, Candle, Metamath, Creusot, Verus, Aeneas/Charon and
a combined Rust bundle — so a proof receipt can name the exact checker
environment that checked it, by digest.

Use the [registry index](../index/remote-access.json) for the 13 managed
images, current namespace, verification date and digest pins.
The [registry guide](../docs/REGISTRY.adoc) explains the namespace change.

| Section | Read it if you want to… |
|---|---|
| [[For-Users]] | pull an image and check a proof |
| [[For-Maintainers]] | build, publish, pin and keep the registry honest |
| [[For-Developers]] | change a Containerfile, add a prover, run controls |
| [[For-Theorists]] | know what an image does and does not establish |

Every section also uses [[Glossary]] and [[Status-And-Open-Items]].

## About this wiki

A BerryWiki notebook: plain Markdown in `wiki/`, each page with a hidden
metadata block (id, parent, position, tags). Readable without BerryWiki;
this folder is the source of truth, any forge wiki is a mirror, never
hand-edited. Prose CC-BY-SA-4.0; code MPL-2.0. It supersedes the four
stubs in `docs/wikis/staged/` (12–18 lines each, status dated 16/12/2026).
