---
title: AI Roadmap
description: Diem's four-layer intelligence architecture combining statistical duration calibration, calibrated Decision Models, selective System 2 LLMs, and MCP client integration.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem's AI architecture follows one core principle: **right-sizing the intelligence layer**. Instead of sending every simple calculation or classification to a slow generative reasoning LLM, Diem combines deterministic statistics, calibrated single-pass Decision Models, selective System 2 LLMs, and an open **Model Context Protocol (MCP)** interface.

<Callout variant="tip" title="Phases 1–3 Are Live">
	The hardened <strong>MCP Server</strong> (14 tools, Docker <code>--profile mcp</code>), <strong>Multi-Runner Eval Lab</strong>, <strong>90-day Duration Calibration</strong>, <strong>System 1 Form Assist &amp; <code>Mod+K</code> Intent Router</strong>, <strong>System 2 In-App AI Assistant</strong>, and <strong>W3C OTLP Observability</strong> are all shipped. See <a href="/docs/ai-assistant">AI Assistant &amp; Form Assist</a> and <a href="/docs/mcp-server">MCP Server &amp; Eval Harness</a>.
</Callout>

## Four-Layer Intelligence Roadmap

### Layer A — Statistical &amp; Algorithmic Models (Zero-LLM)

Fast, zero-cost, privacy-preserving computations directly over your PostgreSQL history:

1. **Duration Calibration &amp; Estimation Bias Correction *(Shipped)***: Compares `estimatedMinutes` against 90-day historical session and routine averages (filtering `< 60s` clicks and `> 12h` outliers) across Activities, Routines, and `PlanItemDialog` with 1-click estimate updates.
2. **Adaptive Daily Capacity &amp; Burnout Guard**: Dynamically adjust recommended `Deep Focus` caps and free-buffer targets on `/tomorrow` using rolling 5–7 day `sleep_logs` debt and cumulative `HIGH` focus hours.
3. **Local Backlog Scorer**: Rank `Todo Backlog` candidates by age, priority, deadline urgency, focus level, and historical completion rate by time-of-day without any external API call.

### Layer B — Decision Models (System 1: Calibrated Single-Pass Evaluation)

Non-generative evaluators (such as `gemini-decision-2` via the Gemini Decisions API) that produce calibrated probabilities across `Yes/No`, `Choice`, and `Score` questions in a single forward pass with zero output token generation:

1. **Form Assist Auto-Classification *(Shipped)***: On-demand **Suggest fields** button in New Activity and New Routine dialogs predicting real category UUIDs (`choice`), Focus Level (`score`), and estimated duration (`score`) in ~150–350 ms.
2. **Confidence-Gated Intent Router (`System 1 → System 2`) *(Shipped)***: Routes natural-language `Mod+K` commands (`start_timer`, `stop_timer`) directly through native UI flows when calibrated confidence exceeds `0.75` and ambiguity stays below `0.55`, failing open to System 2 with 1-click recovery.
3. **Batch Triage for `/tomorrow`**: Score all backlog and unfinished items in one pass (*Should this be scheduled tomorrow?*, *Capacity fit 1–10*, *Best time slot?*), surfacing calibrated confidence tiers (`P(Yes) > 0.85` → Recommended).
4. **Tomorrow Plan Sanity Check**: Rubric-scored workload realism and per-block slip-risk badges triggered only at high confidence (`> 0.80`).

### Layer C — Generative LLMs &amp; Tool Calling (System 2)

Invoked selectively where open-ended language parsing, multi-constraint planning, or analytical synthesis adds clear value:

1. **In-App AI Assistant (`Mod+K` → Sheet over HTTP MCP) &amp; W3C OTLP Tracing *(Shipped)***: Streaming tool-calling assistant connected to Diem's 14-tool HTTP MCP server with encrypted BYOK / local `llama.cpp` support, live UI refresh on mutations, and Arize Phoenix / OTLP trace export.
2. **Natural Language Quick Capture**: Parse messy brain dumps (*“Tomorrow dentist at 16:00 for 40m, then 1h30 on Diem Core before dinner”*) into Zod-validated `Activity Block`, `Activity Todo`, and `Event` preview cards before saving.
3. **AI Day Architect (`/tomorrow`)**: Propose a full conflict-free schedule diff balancing focus mix and pulling upcoming routines via an explicit **Preview → Approve / Reject → Atomic Apply** human-in-the-loop workflow.
4. **Retrospective Coach (`/stats`)**: Answer open-ended questions (*“When is my Deep Focus peak?”*, *“Why did I miss my weekly goal?”*) using read-only aggregation tools over sessions, focus quality, goals, and sleep logs.

### Layer D — External MCP Client &amp; Continuous Eval Loop

- **Diem as an MCP Client**: Connect external MCP servers (GitHub PRs/issues, Google Calendar) to ingest draft `Activity Todo` and `Event` candidates into `/tomorrow`'s Planning Inbox.
- **Acceptance-Rate Telemetry**: Record user approvals, edits, and dismissals of AI suggestions to expand the evaluation dataset and continuously improve calibration accuracy.

## Execution Priority Matrix

| Phase | Initiative | Layer | Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | Hardened MCP Server (14 tools, `stdio` + HTTP, Docker `--profile mcp`) &amp; Multi-Runner Eval Lab | MCP + Evals | **Shipped** |
| **Phase 2** | In-App AI Assistant (`Mod+K` + Sheet) &amp; Form Assist (`gemini-decision-2`) with Encrypted BYOK DB | System 1 + System 2 | **Shipped** |
| **Phase 3** | `Mod+K` Confidence-Gated Intent Router, W3C OTLP Tracing &amp; 90-Day Duration Calibration | Layer A + B + Telemetry | **Shipped** |
| **Phase 4** | Decision Model Backlog Triage &amp; Plan Sanity Check | Decision Model (Layer B) | Next |
| **Phase 5** | AI Day Architect &amp; Natural Language Quick Capture + Acceptance Evals | System 2 + Evals (Layer C + D) | Planned |
| **Phase 6** | Retrospective Coach &amp; External MCP Client | System 2 + MCP | Planned |
