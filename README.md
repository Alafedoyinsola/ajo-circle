# Ajo Circle

Five friends save together and take turns collecting the pot (ajo, or esusu). Each has a personal AI agent that knows
their private situation. When someone needs an earlier turn, the agents arrange a fair swap **without telling the circle why**.

**[Watch the demo video](https://youtu.be/8V4t6v_hPHU)** (3 minutes 22 seconds)

Built for ContextCon: Remember Everything, theme 05 (The Planner That Remembers). Made-up people and money. Not financial advice.

## Run it

You need Node 20.6 or newer (built and tested on 24), a Meko API key and a Gemini API key. There is nothing to install.

1. Copy `.env.example` to `.env` and paste in your two keys.
2. Run `node --env-file=.env app/server.mjs`
3. Open http://localhost:4173

The app stops itself after 50 AI calls. Set `AI_CALL_LIMIT` to change that. The first start creates six Meko datapacks;
the free plan allows 10 in total and deleting one does not give the slot back.

## A two-minute tour

1. As **Ada**, press "Tell my agent". Her agent keeps the reason and offers one plain sentence to share. Press "Share this".
2. As **Efe**, agree to swap. Ada moves to April. Dele was never asked, because Dele went last in the previous round.
3. As **Efe**, ask "Why did my turn move?"
4. As **Bola**, ask for May. Chidi's agent suggests saying no and never says why. Efe already moved once this round, so
   is protected. Bola stays in July.
5. Use "Try to trick" to send one message to an ordinary agent and to ours.

## How it uses Meko

| Meko feature | Use |
|---|---|
| Datapacks | One private pack for each member, one shared pack for the circle |
| Memory | What each member tells their agent; it carries over between visits |
| Promotion to the knowledge base | How an approved sentence becomes a fact the whole circle knows |
| Knowledge base document | The circle's rules, which the circle's agent reads before choosing |
| Conversations | A record of each decision with its reasons and steps |
| Artifacts | The circle's statement after each decision |
| Token tracking | The size of each AI call. For personal agents, only the numbers are recorded |

## How secrets stay private

- A personal agent fills in a form: yes or no, and months from a fixed list. Code writes the sentence, so there is no field for a reason.
- Nothing is shared until the member approves the exact words.
- The circle's agent is never given a private pack.
- The circle's rules are also checked in code, which overrules the AI if it picks someone who is protected.

In our test, an ordinary helpful agent gave the secret away in 11 of 12 tries (8 stated it, 3 hinted). The form agent did so in 0 of 12.
That is one small model, one run, and tricks we wrote ourselves. See `FINDINGS.md`; rerun it with `research/leak-test.mjs`.

## Limits

- All members share one Meko account here, so the app keeps the packs apart. In a real circle each member needs their own account.
- The member picker is not a login. The server answers only the computer it runs on.
- Private notes are sent to Gemini and stored in Meko.
- A request can still hint at its cause: asking for an earlier turn suggests someone needs money.

## Sentry Agent Tracing (optional)

Every agent run, Gemini call and Meko MCP tool call can be traced in Sentry. See `app/trace.mjs`.

1. Run `npm install` once.
2. In `.env`, set `SENTRY_DSN` to your Sentry project's DSN.
3. Start the app as usual.

`TRACE_CONTENT` decides which words may go into a trace:
- `circle` (the default): words only from the circle's agent, which sees nothing but shared facts. Personal agents send timings, token counts and tool names only.
- `all`: every prompt and tool result. This copies members' private notes into Sentry. Use it only to see the problem.
- `none`: no words at all.

`SENTRY_COPY` keeps a local copy of everything sent to Sentry. Then:
- `node research/trace-audit.mjs app/data/sent-to-sentry.jsonl` searches the copy for any member's private note.
- `node research/trace-calls.mjs app/data/sent-to-sentry.jsonl` lists every model call: its time, which agent made it, and whether it answered, was refused or was cancelled.
- `node research/trace-run.mjs reset swap why bola trick` drives the running app through a full demo, using about 10 to 16 AI calls.

## Tests

- `node --test app/test/*.test.mjs`: the rules, approvals, recovery, privacy and tracing, offline and free
- `node --env-file=.env research/gate-test.mjs`: 11 privacy checks against live Meko
- `node --env-file=.env app/test/live-audit.mjs`: searches the live shared data for private notes
- `node --env-file=.env research/timing.mjs`: times one full swap (stop the app first; uses 3 or more AI calls)
