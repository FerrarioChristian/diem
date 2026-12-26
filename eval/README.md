# TimeTrack MCP Eval Harness

Micro-harness isolata per testare, confrontare e valutare modelli locali (`llama-server`, `llama-swap`, Ollama, LM Studio) o API cloud (es. Gemini OpenAI-compatible) sul server MCP di TimeTrack.

## Architettura isolata (zero interferenze con il dev)

- **Database dedicato in RAM (`tmpfs`)**: container `timetrack-eval-db` su porta `127.0.0.1:5439` (`timetrack_eval`). Non tocca mai il tuo Postgres dev.
- **MCP HTTP dedicato**: istanza separata di `mcp/http.ts` su `127.0.0.1:3002/mcp` puntata a `timetrack_eval`.
- **Dipendenze isolate**: `eval/package.json` è separato dal `package.json` di TimeTrack.
- **Safety guard**: `eval/src/env-file.ts` (`assertSafeEvalDbUrl`) rifiuta di resettare o avviare il server MCP su database il cui nome non termini con `_eval` o su host non loopback (salvo `EVAL_ALLOW_REMOTE_DB=1`).

---

## Comandi rapidi (esegui da `cd eval`)

### 1. Avvia Postgres di eval e inizializza DB + token `@demo`

```bash
cd eval
bun run db:up
bun run db:reset
```

`db:reset` applica le migrazioni Drizzle, esegue il seed `@demo` e genera automaticamente 3 token con scope diversi (`EVAL_TOKEN_READ`, `EVAL_TOKEN_TIMER`, `EVAL_TOKEN_FULL`) dentro `eval/.env.eval`.

Poi imposta in `eval/.env.eval` l'URL e il modello del tuo server Windows:

```env
LLM_BASE_URL="http://192.168.x.x:8080/v1"
LLM_MODEL="qwen3-8b"
```

### 2. Avvia il server MCP HTTP di eval (terminale dedicato)

```bash
cd eval
bun run mcp:start
```

Rimane in ascolto su `http://127.0.0.1:3002/mcp` (e `GET /health`).

### 3. Lancia la suite di eval (matrice Modelli × Profili × Casi)

```bash
cd eval

# Default: confronta i profili full-concise vs full-strict sul modello in .env.eval
bun run eval

# Confronta tutti i profili (read-concise, timer-concise, full-concise, full-strict)
bun run eval -- --profiles all

# Confronta più modelli in sequenza (se usi llama-swap o Ollama)
bun run eval -- --models qwen3-8b,qwen3-4b,qwen3-1.7b --profiles full-concise,full-strict

# Filtra per tag (read, timer, plan, safety) o singoli casi
bun run eval -- --tag timer,safety
bun run eval -- --cases timer-start-activity,plan-tomorrow-work-target
```

Al termine stampa una tabella a terminale e salva in `eval/results/` (gitignored):

- `<timestamp>.json` — tutti i dati grezzi e le tracce.

Per esplorare e confrontare le run usa la dashboard multi-run (`bun run viewer` → `http://127.0.0.1:4173`), oppure rigenera un report HTML standalone dall'ultimo JSON con `bun run report`.

### 4. Chat interattiva da terminale (per debug manuale)

```bash
cd eval
bun run chat -- --profile timer-concise --model qwen3-8b
```

### 5. Spegnere il DB di eval

```bash
cd eval
bun run db:down
```
