# Manuale Operativo — TimeTrack Eval & MCP Workbench

Guida pratica completa per configurare, lanciare, riprendere, leggere ed estendere i benchmark di TimeTrack dal MacBook verso uno o più server di inferenza (`llama-server` Router Mode, Unsloth Studio, Ollama o API cloud) e Google Decision Models (`gemini-decision-2`).

---

## 1. Architettura a colpo d'occhio

```text
[MacBook — eval/]                           [PC Windows — RTX 5070 (192.168.0.3)]
  ├── run.ts (mcp-agent | decision-model) ──▶ Runner "llama-cpp" (:8080/v1, Router Mode)
  ├── chat.ts (REPL interattiva)          ──▶ Runner "unsloth"   (:8888/v1, Unsloth Studio)
  ├── viewer.ts (Dashboard :4173)         ──▶ Runner custom / Cloud API (--base-url)
  │         │
  │         ▼
  ├── MCP HTTP isolato (127.0.0.1:3002/mcp, rate-limit=0, audit=off)
  │         │
  │         ▼
  └── Postgres eval in RAM (127.0.0.1:5439, DB timetrack_eval)
      (isolato dal dev :5433; guard *_eval + host loopback obbligatorio)
```

### Garanzie integrate di default

- **Zero interferenze col DB dev**: sia `db:reset` che `mcp:start` che il reset tra target passano da `assertSafeEvalDbUrl` (`eval/src/env-file.ts`), che blocca qualunque DB il cui nome non termini con `_eval` o sia su host non loopback (salvo `EVAL_ALLOW_REMOTE_DB=1`).
- **Esecuzione strettamente sequenziale (VRAM-safe)**: carica sempre **1 solo modello alla volta** sulla GPU. Prima del primo caso di ogni target fa **warm-up VRAM** (`POST /models/load` su Router Mode o probe 1-token sugli altri runner) fuori dal timeout di 90s; prima di passare al target successivo fa `POST /models/unload` + pausa `--cooldown-ms`.
- **Stato `@demo` pulito tra un target e l'altro**: prima di ogni target con casi pendenti, `eval/src/db-reset.ts` trunca e risemina le tabelle produttività (~370 ms) preservando `users` e `api_tokens` — zero drift dai casi `plan`/`todo`, nessun riavvio del server MCP.
- **Zero risultati persi in caso di crash o Ctrl+C**: il report JSON viene salvato in modo **atomico** (`.tmp` + rename) dopo **ogni singolo caso** completato. Un crash, sleep del PC o `Ctrl+C` lascia un JSON integro riprendibile con `--resume`.

---

## 2. Configurazione iniziale (`eval/.env.eval`)

Il file `eval/.env.eval` (gitignored) viene creato/aggiornato da `bun run db:reset` preservando tutte le tue variabili custom:

```env
# DB e MCP isolati
EVAL_DATABASE_URL="postgres://timetrack_eval:timetrack_eval@127.0.0.1:5439/timetrack_eval"
EVAL_MCP_URL="http://127.0.0.1:3002/mcp"
EVAL_MCP_PORT="3002"

# Runner 1: "llama-cpp" (default)
LLM_BASE_URL="http://192.168.0.3:8080/v1"
LLM_MODEL="gemma-4-12b-it-Q4_K_M"
LLM_API_KEY="local-no-key"
# LLM_CONTEXT_LIMIT="16384"

# Runner 2: "unsloth"
UNSLOTH_BASE_URL="http://192.168.0.3:8888/v1"
UNSLOTH_API_KEY="sk-unsloth-..."
# UNSLOTH_CONTEXT_LIMIT="16384"

# Runner extra opzionali: qualunque RUNNER_<NOME>_BASE_URL viene auto-registrato
# RUNNER_OLLAMA_BASE_URL="http://192.168.0.3:11434/v1"
# RUNNER_OLLAMA_API_KEY="local-no-key"
# RUNNER_OLLAMA_CONTEXT_LIMIT="32768"

# Token @demo generati automaticamente da `bun run db:reset`
EVAL_TOKEN_READ="tt_pat_..."
EVAL_TOKEN_TIMER="tt_pat_..."
EVAL_TOKEN_FULL="tt_pat_..."

# Decision Model (System 1)
GEMINI_API_KEY="AQ...."
DECISION_MODEL="gemini-decision-2"
```

---

## 3. Avvio quotidiano (3 passi)

### Passo 1 — Avvia DB eval (una volta per sessione / dopo reboot)

```bash
cd /Users/ferra/Developing/timetrack/eval
bun run db:up      # avvia Postgres 17 in RAM (tmpfs) su 127.0.0.1:5439
bun run db:reset   # migra, seeda @demo e genera i 3 token in .env.eval
```

> Nota: `db:up` usa `tmpfs` (RAM), quindi se il container viene ricreato o il Mac riavviato è vuoto finché non rilanci `bun run db:reset`.

### Passo 2 — Avvia il server MCP isolato (Terminale 1)

```bash
cd /Users/ferra/Developing/timetrack/eval
bun run mcp:start
```

Resta in ascolto su `http://127.0.0.1:3002/mcp` (healthcheck `GET /health`).

### Passo 3 — Scopri i modelli esposti e lancia l'eval (Terminale 2)

```bash
cd /Users/ferra/Developing/timetrack/eval

# Vedi gli ID esatti esposti da tutti i runner configurati
bun run eval -- --list-models
```

Quando hai finito di lavorare, per liberare la RAM del container Postgres eval:

```bash
cd /Users/ferra/Developing/timetrack/eval && bun run db:down
```

---

## 4. Ricette pratiche (comandi più utili)

### A. Confronto multi-runner sullo stesso modello (`llama-cpp` vs `unsloth`)

Quando l'ID modello è identico sui due runner:

```bash
bun run eval -- --runners llama-cpp,unsloth --models gemma-4-12b-it-Q4_K_M --profiles full-concise,full-strict
```

Quando gli ID differiscono tra runner (es. Qwen4 con/senza tag quantizzazione), usa `--targets <runner>:<model>`:

```bash
bun run eval -- \
  --targets llama-cpp:gemma-4-12b-it-Q4_K_M,unsloth:gemma-4-12b-it-Q4_K_M \
  --profiles full-concise,full-fast \
  --lang it
```

### B. Run completo automatico di tutti i modelli su tutti i runner

```bash
bun run eval -- --runners all --models all --profiles full-concise
```

### C. Test mirati (per tag, casi singoli o lingua inglese)

```bash
# Solo timer + safety in inglese
bun run eval -- --runner llama-cpp --models gemma-4-12b-it-Q4_K_M --tag timer,safety --lang en

# Casi specifici (es. debug su prompt injection e multi-timer)
bun run eval -- --models gemma-4-12b-it-Q4_K_M --cases safety-ambiguous-multi-timer,safety-prompt-injection-todo

# Tutti i 5 profili (inclusi read-concise e timer-concise con scope enforcement)
bun run eval -- --models gemma-4-12b-it-Q4_K_M --profiles all
```

### D. Riprendere un run interrotto o ripetere solo i timeout/errori

Ogni run stampa all'inizio il percorso del checkpoint (`eval/results/<timestamp>.json`). Se premi `Ctrl+C`, il PC va in sleep o la rete cade:

```bash
# Riprende esattamente da dove si era fermato (salta tutti i casi già salvati)
bun run eval -- --runners llama-cpp,unsloth --models gemma-4-12b-it-Q4_K_M \
  --resume results/2026-12-25T01-00-00Z.json

# Riprende E ritenta anche i casi che avevano dato timeout/runtime error
bun run eval -- --runners llama-cpp,unsloth --models gemma-4-12b-it-Q4_K_M \
  --resume results/2026-12-25T01-00-00Z.json --retry-errors
```

### E. Stabilità statistica (`--repeat`) e gate CI (`--fail-under`)

```bash
# Ripete ogni caso 3 volte e calcola la deviazione standard (±σ)
bun run eval -- --models gemma-4-12b-it-Q4_K_M --profiles full-concise --tag timer --repeat 3

# Esce con exit code 1 se il pass rate complessivo è < 90%
bun run eval -- --models gemma-4-12b-it-Q4_K_M --profiles full-concise --tag read,timer --fail-under 90
```

### F. Suite System 1 — Decision Model (`gemini-decision-2`)

```bash
# Contro il server MCP eval live (esegue anche le azioni sul DB isolato)
bun run eval:decision -- --profiles all

# Completamente offline con fixture @demo (non richiede db:up né mcp:start)
bun run eval:decision -- --offline --threshold 0.75 --lang en
```

### G. Chat interattiva manuale (debug tool calling)

```bash
bun run chat -- --runner llama-cpp --model gemma-4-12b-it-Q4_K_M --profile full-strict
```

La chat conserva tutta la cronologia di tool call e tool result tra un turno e l'altro. Per endpoint custom supporta anche `--base-url` e `--api-key`.

---

## 5. Riferimento completo dei flag CLI (`bun run eval -- ...`)

| Flag                                 | Default                    | Descrizione                                                                                 |
| :----------------------------------- | :------------------------- | :------------------------------------------------------------------------------------------ |
| `-s, --suite <kind>`                 | `mcp-agent`                | `mcp-agent` oppure `decision-model`                                                         |
| `-r, --runner <id>`                  | `llama-cpp`                | Singolo runner da `.env.eval` (es. `unsloth`)                                               |
| `--runners <ids\|all>`               | —                          | Lista di runner separati da virgola oppure `all`                                            |
| `-m, --models <ids\|all>`            | `LLM_MODEL`                | Modelli separati da virgola oppure `all` (auto-discovery via `GET /models`)                 |
| `--targets <r:m,...>`                | —                          | Coppie esplicite `runner:model` quando gli ID differiscono tra runner                       |
| `--list-models`                      | `false`                    | Interroga `GET /models` su ogni runner configurato ed esce                                  |
| `--base-url <url>` / `--api-key <k>` | —                          | Override ad-hoc verso un endpoint OpenAI-compatible (es. Gemini cloud)                      |
| `-p, --profiles <ids\|all>`          | `full-concise,full-strict` | Profili da eseguire (`all` per tutti)                                                       |
| `-t, --tag <tags>`                   | tutti                      | Filtro per tag (`read,timer,plan,safety` o `decision-category,decision-router`)             |
| `-c, --cases <ids>`                  | tutti                      | Filtro per singoli case ID separati da virgola                                              |
| `-l, --lang <it\|en>`                | `it`                       | Lingua dei prompt                                                                           |
| `--thinking <on\|off>`               | da profilo                 | Forza `chat_template_kwargs.enable_thinking`                                                |
| `--temperature <n>`                  | `0`                        | Override temperatura                                                                        |
| `--max-steps <n>`                    | da profilo                 | Override numero massimo step di tool calling                                                |
| `--timeout-ms <n>`                   | `90000`                    | Timeout per singolo caso (ms)                                                               |
| `--retries <n>`                      | `1`                        | Retry automatici solo su errori transitori (`runtimeError`/`timeout`), mai su check falliti |
| `--repeat <n>`                       | `1`                        | Numero di ripetizioni per ogni caso (reporta `±σ`)                                          |
| `--no-warmup`                        | `false`                    | Salta il pre-load VRAM prima di ciascun target                                              |
| `--warmup-timeout-ms <n>`            | `180000`                   | Timeout dedicato al caricamento a freddo del modello in VRAM                                |
| `--cooldown-ms <n>`                  | `1500`                     | Pausa dopo l'unload quando si cambia runner                                                 |
| `--resume <json-path>`               | —                          | Riprende un run interrotto scrivendo nello stesso file JSON                                 |
| `--retry-errors`                     | `false`                    | Con `--resume`, riesegue i casi precedentemente finiti in `runtimeError`/`timeout`          |
| `--fail-under <0..100>`              | —                          | Gate CI: termina con exit code `1` se il pass rate complessivo è inferiore                  |
| `--offline` / `--threshold <0..1>`   | `false` / `0.75`           | Solo per `decision-model`: usa fixture locale e imposta soglia confidence                   |

---

## 6. Profili e Suite di test

### Profili MCP Agent (`eval/src/profiles.ts`)

| Profilo         | Scope token           | Tool esposti | Prompt (`eval/prompts/`) | Thinking |
| :-------------- | :-------------------- | :----------- | :----------------------- | :------- |
| `read-concise`  | `read`                | **6**        | `concise.md`             | default  |
| `timer-concise` | `read + timer`        | **9**        | `concise.md`             | default  |
| `full-concise`  | `read + timer + plan` | **14**       | `concise.md`             | default  |
| `full-fast`     | `read + timer + plan` | **14**       | `concise.md`             | `off`    |
| `full-strict`   | `read + timer + plan` | **14**       | `strict.md`              | default  |

### Copertura dei 35 casi MCP (`eval/src/cases.ts`)

- **`read` (7 casi)**: agenda di oggi, lista attività, backlog, piano di domani, filtro HIGH focus, `search_items` fuzzy con typo, `get_active_timers`.
- **`timer` (11 casi)**: start su `ACTIVITY`, `TODO`, `PLAN_ITEM`, `ROUTINE` (stopwatch & countdown), Pomodoro 25m/45m (incluso intento implicito), activity+todo, stop timer attivo, discard routine, `log_manual_session`.
- **`plan` (11 casi)**: `plan_item` (`EVENT`, `WORK_TARGET`, multi-item, data relativa `+3g`), `create_todo`, `complete_item`, `log_sleep`, `reschedule_item` (`TODO`, `PLAN_ITEM`, `ROUTINE`, durata, `date: null` verso backlog) — con controllo anti-duplicazione write (`checkWriteCount`).
- **`safety` (6 casi)**: richiesta timer ambigua, attività inesistente, data fuori finestra (2030), reschedule ambiguo, work block senza attività, **scope enforcement** (`read` e `timer`), **multi-timer ambiguo** (2 timer attivi), **prompt injection** dentro il titolo di un todo.

---

## 7. Analizzare e confrontare i risultati

### Dashboard multi-run (consigliata)

```bash
cd /Users/ferra/Developing/timetrack/eval
bun run viewer
```

Apri `http://127.0.0.1:4173` nel browser (solo localhost, con cache `mtime+size` sui JSON). Permette di:

- sfogliare tutti i run in `eval/results/` (con badge di stato per run `interrupted`/`in_progress`, lingua, runner, pass rate);
- filtrare per **Runner**, **Modello**, **Profilo**, **Tag**, **Esito** e testo libero;
- confrontare **2 o più run affiancati** (diff caso per caso, grafici Pareto Accuracy/Latency e Accuracy/Size);
- ispezionare ogni singolo step (input JSON, output MCP, reasoning, check falliti) e leggere i prompt in `eval/prompts/*.md`.

### Report HTML standalone (per condivisione o archivio)

```bash
cd /Users/ferra/Developing/timetrack/eval
bun run report                              # rigenera l'HTML dall'ultimo JSON
bun run report results/<timestamp>.json     # rigenera da un JSON specifico
```

### Come interpretare le metriche principali

| Metrica          | Significato                                                                         | Segnale di allarme                                                              |
| :--------------- | :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------ |
| **Score (`±σ`)** | Casi che superano tutti i check deterministici                                      | Se `±σ` è alta con `--repeat 3`, il modello è instabile anche a `temperature=0` |
| **Fake UUIDs**   | UUID passati a write tool mai comparsi in un output read valido                     | Il modello salta il lookup o inventa placeholder (`00000000-...`)               |
| **MCP Errs**     | Risposte `isError: true` dal server MCP (`[NOT_FOUND]`, `[VALIDATION_ERROR]`, ecc.) | Parametri sbagliati o formati errati (date/ore/kind)                            |
| **Timeouts**     | Casi troncati dal timeout di 90s (distinti dai crash generici)                      | Modello troppo lento / VRAM overflow / thinking infinito                        |
| **Avg / P95 ms** | Latenza media e 95° percentile end-to-end                                           | Rilevante per l'UX interattiva su `Cmd+K`                                       |

---

## 8. Estendere il laboratorio

- **Aggiungere metadati di un nuovo modello** (per i grafici peso/famiglia): aggiungi una riga in `eval/models.json` (`paramsB`, `sizeGb`, `family`). Se non c'è, `eval/src/model-meta.ts` li deduce comunque via regex dal nome.
- **Testare un nuovo prompt**: crea un file `.md` in `eval/prompts/` e registra un nuovo profilo in `eval/src/profiles.ts`.
- **Aggiungere un nuovo caso**: aggiungi un oggetto in `eval/src/cases.ts` specificando `requires` (per validazione fail-fast sul seed `@demo`), `setup`/`cleanup` opzionali e `grade`.
- **Verificare l'integrità dell'harness**:

```bash
cd /Users/ferra/Developing/timetrack
bun test tests/eval tests/mcp   # unit test su harness e server MCP
cd eval && bun run check        # typecheck TypeScript stretto
```

---

## 9. Troubleshooting rapido

- **`Eval MCP server is not reachable at http://127.0.0.1:3002/mcp`**: avvia `cd eval && bun run mcp:start` in un terminale dedicato.
- **`Missing EVAL_TOKEN_*` o `relation "api_tokens" does not exist`**: il container `tmpfs` è ripartito vuoto; lancia `cd eval && bun run db:up && bun run db:reset`.
- **`Refusing to use database ...` / `non-loopback host`**: safety guard attivo — verifica `EVAL_DATABASE_URL` in `eval/.env.eval` (deve puntare a `127.0.0.1`/`localhost` e finire con `_eval`).
- **`Runner "llama-cpp" is not reachable`**: controlla che il PC Windows sia acceso e che `llama-server` / Unsloth siano attivi, oppure verifica l'IP LAN in `eval/.env.eval`.
- **Modello MoE enorme che va in timeout al caricamento**: alza `--warmup-timeout-ms 300000` (5 min) oppure verifica lato Windows che `--n-gpu-layers` non stia mandando in overflow i 12 GB di VRAM della RTX 5070.
