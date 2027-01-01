<!-- berrywiki
id: 5c423e67-9e9b-4d1f-b05e-280fd63663a7
parent: 2844cd7f-088f-468c-b0d5-05fc0119852a
position: 6
kind: page
tags:
  - status
archived: false
-->
<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Status and open items

Use the [registry index](../index/remote-access.json) for the 13 managed
images, current namespace, verification date and digest pins.
The [registry guide](../docs/REGISTRY.adoc) explains the namespace change.

## Release scope

The [release checks](../docs/VERIFY-RELEASE.adoc) cover the managed Linux amd64 images.
The ten [experimental](../docs/ALTERNATIVE-IMAGES.adoc) and [cubical or simplicial](../docs/POLYGON-WORLDS.adoc) recipes still need qualification.
Quintessence, Apodeixis.jl, Atoma, Chancel/Canonry and Bactrian have no recipes here.

## Further work

- Exercise arm64 natively before claiming support.
- Record upstream licences and generate a software bill of materials per digest.
- Test Lean elaboration of Aeneas output against its matching library.
- Pin the remaining package indexes for reproducible rebuilds.
