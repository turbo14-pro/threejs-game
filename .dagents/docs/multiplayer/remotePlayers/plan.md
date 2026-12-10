# Plan: RemotePlayer & Bot 60Hz Upgrade & Fixes

**Goal:** Upgrade the multiplayer architecture from 30Hz to 60Hz across all layers (physics, AI, snapshot broadcast, client interpolation), fix bot name persistence on respawn, exclude bots from interest radius culling, and clean up dead code — while maintaining all 241 existing tests passing.

**Approach:** Incremental 60Hz upgrade with TDD validation at each batch. All changes maintain server-authoritative physics with Rapier, msgpackr binary snapshots, and Geckos.io WS binary protocol. Changes are backward-compatible for the 30Hz→60Hz transition.

**Branch:** `feature/remote-players-60hz-upgrade` (from `main`)