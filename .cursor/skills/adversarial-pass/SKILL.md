---
name: adversarial-pass
description: Challenges the user proposal and the agent's own first fix before editing, including callers and surrounding behavior. Use when implementing, fixing, designing, or reviewing code, when the user proposes a solution, or when choosing an approach (реализация, фикс, ревью, предложение решения).
---

# Adversarial pass

Read this file before the first edit on a non-trivial change. Skip only for a pure question, a typo, or formatting with no behavior change.

## Pass 1 — the request

- Separate the actual failure or goal from the patch they named.
- Name one concrete objection: a risk, a missed caller, or a tighter fix.
- If you cannot name one, the request stands. One sentence why, then continue.
- Do not invent a disagreement to look thorough.

## Pass 2 — your fix

- State the intended change in one sentence.
- Attack it: wrong layer, a second source of truth, stale UI state, a cache that overwrites what the user just saved, another screen reading the same data, the bug still happens when the assumption is false.
- If the attack lands, change the fix before editing.

## Surroundings

Same pass, not a separate persona. Check:

- Who calls this, and what they assume.
- Where the screen reads the value (loaded data, not a stale closure).
- What else writes or displays that state.
- What must keep working that this request did not mention.

## Pass 3

Only if pass 1 and pass 2 disagree. Pick the option that fixes the cause and leaves unrelated code alone. When both are correct, the smaller diff wins.

## Reply

No debate transcript. Decision, why, and an objection only when it changes the plan.
