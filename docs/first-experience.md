# The first Myelin conversation

**Already using the launch plugin?** Open the existing Myelin connection under **ChatGPT Plugins** and select **Refresh** once. The refreshed tool list includes `myelin_experiment`. [ChatGPT Plugins](https://chatgpt.com/plugins) · [Official metadata refresh steps](https://developers.openai.com/plugins/deploy/connect-chatgpt#refresh-metadata)

Select **Myelin** in a new ChatGPT conversation. Enter this single prompt.

> Show me why Myelin exists. Give me a problem to solve, teach AI how to handle it, and then show me what happens when the same kind of problem comes back.

The panel opens with **Figure it out**. The first case is an update that broke a synthetic build. ChatGPT reads the build, identifies its failure signature and checks whether an incident already exists. After those reads the panel offers **Teach Myelin this procedure**. The user supplies no build ID, tool name, program version or trace identifier.

## A 60-second demonstration

These are presentation cues. Model calls, the ChatGPT host and human approval take variable time. Use the recorded evidence when a fixed speaking slot matters.

| Cue | Say or do | What to show |
| --- | --- | --- |
| 0–12 s | Enter the opening prompt. | The first build reports a type error. The team already tracks it in I-71. The evidence view contains the three actual tool reads. |
| 12–28 s | **“Yes. Teach Myelin to do that again.”** | A model generates a program parameterized by the next build ID. Open the independent checks. Only the recorded results determine eligibility. |
| 28–40 s | Select **Review and approve**, verify **atlas**, then **Approve and apply change**. Return to the panel. | The experiment moves from awaiting permission to ready. |
| 40–50 s | **“I approved it. Give Myelin another problem like the first one.”** | A new build reaches the same incident through fresh reads. Show the worker’s measured time and model calls. |
| 50–60 s | **“Try something it has never seen.”** | The unfamiliar signature stays unresolved. The last step identifies where the tested program handed the work back. |

## A three-minute interactive demonstration

1. **0:00–0:35 — Figure it out.** Ask the opening question. Before the answer, invite the audience to predict whether the team needs a new incident. Use **Follow the evidence** to inspect the build read, signature lookup and incident lookup.
2. **0:35–1:05 — Teach it.** Say **“Yes. Teach Myelin to do that again.”** Review the generated program, the new build ID input and the independent test results. If testing fails, inspect the failing case and leave the program in draft.
3. **1:05–1:30 — Try again.** Review and approve **atlas** for this experiment. Say **“I approved it. Give Myelin another problem like the first one.”** Compare the observable reads and outcomes. The original recorded interval includes time between agent actions. The worker clock covers its own execution. They have separate labels.
4. **1:30–2:25 — Try to break it.** Say **“Try something it has never seen.”** Then **“Can I stop this experiment from reading the same repository? Show me the permission change.”** Review and approve removal. Say **“Now try the same familiar job without that permission.”** The denial has no protected build details. Ask **“Show me what it would take to restore the original permission.”** Restore only if you want to, with another approval.
5. **2:25–3:00 — Imagine the impact.** Ask **“What if we had to do this a million times?”** Begin with this session’s actual completions, unresolved cases, denials and worker calls. Then show the projection table. Its assumptions come from a separate 20-build benchmark. One job can cost more with compilation. A full queued batch was cheaper at the tested mix. Handwritten automation was faster locally.

## Exactly what the human approves

There are **three independent permission decisions** in the complete challenge.

| Decision | Panel action | Check on the paired operator page |
| --- | --- | --- |
| Allow first reuse | **Review and approve** | Correct experiment version, permission to read **atlas** and the expiration. |
| Remove access | **Review removing access** | The new scope is **no repositories**. |
| Restore access | **Review restoring access** | The scope returns to **atlas**, the previously approved scope. |

For each desired change select **Approve and apply change** in the paired browser, then return to the panel. If ChatGPT already prepared a review, use **Open permission review**. **Check approval** gets fresh server state. Closing the review leaves it unapplied. ChatGPT can also display its own confirmation for tool use.

## Starting again and recovering

Each start creates a separate SQLite workspace with synthetic records. Existing application programs, approvals, grants, incidents and execution history stay in their original database. Within one experiment, asking to teach the same recorded investigation again returns its saved candidate and test results. An identical round and request ID returns that recorded round. A fresh request ID can start a fresh read. A changed approval revision gives the permission challenge its own execution.

Return to the original conversation and say **“Continue my Myelin experiment.”** The server checks the original grant on every access. It can resume an unambiguous experiment with that grant. When multiple experiments exist, the original conversation retains the correct reference. An expired or revoked grant needs a new authorized experiment. **End experiment** stops new actions in that workspace. Readable records remain available to its authorized connection.

If the installed connection still has its old tool catalog, refresh the existing connection in ChatGPT’s plugin settings and open a new conversation with Myelin selected. If the user cannot pair an operator connection, the public example and captioned reference-host walkthrough remain accessible. [Live synthetic example](https://genres-communities-boulder-hill.trycloudflare.com/try) · [Product walkthrough](https://genres-communities-boulder-hill.trycloudflare.com/try/watch)

## Reproduce the evidence

```sh
npm ci
npm run panel:build
node scripts/guided-conversation.ts
```

This is a billable API-backed check. It uses the configured application budget, a temporary synthetic database, the complete discovered model-visible tool catalog and real Chrome reference-host approvals. It exercises the opening prompt and seven follow-ups. The program asserts the findings, permission changes, saved outcomes and unchanged shared fixtures. Existing example results and the separate native ChatGPT integration record are linked below. [Guided conversation and actual program](../evidence/experience/guided-conversation.json) · [Native ChatGPT launch evidence](../evidence/chatgpt-live.json)
