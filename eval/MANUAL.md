# Manuale Operativo — Laboratorio Eval MCP TimeTrack

Guida pratica personale per lanciare, interpretare ed estendere i benchmark dei modelli locali (PC Windows + RTX 5070) sul server MCP di TimeTrack dal tuo MacBook.

---

## 1. Come è fatta l'infrastruttura (a colpo d'occhio)

```text
[MacBook — eval/]                      [PC Windows — RTX 5070 (192.168.0.3)]
  ├── eval/src/run.ts (o chat.ts)  ──▶  http://192.168.0.3:8080/v1 (llama-swap)
  │         │                               ├── qwen3-8b   (Q4_K_M, ~114 tok/s)
  │         ▼                               ├── qwen3-4b   (Q6_K,   ~146 tok/s)
  ├── MCP HTTP (:3002/mcp)                  └── qwen3-1.7b (Q8_0,   ~252 tok/s)
  │         │
  │         ▼
  └── Postgres eval in RAM (:5439)
      (DB timetrack_eval, isolato dal dev su :5433)
```

- **Zero rischi per il DB dev**: tutto gira su `timetrack-eval-db` (porta `5439`, in RAM `tmpfs`). Lo script di reset controlla che il DB finisca con `_eval`, quindi non può mai toccare il tuo DB dev sulla `5433`.
- **Switch modelli automatico**: sul PC Windows gira `llama-swap` (`http://192.168.0.3:8080/ui` per vedere lo stato/VRAM da browser). Quando lanci un eval con `--models qwen3-8b,qwen3-4b,qwen3-1.7b`, `llama-swap` scarica e ricarica automaticamente ogni modello sulla 5070.

---

## 2. Flusso quotidiano in 3 comandi

### Sul PC Windows (solo se il server è spento)

```powershell
C:\llm-server\start-swap.ps1 -Background
```

Per spegnerlo a fine sessione:

```powershell
C:\llm-server\stop-server.ps1
```

### Sul MacBook — Preparazione (una volta per sessione, o quando vuoi ripulire lo stato `@demo`)

```bash
cd /Users/ferra/Developing/timetrack/eval
bun run db:up      # avvia Postgres eval in RAM sulla porta 5439
bun run db:reset   # resetta lo schema, migra, seeda @demo e rigenera i 3 token in .env.eval
```

### Sul MacBook — Terminale 1 (lascia acceso il server MCP isolato)

```bash
cd /Users/ferra/Developing/timetrack/eval
bun run mcp:start
```

Rimane in ascolto su `http://127.0.0.1:3002/mcp`.

### Sul MacBook — Terminale 2 (lancia i benchmark o la chat manuale)

```bash
cd /Users/ferra/Developing/timetrack/eval

# 1. Confronto rapido di tutti e 3 i modelli (senza thinking)
bun run eval -- --models qwen3-8b,qwen3-4b,qwen3-1.7b --profiles full-fast

# 2. Confronto sullo stesso modello: thinking OFF vs ON e prompt conciso vs strict
bun run eval -- --models qwen3-8b --profiles full-fast,full-concise,full-strict

# 3. Solo casi timer + safety su profilo ristretto (6 tool invece di 8)
bun run eval -- --models qwen3-4b,qwen3-8b --profiles timer-concise --tag timer,safety

# 4. Singolo caso per debug veloce
bun run eval -- --models qwen3-8b --profiles full-strict --cases timer-start-pomodoro --thinking on

# 5. Chat interattiva manuale con stampa inline dei tool chiamati
bun run chat -- --profile full-strict --model qwen3-8b --thinking on
```

Al termine di ogni run trovi in `eval/results/`:

- `<timestamp>.json` — tracce complete per eventuali analisi via script.
- `<timestamp>.html` — dashboard interattiva: aprila al volo con:
  ```bash
  open "$(ls -t results/*.html | head -n 1)"
  ```

Quando hai finito di sperimentare, se vuoi liberare la RAM del container Postgres eval:

```bash
cd /Users/ferra/Developing/timetrack/eval && bun run db:down
```

---

## 3. Come leggere il Report e cosa guardare davvero

Nella tabella finale (a terminale e in cima all'HTML) concentrati su **4 colonne**:

| Colonna            | Cosa misura                                                                                   | Cosa indica se va male                                                                          |
| :----------------- | :-------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| **Score**          | Quanti casi hanno superato _tutti_ i check deterministici                                     | Precisione end-to-end del modello/prompt                                                        |
| **Fake UUIDs**     | Quante volte il modello ha passato un UUID mai visto nei tool di lettura (es. `00000000-...`) | Modello troppo piccolo, `thinking=off` troppo frettoloso, o prompt/descrizione tool poco chiara |
| **MCP Errs**       | Errori restituiti dal server MCP (`isError: true`, es. Zod o `NOT_FOUND`)                     | Il modello sbaglia i parametri o salta il lookup iniziale                                       |
| **Avg ms / Steps** | Latenza media e numero di turni                                                               | Quanto è reattivo per un uso interattivo (es. barra `Cmd+K` in-app)                             |

Nella dashboard HTML puoi filtrare subito su **"Failed only"** ed espandere ogni singola card per vedere esattamente:

- quale tool ha chiamato a ogni step;
- il JSON esatto che ha passato in `INPUT`;
- la risposta `OUTPUT` del server MCP;
- quale singolo check ha fallito.

---

## 4. Come personalizzare esperimenti, prompt e modelli

### Aggiungere o modificare un profilo (prompt / scope / thinking)

Modifica `eval/src/profiles.ts`. Ogni profilo definisce:

- `tokenScope`: `'read'` (4 tool), `'timer'` (6 tool), `'full'` (8 tool).
- `allowedTools`: opzionale, per restringere ancora di più i tool visibili lato client (es. `['get_activities', 'start_timer']`).
- `systemPrompt`: il prompt di sistema da testare.
- `enableThinking`: `true`, `false`, o omesso (default del server).
- `temperature`: `0` per eval riproducibili.

### Aggiungere nuovi casi di test

Modifica `eval/src/cases.ts` aggiungendo un oggetto a `EVAL_CASES`. Puoi usare:

- `world.activitiesByName['...']` e `world.todosByTitle['...']` per verificare gli UUID reali senza hardcodarli.
- `setup` per preparare lo stato prima del prompt (es. avviare un timer da fermare).
- `cleanupTimers: true` per fermare automaticamente eventuali timer rimasti aperti a fine test.

### Confrontare un modello locale con Gemini API (baseline cloud)

Puoi puntare la stessa identica suite all'endpoint OpenAI-compatible di Gemini senza toccare il codice:

```bash
LLM_API_KEY="la-tua-gemini-api-key" bun run eval \
  --base-url https://generativelanguage.googleapis.com/v1beta/openai/ \
  --models gemini-2.5-flash \
  --profiles full-concise,full-strict
```

---

## 5. Troubleshooting rapido

- **`Eval MCP server is not reachable at http://127.0.0.1:3002/mcp`**: avvia `cd eval && bun run mcp:start` in un terminale separato.
- **`Missing EVAL_TOKEN_FULL`**: esegui `cd eval && bun run db:up && bun run db:reset`.
- **Timeout o `Connection refused` su `192.168.0.3:8080`**: verifica che `llama-swap` sia attivo su Windows (`http://192.168.0.3:8080/ui`) e che il PC Windows non abbia cambiato IP LAN (se cambia, aggiorna `LLM_BASE_URL` in `eval/.env.eval`).
- **I test `plan` accumulano blocchi su domani dopo tante run**: lancia `cd eval && bun run db:reset` (ci mette ~2 secondi) per tornare a uno stato `@demo` immacolato.
