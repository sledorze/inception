#!/usr/bin/env bash
# loop-health.sh — objective loop health metrics computed from repo artifacts.
#
# Each check produces a concrete number from code/git/files — not from doc-reading.
#
# Severity policy (P78 / 17.7a):
#   AUTO       — fully objective measurement. Red signal exits non-zero (pre-push fails).
#   HYBRID     — partly objective, partly judgement-driven. Red signal warns; exit 0.
#   JUDGEMENT  — purely informational; never fails.
#
# Spec:  docs/META-LOOPS.md
# Usage: pnpm loop:health

AUTO_FAIL=0
HYBRID_RED=0

# ── output helpers — severity-tagged ─────────────────────────────────────────
pass()         { echo "  ✅ [$1] $2"; }
auto_fail()    { echo "  ❌ [AUTO] $1"; AUTO_FAIL=1; }
hybrid_red()   { echo "  ⚠  [HYBRID] $1"; HYBRID_RED=1; }
judgement()    { echo "  ℹ  [JUDGEMENT] $1"; }
info()         { echo "  ℹ  $1"; }
pending()      { echo "  ⏸ [$1] $2 (pending: requires $3)"; }

echo ""
echo "╔══════════════════════════════════════════════════╗"
echo "║          Meta-loop health — $(date '+%Y-%m-%d')          ║"
echo "╚══════════════════════════════════════════════════╝"

# ── L1: Friction → Fix ────────────────────────────────────────────────────────
echo ""
echo "L1  Friction → Fix"

# Project PAIN counts from the event store (PAIN/TODO MD files retired in S19).
SUMMARY=$(node packages/host/bin/session-summary.mjs 2>/dev/null)
PAIN_OPEN=$(echo "$SUMMARY" | grep '^PAIN:' | sed -E 's/^PAIN: ([0-9]+) .*/\1/' | head -1)
PAIN_OPEN=${PAIN_OPEN:-0}
# Test seam: loopHealthScript.unit.test.ts overrides PAIN_OPEN to isolate
# severity-branch tests from the live backlog count.
PAIN_OPEN=${TEST_PAIN_OPEN:-$PAIN_OPEN}

if   [ "$PAIN_OPEN" -gt 4 ]; then
  auto_fail "PAIN backlog: $PAIN_OPEN open (target ≤4) — loop not closing"
elif [ "$PAIN_OPEN" -gt 2 ]; then
  hybrid_red "PAIN backlog: $PAIN_OPEN open (watch)"
else
  pass AUTO "PAIN backlog: $PAIN_OPEN open"
fi

pending HYBRID "Detection stage at fix" "structured created-at + stage fields in PAIN items"

# ── L2: Cycle-Hunt ────────────────────────────────────────────────────────────
echo ""
echo "L2  Cycle-Hunt"

LAST_HUNT_DATE=$(git log --format="%cd" --date=short --grep="hunt" --max-count=1 2>/dev/null || echo "")
LAST_HUNT_UNIX=$(git log --format="%cd" --date=unix  --grep="hunt" --max-count=1 2>/dev/null || echo "")
LAST_HUNT_SHA=$(git log --format="%H" --grep="hunt" --max-count=1 2>/dev/null || echo "")

if [ -n "$LAST_HUNT_UNIX" ] && [ "$LAST_HUNT_UNIX" -gt 0 ] 2>/dev/null; then
  NOW_UNIX=$(date +%s)
  DAYS_AGO=$(( (NOW_UNIX - LAST_HUNT_UNIX) / 86400 ))
  if [ "$DAYS_AGO" -gt 14 ]; then
    # HYBRID until 17.7c+d land: today the "hunt" substring match is gameable.
    hybrid_red "Last hunt: ${DAYS_AGO} days ago (${LAST_HUNT_DATE}) — target ≤14 days"
  else
    pass HYBRID "Last hunt: ${DAYS_AGO} days ago (${LAST_HUNT_DATE})"
  fi

  # Structured hunt-log frontmatter (17.7b). The convention:
  #   The hunt commit body MUST contain a single line of the form
  #     hunt-log: {"outputs":["hook","pattern", ...]}
  #   where `outputs` is a JSON array of categories the hunt landed:
  #     "hook"        — new/modified lefthook step or .claude/hook script
  #     "pattern"     — new/modified .claude/patterns/*.md
  #     "oxlint-rule" — new/modified custom oxlint plugin rule
  #     "dep-rule"    — new/modified arch-dsl model rule
  #     "PAIN-only"   — only opened a PAIN item (no fix landed this cycle)
  #     "none"        — no output (informational hunt)
  # See `.claude/patterns/cycle-hunt.md` for the contract.
  HUNT_BODY=$(git show -s --format=%B "$LAST_HUNT_SHA" 2>/dev/null || echo "")
  HUNT_REPORT=$(printf '%s' "$HUNT_BODY" | node scripts/parse-hunt-log.mjs 2>/dev/null || echo "missing")
  case "$HUNT_REPORT" in
    missing)
      hybrid_red "Hunt commit ${LAST_HUNT_SHA:0:8} lacks the 'hunt-log: {…}' frontmatter line (17.7b)"
      ;;
    unparseable)
      hybrid_red "Hunt-log frontmatter is not valid JSON (commit ${LAST_HUNT_SHA:0:8})"
      ;;
    empty)
      hybrid_red "Hunt-log frontmatter outputs[] is empty (commit ${LAST_HUNT_SHA:0:8})"
      ;;
    quality:*)
      # Format: quality:<high>:<total>:<csv outputs>
      QUALITY_DETAIL=${HUNT_REPORT#quality:}
      HIGH=${QUALITY_DETAIL%%:*}
      REST=${QUALITY_DETAIL#*:}
      TOTAL=${REST%%:*}
      OUTPUTS=${REST#*:}
      if [ "$HIGH" -ge 1 ]; then
        pass HYBRID "Hunt output quality: ${HIGH}/${TOTAL} non-PAIN-only (outputs: ${OUTPUTS})"
      else
        hybrid_red "Hunt produced only PAIN-only/none outputs (0/${TOTAL}) — see ${LAST_HUNT_SHA:0:8}"
      fi
      ;;
    *)
      hybrid_red "Hunt-log parser returned unexpected output: ${HUNT_REPORT}"
      ;;
  esac
else
  hybrid_red "No hunt commits found in git log"
fi

# ── L3: Assessment Frame → Test → Coverage ───────────────────────────────────
echo ""
echo "L3  Assessment Frame → Test → Coverage"

# L3 was file-count based (gameable: touching empty .spec.ts files satisfied
# the metric). Now driven by Stryker mutation score (17.7c). The nightly
# `mutation-report.yml` workflow runs `stryker run --reporters json` and
# uploads the resulting `reports/mutation/mutation.json` as an artifact.
# Locally: `pnpm stryker run --reporters json` produces the same file.
STRYKER_JSON="reports/mutation/mutation.json"
if [ -f "$STRYKER_JSON" ]; then
  STRYKER_AGE_DAYS=$(( ( $(date +%s) - $(stat -c %Y "$STRYKER_JSON" 2>/dev/null || stat -f %m "$STRYKER_JSON" 2>/dev/null || echo 0) ) / 86400 ))
  MUT_SCORE=$(node scripts/stryker-mutation-score.mjs "$STRYKER_JSON" 2>/dev/null || echo "-1")
  GRADE=$(node scripts/grade-mutation-score.mjs "$MUT_SCORE" "$STRYKER_AGE_DAYS" 2>/dev/null || echo "hybrid-low")
  case "$GRADE" in
    pass-auto)    pass AUTO "Stryker mutation score: ${MUT_SCORE}% (≥80% threshold)" ;;
    hybrid-low)   hybrid_red "Stryker mutation score: ${MUT_SCORE}% (target ≥80% for healthy law-test pyramid)" ;;
    hybrid-stale) hybrid_red "Stryker mutation score: ${MUT_SCORE}% (artifact ${STRYKER_AGE_DAYS}d old — refresh nightly)" ;;
    auto-fail)    auto_fail "Stryker mutation score: ${MUT_SCORE}% (target ≥60% to ship; tests don't kill mutants)" ;;
    *)            hybrid_red "Unexpected grade from grade-mutation-score: ${GRADE}" ;;
  esac
else
  hybrid_red "Stryker mutation report missing (${STRYKER_JSON}) — run \`pnpm stryker run\` or fetch the nightly artifact"
fi

# Dep-cruiser violations are AUTO — boundaries are mechanically enforced.
if pnpm deps:check > /dev/null 2>&1; then
  pass AUTO "Dep boundaries: 0 violations"
else
  auto_fail "Dep boundaries: violations — run pnpm deps:check for details"
fi

judgement "Code coverage: enforced by CI ratchet — run pnpm test:coverage:ci for report"

# ── L4: Supervisor → Monitor → Divergence ────────────────────────────────────
echo ""
echo "L4  Supervisor → Monitor → Divergence"

pending JUDGEMENT "Signal coverage, divergence rate, resolution time" "production event store traffic"

# ── L5: Capability Proposal → Promotion ──────────────────────────────────────
echo ""
echo "L5  Capability Proposal → Promotion"

# Count ProposalSubmitted and Promoted events in the SQLite event store (if available).
# Falls back to info when the DB doesn't exist yet (test/CI environment).
DB_PATH="packages/host/data/events.db"
if command -v sqlite3 >/dev/null 2>&1 && [ -f "$DB_PATH" ]; then
  PROPOSED=$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM events WHERE kind='ProposalSubmitted';" 2>/dev/null || echo 0)
  PROMOTED=$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM events WHERE kind='Promoted';" 2>/dev/null || echo 0)
  if [ "$PROPOSED" -eq 0 ]; then
    info "L5 active (Phase 4 complete) — 0 proposals in event store yet"
  else
    PROMO_PCT=$(( PROMOTED * 100 / PROPOSED ))
    pass AUTO "L5: ${PROMOTED}/${PROPOSED} proposals promoted (${PROMO_PCT}% acceptance)"
  fi

  # ── S4/S5 working-method improvement loops ──────────────────────────────
  CUTOFF_24H=$(date -d '24 hours ago' '+%Y-%m-%dT%H:%M:%S' 2>/dev/null || date -v-24H '+%Y-%m-%dT%H:%M:%S' 2>/dev/null || echo "")
  if [ -n "$CUTOFF_24H" ]; then
    for ACTOR in georges alfred claude; do
      ACTIVE=$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM events WHERE kind='WorkingMethodEditProposed' AND actor='${ACTOR}' AND json_extract(payload,'$.status') IS NULL;" 2>/dev/null || echo 0)
      APPROVED=$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM events WHERE kind='AgentMdAmended' AND actor='${ACTOR}' AND occurredAt > '${CUTOFF_24H}';" 2>/dev/null || echo 0)
      PROPOSED_24H=$(sqlite3 "$DB_PATH" "SELECT COUNT(*) FROM events WHERE kind='WorkingMethodEditProposed' AND actor='${ACTOR}' AND occurredAt > '${CUTOFF_24H}';" 2>/dev/null || echo 0)
      judgement "L5  ${ACTOR}:active=${ACTIVE}  proposals_24h=${PROPOSED_24H}  approved_24h=${APPROVED}"
    done
  else
    info "L5  per-actor breakdown: date arithmetic unavailable in this env"
  fi
else
  info "L5 active (Phase 4 complete) — event store not available in this env"
fi

# ── L6: Session Context → Orientation ────────────────────────────────────────
echo ""
echo "L6  Session Context → Orientation"

PAIN_TOP=$(echo "$SUMMARY" | grep '^PAIN:' | sed -E 's/^PAIN: [0-9]+ open — top: //' | head -1)
if [ -n "$PAIN_TOP" ]; then
  pass JUDGEMENT "Top PAIN surfaceable: '${PAIN_TOP}'"
else
  info "PAIN: 0 open items — inter-phase healthy state (session hook prompts /hunt)"
fi

TODO_LABEL=$(echo "$SUMMARY" | grep '^TODO:' | sed 's/^TODO: //' | cut -c1-60)
if [ -n "$TODO_LABEL" ]; then
  pass JUDGEMENT "Next TODO/in-progress: '${TODO_LABEL}'"
else
  info "TODO: no todo/in-progress — inter-phase healthy state (open next phase to proceed)"
fi

pending JUDGEMENT "Priming token cost per session" "session token instrumentation"

# ── Summary ───────────────────────────────────────────────────────────────────
echo ""
echo "──────────────────────────────────────────────────"
if [ "$AUTO_FAIL" -eq 1 ]; then
  echo "  RESULT  ❌  AUTO red — pre-push fails. Fix the AUTO signals above."
  exit 1
elif [ "$HYBRID_RED" -eq 1 ]; then
  echo "  RESULT  ⚠   HYBRID/JUDGEMENT signals — review; pre-push continues."
  exit 0
else
  echo "  RESULT  ✅  All green"
  exit 0
fi
