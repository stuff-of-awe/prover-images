<!-- berrywiki
id: 634d92a7-e566-41df-afe4-a945ff01a61f
parent: 2844cd7f-088f-468c-b0d5-05fc0119852a
position: 2
kind: page
tags:
  - maintainers
archived: false
-->
<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# prover-images for maintainers

Use the [registry index](../index/remote-access.json) for the 13 managed
images, current namespace, verification date and digest pins.
The [registry guide](../docs/REGISTRY.adoc) explains the namespace change.

## Publishing

Only a main push to the transferred repository may publish. Each checked
image gets a full commit tag. New packages require public visibility and
an association with the repository before the catalogue switches.
Follow [Verify the inventory](../docs/VERIFY-RELEASE.adoc) for the
anonymous manifest checks, provenance checks and release rehearsal.
Never rewrite a historical receipt.

## Standing rules

- Keep all base images digest-pinned and verify upstream downloads.
- Run positive and diagnostic-specific negative controls at UID 1001.
- Keep unqualified recipes outside the publishing matrix.
- Document mutable inputs, including apt indexes and rustup manifests.
