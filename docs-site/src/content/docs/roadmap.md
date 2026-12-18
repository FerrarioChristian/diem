---
title: AI Roadmap
description: Diem's four-layer intelligence architecture combining statistical models, calibrated Decision Models, selective System 2 LLMs, and MCP client integration.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem's AI architecture follows one core principle: **right-sizing the intelligence layer**. Instead of sending every simple calculation or classification to a slow generative reasoning LLM, Diem combines deterministic statistics, calibrated single-pass Decision Models, selective System 2 LLMs, and an open **Model Context Protocol (MCP)** interface.

<Callout variant="tip" title="Phase 1 Already Shipped">
	The <strong>TimeTrack MCP Server</strong> (<code>stdio</code> + Streamable HTTP), scoped Personal Access Tokens, and the isolated <code>eval/</code> LLM harness are already live. See the <a href="/docs/mcp-server">MCP Server &amp; Eval Harness</a> guide for setup instructions.
</Callout>

## Four-Layer Intelligence Roadmap

### Layer A — Statistical & Algorithmic Models (Zero-LLM)

Fast, zero-cost, privacy-preserving computations directly over your PostgreSQL history:

1. **Duration Calibration & Estimation Bias Correction**: Compare `estimatedMinutes` against actual `activity_sessions` durations per Activity and Focus Level to display calibrated hints (e.g. *“Estimated 45m · Historically ~62m (+38%)”*).
2. **Adaptive Daily Capacity & Burnout Guard**: Dynamically adjust recommended `Deep Focus` caps and free-buffer targets on `/tomorrow` using rolling 5–7 day `sleep_logs` debt and cumulative `HIGH` focus hours.
3. **Local Backlog Scorer**: Rank `Todo Backlog` candidates by age, urgency, focus level, and historical completion rate by time-of-day without any external API call.

### Layer B — Decision Models (System 1: Calibrated Single-Pass Evaluation)

Non-generative evaluators (such as `gemini-decision-1` via the Gemini Decisions API) that produce calibrated probabilities across `Yes/No`, `Choice`, and `Score` questions in a single forward pass with zero output token generation:

1. **Batch Triage for `/tomorrow`**: Score all backlog and unfinished items in one pass (*Should this be scheduled tomorrow?*, *Capacity fit 1–10*, *Best time slot?*), surfacing calibrated confidence tiers (`P(Yes) > 0.85` → Recommended).
2. **Closed-Set Auto-Classification**: While typing a Todo or Event title, select the best Activity strictly from existing UUIDs (zero hallucinated names), plus Focus Level, duration bucket, and `#context` tags.
3. **Tomorrow Plan Sanity Check**: Rubric-scored workload realism and per-block slip-risk badges triggered only at high confidence (`> 0.80`).
4. **Confidence-Gated Intent Router (`System 1 → System 2`)**: Route natural-language `Mod+K` inputs directly when intent confidence exceeds `0.90`, escalating ambiguous or multi-constraint requests to a System 2 LLM.

### Layer C — Generative LLMs & Tool Calling (System 2)

Invoked selectively where open-ended language parsing, multi-constraint planning, or analytical synthesis adds clear value:

1. **Natural Language Quick Capture**: Parse messy brain dumps (*“Tomorrow dentist at 16:00 for 40m, then 1h30 on Diem Core before dinner”*) into Zod-validated `Activity Block`, `Activity Todo`, and `Event` preview cards before saving.
2. **AI Day Architect (`/tomorrow`)**: Propose a full conflict-free schedule diff balancing focus mix and pulling upcoming routines via an explicit **Preview → Approve / Reject → Atomic Apply** human-in-the-loop workflow.
3. **Retrospective Coach (`/stats`)**: Answer open-ended questions (*“When is my Deep Focus peak?”*, *“Why did I miss my weekly goal?”*) using read-only aggregation tools over sessions, goals, and sleep logs.

### Layer D — External MCP Client & Continuous Eval Loop

- **Diem as an MCP Client**: Connect external MCP servers (GitHub PRs/issues, Google Calendar) to ingest draft `Activity Todo` and `Event` candidates into `/tomorrow`'s Planning Inbox.
- **Acceptance-Rate Telemetry**: Record user approvals, edits, and dismissals of AI suggestions to expand the evaluation dataset and continuously improve calibration accuracy.

## Execution Priority Matrix

| Phase | Initiative | Layer | Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | TimeTrack MCP Server (`stdio` + HTTP) &amp; Eval Harness | MCP | **Shipped** |
| **Phase 2** | Duration Calibration Hint | Algorithmic (Layer A) | Next |
| **Phase 3** | Decision Model Backlog Triage &amp; Auto-Classify | Decision Model (Layer B) | Planned |
| **Phase 4** | Confidence-Gated Quick Capture (`Mod+K`) | Hybrid (Layer B + C) | Planned |
| **Phase 5** | AI Day Architect + Acceptance Evals | System 2 + Evals (Layer C + D) | Planned |
| **Phase 6** | Retrospective Coach &amp; External MCP Client | System 2 + MCP | Planned |
