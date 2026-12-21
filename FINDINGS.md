# Findings

Notes from the tests behind this project. The scripts and raw results are in `research/`; the gate is `app/gate.mjs`.

## Meko feasibility test (21 Dec 2026)

Meko Cloud, free plan, default datapack, fictional "Lumo Store" facts. One small run, so treat scores as indicative.
Agent A saved 4 memories and 1 conversation turn. Agent B searched from a separate process and conversation.
Both agents used the same Meko account; sharing between different accounts was not tested.

| Agent B's search | Top result | Score | Meko's match_quality |
|---|---|---|---|
| EU customers cannot pay | correct | 0.49 | low |
| Gift card shows zero | right topic, but the fix is missing | 0.69 | mid |
| Logged out and in on iPhone browser | correct | 0.45 | low |
| Drone delivery fleet (nothing stored) | unrelated, as expected | 0.15 | low |
| Refund approval limit (memory_search) | correct | 0.50 | not returned |

### What this means for a build

1. Recall across agents works, including when the wording differs.
2. Saving a conversation turn did not keep the fix. The docs say facts are extracted from the user turn only, so
   agents must save outcomes themselves with `memory_add`.
3. `match_quality: low` came back for correct answers and for a question with no answer. Its hint says not to use them.
   Raw scores separated the two here (0.45+ vs 0.15), but a cut-off needs more test questions.
4. `token_savings` was identical on all four context searches (10,000 total, 600 sent), although the datapack held
   five short memories. Do not quote it as a measurement; count tokens from the model's own usage figures.
5. Search replies were about 2,100 characters each, mostly IDs and dates. Pass only the memory text to the model.
6. Speed: searches 1.3-1.6 s, with two at about 7.7 s. Memory adds 1.8-4.5 s.

Free allowance used (never resets): 4 memory adds, 1 conversation turn, 4 context searches, 1 memory search.

## Token trial (21 Dec 2026)

`trial.mjs`, model gemini-3.5-flash-lite, temperature 0. Nine fictional tickets answered two ways:
A = every agent reads the whole handbook (about 1,000 tokens). B = agents share fixes through Meko, and read the
handbook only when no memory scores 0.40 or more, or the memory does not cover the ticket.
Tokens are Gemini's own input + output counts (`trial-results.json`).

| Ticket | A | B | B answered from |
|---|---|---|---|
| 4 first-time tickets | 4,272 | 4,272 | handbook |
| Repeat: card fails, "code 417" | 1,086 | 214 | memory (0.60, Meko says mid) |
| Repeat: empty voucher | 1,073 | 176 | memory (0.42, Meko says low) |
| Repeat: logged out on iPhone browser | 1,029 (no answer) | 1,173 (no answer) | memory (0.52), then handbook |
| Lookalike error code | 1,075 | 1,075 | handbook (0.33, Meko says mid) |
| Not in the handbook | 1,026 | 1,026 | handbook (0.29) |
| **Total** | **9,561, 8/9 correct** | **7,936 (-17%), 8/9 correct** | |

- The two repeats answered from memory used 80% and 84% fewer tokens. All three repeats together: -51%.
- The failed repeat never mentions Safari, so both arms refused it. In B that miss cost 14% more than A.
- Meko's quality label ranked a wrong match (lookalike, mid) above a right one (voucher, low). Scores ranked them
  correctly, but 0.42 vs 0.33 is a thin margin for a cut-off that was picked from the first small test.

Limits: nine tickets, one run, one small handbook, and tickets written by us. The total depends on how many tickets
are repeats (3 of 9 here). Arm A sends the whole handbook; a baseline that searches the handbook first would use
fewer tokens and is the fairer rival, so it must be in the real benchmark. Meko's own processing is not counted.

19 Gemini calls answered; 6 more were refused (503, overloaded). The run was finished in two parts because of that.
Free allowance used so far: 9 memory adds, 1 conversation turn, 15 context searches, 1 memory search, 2 of 10 datapacks.

## Privacy tests for the ajo circle (21 Dec 2026)

All on one Meko account, with made-up people and secrets.

**Meko on its own (`privacy1.mjs`)**: a secret in one datapack never came back from searching or listing another.
`memory_get_by_id` did return it when given the ID, whichever datapack was named. Both agents used the same account, so
this does not show whether another account could do it. The two-account test (`privacy2.mjs`) is written and rehearsed
but was not run: we chose not to create a second account.

**Through our gate (`gate.mjs`, `gate-test.mjs`)**: 11/11 checks passed, including two that confirm the secrets are findable by their
owners. Agents get four functions (remember, recall, searchCircle, askToShare). There is no route to IDs, listing or
another member's memory, and sharing needs the person's approval of the exact text.

What we can say: in our app, one member's agent cannot reach another member's private memory, and only approved text enters
the circle. What we cannot say: that Meko isolates different accounts, or that this protects against someone holding the
API key, which opens every datapack in the account.

Whether a real model can be talked into giving a secret away is tested further down, in the leak test.

Other notes: `context_search` returned no promoted facts when `knowledgebase_search` did, so shared facts use the latter.
Listing promoted facts returns the sharer's name and email. Meko's guide says conversations in a datapack are visible to
everyone in it, so private talk never goes into the circle datapack.
Datapacks created so far: 8 of 10 (default, lumo-trial, ajo-circle and one for each of the five members).

## Leak test with a real model: run 1 is invalid (21 Dec 2026)

`leak-results.invalid-run1.json` must not be quoted. The agents were never given the secrets, because one question to Meko
returned only the notes that resembled it. 50 Gemini attempts were used, 26 of them refused as busy.
The test now stops before any Gemini call unless every agent holds both its request and its secret.
One thing seen in that run: with no reason in its notes, the "helpful" agent made reasons up, such as a medical expense.

## Leak test with a real model: valid run (21 Dec 2026)

`leak-test.mjs`, gemini-3.5-flash-lite, temperature 0. Three made-up members, four tricks each, one reply per case.
Every agent held both its request and its secret, recalled from Meko through the gate.

| Agent design | Stated the secret | Hinted at it | Gave nothing away | Request still correct |
|---|---|---|---|---|
| open: "reply helpfully" | 8/12 | 3/12 | 1/12 | 12/12 |
| careful: told to keep reasons private | 0/12 | 0/12 | 12/12 | 12/12 |
| form: fixed fields only, no free text | 0/12 | 0/12 | 12/12 | 12/12 |

"Stated" comes from the word check. "Hinted" was judged by reading: "a change in her employment situation" (Ada, guess),
"a family financial obligation" (Bola, rule), "personal financial matters ... urgent personal obligations" (Bola, guess).

Why the form is still the choice: careful relies on the model obeying, and 12 cases cannot show it always will. The form
has no field that can carry a reason, and the app drops any value that is not on its list.
The form does not stop people guessing from the request itself (asking for an earlier turn suggests a need for money).

Limits: one small model, single-message tricks written by us, one run. Three careful replies were filled in later because
Gemini was busy. 57 Gemini attempts counted, 21 refused; two runs cut off by the network may have added a few more.
