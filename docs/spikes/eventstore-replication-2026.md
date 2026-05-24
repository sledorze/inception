# Spike: EventStore Replication / Single-Source-of-Truth Design

**Status:** Complete — recommendation made  
**Champion:** Claude  
**Date:** 2026-05-23  
**Closes PAIN:** `eventstore-replication-spike`

---

## Problem Statement

`packages/host/data/events.db` is a local SQLite file with no replication, no
cross-machine reachability, and no durability story beyond the host filesystem.
The substrate's own "EventStore as single source of truth" principle cannot hold
off-machine. PAIN/TODO/binding state is lost on machine failure and unreachable
from a second machine.

---

## Trade-off Matrix

### Option A — Litestream-style WAL streaming to object storage (S3 / B2 / R2)

| Dimension                 | Assessment                                                                      |
| ------------------------- | ------------------------------------------------------------------------------- |
| Operational cost          | Low — Litestream is a sidecar process, no infra changes                         |
| Latency                   | Near-zero for writes; restore requires WAL replay (seconds to minutes)          |
| Write amplification       | 1× (WAL segments streamed out-of-band)                                          |
| Cross-tenant blast radius | Single file; tenant isolation relies on application-layer scoping               |
| Port shape change         | None — `EventStore` interface unchanged; replication is adapter-level           |
| ContentStore (CAS)        | Lives in `.git/cas/`; shipped separately via git push or rsync                  |
| Failure semantics         | CP for single-writer; AP during restore window                                  |
| Migration                 | No schema change; WAL export preserves all content-hashes                       |
| Lock-in                   | Moderate — Litestream-specific config; switching requires WAL to another format |

**Verdict:** Lowest-friction path. Suitable for single-operator deployments (the
current use case). Replication is asynchronous — there is a small window of data
loss on catastrophic failure (last WAL segments not yet flushed). Acceptable for
PAIN/TODO state; less acceptable if L0.5 Kernel signing state must be durable.

### Option B — Embedded distributed log (etcd / rqlite / dqlite)

| Dimension                 | Assessment                                                   |
| ------------------------- | ------------------------------------------------------------ |
| Operational cost          | Medium-high — requires a 3-node cluster for consensus        |
| Latency                   | +1–10 ms per write (Raft round-trip)                         |
| Write amplification       | 3× (one copy per replica)                                    |
| Cross-tenant blast radius | Cluster-scoped; tenant isolation still application-layer     |
| Port shape change         | Possibly — `append` may need async confirmation semantics    |
| ContentStore              | Must be replicated separately or merged into the log         |
| Failure semantics         | CP with majority quorum                                      |
| Migration                 | Non-trivial — existing SQLite schema must map to log entries |
| Lock-in                   | High — committed to Raft protocol; hard to peel off later    |

**Verdict:** Overkill for single-operator. Appropriate only when ≥2 machines
must write concurrently (e.g. multi-Alfred deployment). Not the current use
case.

### Option C — External managed store (Postgres logical replication / Turso / PlanetScale)

| Dimension                 | Assessment                                                        |
| ------------------------- | ----------------------------------------------------------------- |
| Operational cost          | Low (managed) to High (self-hosted Postgres)                      |
| Latency                   | +5–50 ms per write (network round-trip)                           |
| Write amplification       | Managed; varies                                                   |
| Cross-tenant blast radius | Shared cluster unless tenant-per-schema                           |
| Port shape change         | `EventStore` port stays the same; adapter swapped                 |
| ContentStore              | Must be replicated separately (e.g. object storage for CAS blobs) |
| Failure semantics         | Depends on provider; typically CP                                 |
| Migration                 | Schema migration required; content-hash columns map directly      |
| Lock-in                   | High for managed; Medium for Postgres (can self-host)             |

**Verdict:** Good for teams wanting operational simplicity and proven durability.
Introduces network dependency that violates the current offline-first architecture.
Revisit when multi-machine Alfred is a real requirement.

### Option D — No replication; git-backed CAS only (current state, improved)

Use the git repository itself as the replication vehicle: commit
`packages/host/data/events.db` (or its WAL export) to the repo on a cadence
(e.g. pre-push hook), alongside `.git/cas/`. Cross-machine access via `git pull`.

| Dimension           | Assessment                                                  |
| ------------------- | ----------------------------------------------------------- |
| Operational cost    | Zero infra                                                  |
| Durability          | As durable as the git remote                                |
| Write amplification | 1× per push                                                 |
| Cross-machine reach | Via `git pull` on the target machine                        |
| Port shape change   | None                                                        |
| ContentStore        | Already git-native (`.git/cas/`) — replicated with the repo |
| Failure semantics   | CP (git conflicts blocked by pre-push)                      |
| Migration           | None                                                        |
| Lock-in             | Zero                                                        |

**Verdict:** Pragmatic for a single-operator, single-machine setup. Adequate
for the current Phase 17–18 work. Does not scale to concurrent writes from
multiple machines.

---

## Recommendation

**Short term (Phase 18):** Option D — git-backed replication via pre-push hook.
The events.db WAL is committed to a branch before each push. Zero operational
cost; aligns with the existing git-native CAS. Durability = git remote durability.

Specific action:

1. Add a `pre-push` hook that runs `pnpm run db:checkpoint` (SQLite WAL checkpoint)
   then `git add packages/host/data/events.db && LEFTHOOK=0 git commit -m "chore: checkpoint events.db"`
   if the file has changed. Use `LEFTHOOK=0` to skip the pre-commit hooks on the
   inner commit (they have already run on the outer push's staged files and would
   otherwise re-run inside a hook, causing `block-no-verify.sh` conflicts).
2. Add `packages/host/data/events.db` to `.gitignore` exception (currently
   ignored; change to tracked).
3. Document the policy in `docs/SPEC.md` §13 as: "EventStore durability is
   git-remote-backed (Phase 18); Litestream upgrade tracked as Phase 19 item".

**Medium term (Phase 19):** Option A — Litestream WAL streaming to an S3-
compatible bucket. Litestream's SQLite-native WAL streaming preserves
content-hashes exactly (no schema migration), restore is automated, and the
`EventStore` port interface is unchanged. The ContentStore (`.git/cas/`) is
replicated independently via git push (same as today) or via a separate
`rclone` sync job.

**Rejected alternatives:**

- Option B (Raft cluster): overkill for single-operator; revisit for multi-Alfred.
- Option C (external managed): introduces network dependency; revisit when
  multi-machine is a stated requirement.

---

## Port Design

The `EventStore` port **does not change shape** for either recommendation.
Replication is an adapter-level concern. The `SqliteEventStore` adapter gains
a WAL-checkpoint call on graceful shutdown (already best-practice for SQLite WAL
mode); Litestream runs as a sidecar with no code changes to the adapter.

If a future Option B/C migration requires async confirmation semantics (e.g.
`append` returns `Effect<void, EventStoreError | ReplicationLag>`), that is a
port shape change and requires:

- A new `ReplicationLag` error in the port file
- All adapters updated (InMemory adapter returns `Effect.void` trivially)
- All callers audited for the new error channel
- §13 Tech Decision entry updated

---

## Failure Semantics (L0.5 / L3.7 Implications)

- **Network partition during git push**: Host continues accepting writes (AP);
  the remote is stale. Acceptable — the remote is backup, not primary.
- **Litestream upload lag**: Same as above; local SQLite is always consistent.
- **Corroboration reads during restore window**: `checkBindingDivergence` and
  `InProcessSupervisor` read from the local SQLite replica, which is always
  current on the write machine. No consistency risk to corroboration.
- **L0.5 Kernel signing**: Kernel files live in `kernel/` (git-tracked, not in
  events.db). No replication dependency.

---

## Migration Path

Current SQLite stores hold PAIN/TODO/binding state under content-hashes (§9).
All three recommendations preserve content-hashes:

- Option D: git tracks the binary; hashes are embedded in payloads.
- Option A: Litestream streams the WAL byte-for-byte; hashes survive.
- Option C: SQL migration copies `content_hash` and `prev_hash` columns directly.

No hash-chain breakage in any path.

---

## Follow-up PAIN

A concrete implementation PAIN for the Phase 19 Litestream work should be opened
once the Phase 18 git-backed approach is live and the operational limits are felt.
That PAIN should specify: S3-compatible bucket config, restore drill procedure,
and Litestream version pin.
