<!-- berrywiki
id: 89329ce3-a093-436e-bc1b-3041fea51f19
parent: 2844cd7f-088f-468c-b0d5-05fc0119852a
position: 1
kind: page
tags:
  - users
archived: false
-->
<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# prover-images for users

Use the [registry index](../index/remote-access.json) for the 13 managed
images, current namespace, verification date and digest pins.
The [registry guide](../docs/REGISTRY.adoc) explains the namespace change.

## The 13 images

`candle`, `metamath`, `pwg1-receipt`, `spark`, `idris2`, `ats2`, `lean`,
`agda`, `rocq`, `rust-provers` (Creusot+Pearlite, Verus, Kani 0.68,
Prusti 2023 pin), `aeneas` (+Charon), `creusot`, `verus`. Versions and limits:
`docs/PROVER-IMAGES.adoc`. Kani/Prusti exist only inside `rust-provers`;
Charon only inside `aeneas`.

## Pull and pin

```bash
image=$(jq -er '.images[] | select(.name == "lean") | .reference' index/remote-access.json)
docker run --rm --network=none "$image" lean --version
```

Run from a checkout. Podman and nerdctl accept the same digest.
Record that exact reference in your receipt.

## Know before you rely on one

- x86_64 Linux (`linux/amd64`) only; no arm64 claim. Runs as `prover`,
  UID 1001. You still need a local Docker/Podman/nerdctl host: the
  container removes installation, not runtime. See the [consumer workflow](../docs/examples/consumer-workflow.yml) for hosted CI.
- Check `default_cmd` and `checker_command` in the index before running a proof.
- Agda 2.6.4.3 has cubical *mode* in the binary; the cubical *library*
  (`Cubical.*`) and stdlib are not installed. Lean is core only, no
  Mathlib. Rocq and Idris 2 are stdlib only.
- Creusot controls need crates.io network access; not offline.
- Not here at all: Atoma, Chancel/Canonry, Bactrian, Quintessence,
  Apodeixis.jl (estate provers, no recipes yet).
