# TimeTrack v2 — AI, Decision Models & MCP Roadmap

This document recaps the AI/ML and agentic integration ideas brainstormed for **TimeTrack v2**, organized by architectural layer and prioritized into an incremental execution roadmap.

The core design principle is **right-sizing the intelligence layer**: avoid using a slow, generative reasoning LLM for everything. Instead, combine **statistical/algorithmic models**, **Decision Models** (single-pass calibrated classifiers/evaluators), **System 2 LLMs** (structured reasoning & tool calling), and **MCP** (interoperability with external clients and tools).

---

## 1. Layer Overview

### Layer A — Statistical & Algorithmic Models (Zero-LLM, Deterministic / Classical ML)

Fast, zero-cost, privacy-preserving computations over TimeTrack's existing historical logs (`activity_sessions`, `routine_completions`, `activity_todos`, `sleep_logs`, `goals`).

1. **Duration Calibration & Estimation Bias Correction**
   - **Goal**: Compare `estimatedMinutes` against actual tracked durations (`activity_sessions` / `actualDurationSeconds`) per Activity and `focusLevel`.
   - **Output**: Display a calibrated hint when creating or reviewing items (e.g., _"Estimated 45m · Historically ~62m (+38%)"_).
   - **Technique**: Weighted moving average or simple linear regression on recent completed sessions.

2. **Adaptive Daily Capacity & Burnout Guard**
   - **Goal**: Replace static `Balanced` / `Heavy day` thresholds on `/tomorrow` with dynamic capacity adjustments.
   - **Output**: Adjust recommended `Deep Focus` cap and free buffer target based on the last 5–7 days of `sleep_logs` (sleep debt) and cumulative `HIGH` focus hours.
   - **Technique**: Rolling z-score / simple time-series anomaly detection.

3. **Heuristic / Learning-to-Rank Backlog Scorer**
   - **Goal**: Rank `Todo Backlog` items in `/tomorrow` without any external API call.
   - **Output**: Highlight top candidates using todo age, urgency, `focusLevel`, and historical completion rate by time-of-day.

---

### Layer B — Decision Models (System 1: Single-Pass Calibrated Evaluation)

Specialized non-generative models (e.g., **Gemini Decision 2** / `gemini-decision-2` via `@google/genai` Decisions API) that evaluate shared multimodal/structured context in a single forward pass with **zero output token generation** and **calibrated probabilities** across three native question types: `noul` (Yes/No), `choice` (closed options), and `score` (ordered rubric). See [docs/ai-integration.md](ai-integration.md) for the implemented Port & Adapter architecture and [docs/mcp-eval.md](mcp-eval.md) for benchmark methodology.

1. **Batch Triage & Scoring for `/tomorrow` (`Todo Backlog` + `Unfinished Today`)**
   - **Context**: Tomorrow's projected schedule, routines, `wakeTime`–`bedTime`, recent `sleep_logs`, and all open backlog/unfinished items.
   - **Batch Questions (1 pass)**:
     - `Yes/No`: _"Should this item be scheduled for tomorrow?"_
     - `Score (1–10)`: _"How well does this fit tomorrow's remaining capacity and energy?"_
     - `Choice`: _"Best time slot?"_ (`MORNING`, `AFTERNOON`, `EVENING`, `FLEXIBLE`).
   - **Why Decision Model**: Calibrated confidence thresholds (`P(Yes) > 0.85` → "Recommended", `0.55–0.85` → "Optional") with no malformed JSON and low latency.

2. **Closed-Set Auto-Classification in Creation Dialogs**
   - **Goal**: While typing a Todo or Event title, auto-suggest:
     - `Choice`: Best matching **Activity** (strictly from the user's existing Activity UUIDs — zero hallucinated names).
     - `Choice`: **Focus Level** (`LOW`, `MEDIUM`, `HIGH`).
     - `Choice`: **Duration bucket** (`15m`, `30m`, `45m`, `60m`, `90m`, `120m`).
     - `Yes/No` (per Context Tag): _"Apply `#deep` / `#outside` / ...?"_

3. **Tomorrow Plan "Sanity Check" Rubric**
   - **Goal**: Evaluate the built `/tomorrow` schedule against recent sleep and completion history using a structured rubric (`Score` for workload realism, `Score` for focus distribution, `Yes/No` per scheduled block for slip/skip risk).
   - **UI**: Surface subtle warning badges only on high-confidence risks (e.g., `confidence > 0.80`).

4. **Confidence-Gated Intent Router (`System 1` → `System 2` Escalation)**
   - **Goal**: Route natural-language commands (e.g., from `Cmd+K`) via `Choice` over supported intents (`START_TIMER`, `ADD_BLOCK`, `ADD_TODO`, `ADD_EVENT`, `RESCHEDULE`, `NEEDS_REASONING`) plus `Yes/No` ambiguity check.
   - **Rule**: High confidence (`> 0.90`) on a direct action executes immediately; low confidence or `NEEDS_REASONING` escalates to a System 2 LLM.

---

### Layer C — Generative LLMs & Tool Calling (System 2: Reasoning & Natural Language)

Used selectively when open-ended language understanding, multi-constraint planning, or narrative synthesis is genuinely needed.

1. **Natural Language Quick Capture ("Brain Dump → Entities")**
   - **Goal**: Parse messy text like _"Tomorrow dentist at 16:00 for 40m, then 1h30 on TimeTrack before dinner"_ into structured `Activity Block`, `Activity Todo`, and `Event` drafts.
   - **Tech**: Zod-validated Structured Outputs + Activity catalog resolution, rendered as editable preview cards before saving.

2. **AI Day Architect in `/tomorrow` (Plan-and-Execute + Human-in-the-Loop)**
   - **Goal**: Propose a full tomorrow plan diff (triaging `Unfinished Today`, pulling `Upcoming Routines`, placing blocks into conflict-free slots, balancing `Focus mix`).
   - **Tech**: Explicit **Preview → Approve / Reject → Atomic Apply** workflow (never mutating the database silently).

3. **Retrospective Coach in `/stats` (Tool-Augmented Analytics)**
   - **Goal**: Answer open questions (_"Why did I miss my Portfolio goal this week?"_, _"When is my Deep Focus peak?"_) using read-only aggregation tools over `activity_sessions`, `goals`, and `sleep_logs`.

---

### Layer D — MCP (Model Context Protocol) & Production Patterns

1. **TimeTrack MCP Server**
   - Expose TimeTrack services (`today.service.ts`, `tomorrow.service.ts`, `timer.service.ts`, `todo.service.ts`) via `@modelcontextprotocol/sdk` so external clients (Antigravity, Claude Desktop, Cursor, CLI) can interact with TimeTrack directly:
     - **Tools**: `get_today_agenda`, `start_activity_timer`, `stop_active_timer`, `plan_tomorrow_item`, `reschedule_item`, `log_manual_session`.
     - **Resources**: `timetrack://today/budget`, `timetrack://tomorrow/plan`, `timetrack://backlog`.
     - **Prompts**: Reusable templates like `evening-planning` and `morning-briefing`.
   - **Optional Extension — MCP Apps**: Return interactive UI widgets directly inside supporting MCP chat hosts.

2. **TimeTrack as MCP Client**
   - Connect external MCP servers (e.g., GitHub, Google Calendar) to pull open PRs/issues or external calendar events into `/tomorrow` as draft `Activity Todo` or `Event` candidates.

3. **Feedback Loop & Evals**
   - Log user acceptance, edits, and dismissals of AI suggestions (duration hints, Decision Model recommendations, System 2 plans) to build a real evaluation dataset and measure accuracy over time.

---

## 2. Recommended Execution Order (Priority Roadmap)

| Phase       | Initiative                                    | Layer                       | Status      | Notes / Reference                                                                                                                                                      |
| :---------- | :-------------------------------------------- | :-------------------------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 1** | **TimeTrack MCP Server**                      | MCP                         | Implemented | Streamable HTTP + stdio (`mcp/`), scoped PATs, and isolated eval harness ([docs/mcp-eval.md](mcp-eval.md)).                                                            |
| **Phase 2** | **In-App AI PoC + System 1 Form Assist**      | Hybrid (Layer B + C + MCP)  | Implemented | `Cmd+K` → `AiAssistantSheet`, encrypted BYOK settings, and Form Assist on Activities & Routines ([docs/ai-integration.md](ai-integration.md)).                         |
| **Phase 3** | **Confidence-Gated `Cmd+K` Router**           | Hybrid (Layer B + C)        | Implemented | Routes direct `start_timer` / `stop_timer` commands via `gemini-decision-2` (~200 ms) into native `timerFlow` and escalates complex/ambiguous prompts to System 2 LLM. |
| **Phase 4** | **Duration Calibration Hint**                 | Algorithmic (Layer A)       | Planned     | Zero API cost, pure historical data from `activity_sessions` to improve `/tomorrow` budget accuracy.                                                                   |
| **Phase 5** | **AI Day Architect & Backlog Triage**         | Decision + System 2 (B + C) | Planned     | Batch `/tomorrow` triage + Human-in-the-Loop plan diff (`Preview → Approve / Reject → Atomic Apply`).                                                                  |
| **Phase 6** | **Retrospective Coach & External MCP Client** | System 2 + MCP              | Planned     | Tool-augmented Q&A on `/stats` and external GitHub/Calendar ingestion.                                                                                                 |
