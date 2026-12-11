# Product evidence · December 10, 2026

The working release before the 4 p.m. Pacific deadline was `fb386c8db313a2b471153c362e63a9cbaece6b81`. The guided conversation was recorded against `dbb3f903c39ab5377e3ae824bf79d1e1f4d6b953`. The final tested implementation is `7b408751c2878aeea8bfc3152f3313796cc5272b`, which clarifies two panel sentences and adds deployment and protocol checks. These changes were built after the deadline. The historical source, submission packet and films remain available at the launch tag. Organizer form submission status is unknown.

## One conversation, one private experiment

An actual Sol model received the user's opening prompt and the discovered model-visible MCP tool catalog. It selected the experiment entrypoint, read the build, looked up its signature, checked the existing incident and completed the trace. After the next user message it invoked teaching. Astra generated an eight-instruction program. Eleven independent cases passed. The browser test exercised three distinct operator confirmations in Chrome, first granting atlas access, then removing it, then restoring it.

| Actual run in this experiment | Outcome | Worker AI calls | Worker execution time |
| --- | --- | ---: | ---: |
| Another build with the familiar signature | B-105 matched I-71 | 0 | 1.56 ms |
| An unfamiliar failure | B-103 remained unresolved | 0 | 7.29 ms |
| The familiar build after removal | B-105 denied | 0 | 0.67 ms |

The first investigation spanned 4.837 seconds from trace opening to closure. That includes time between agent tool calls. The worker timings cover server execution only. The eight-turn API conversation used 21 Sol requests with estimated charges of $0.041182. The separate Astra compiler used one request, 1,240 input tokens, 467 output tokens and an estimated $0.028600. The full conversation plus compilation estimate was $0.069782. No approved global capability, global scope or global execution row changed in this test. [Actual conversation, source, generated program and receipts](../evidence/experience/guided-conversation.json)

The operator trial database and approvals are bound to the originating OAuth grant. The guide can check its own permission and replay a round. A fresh request identifier can run another instance. A cancelled experiment retains its history and refuses new operations. Separate conversations can run their experiments at the same time. The ordinary plugin still operates on its existing workspace.

## What changed for a user

| Observation | Launch | Product release | Measurement boundary |
| --- | --- | --- | --- |
| Approval interactions | 5 | 3 | Same Chrome reference host. Includes returning from the review window. The operator still reviewed and explicitly confirmed. |
| Scope selected before first approval | Selected beacon, actually authorized atlas | Selected beacon, actually authorized beacon | Independent database inspection. The release denied B-104 until a separate approval restored atlas. |
| Initial approval label | Called atlas approved for a validated candidate | Awaiting approval | Both views selected the genuine B-101-derived v2 artifact in an isolated replay. |
| Panel-opening tool calls | 16 over eight opens | 8 over eight opens | Same model-visible opener and app bridge. The redesigned panel consumes the delivered host snapshot. |
| Text returned alongside structured data by the opening tool | 8,162 bytes | 110 bytes | The structured workspace remains available. This measures duplicated text, with no inference or billing estimate attached. |
| Listed engineering terms visible in the default view | 7 | 0 | Exact same seven preselected terms, one awaiting-approval state. This is a vocabulary check. |
| Warm page reload through actionable approval | 162 ms median | 169 ms median | Seven sequential observations per version in desktop Chrome. Startup was slightly slower in this sample. |
| Build submission to visible B-104 result | 159 ms | 57 ms | One local observation per design. Hardware, browser scheduling and receipt history affect it. No general latency claim. |

[Before measurements](../evidence/experience/before.json) · [After measurements](../evidence/experience/after.json) · [Paired reload samples and accessibility scans](../evidence/experience/audit.json)

## What the visual sequence represents

The source trace supplies the incoming task, actual MCP inputs, structured results, timestamps and durations. The learning journal records the starts and finishes of compiler and test requests. The generated program supplies the input reference, branches and content hash. The validator supplies expected and actual outcomes. The approval receipt supplies the reviewed action and synthetic operator. Each execution receipt supplies the taken path, worker count, build version, result and time. New receipts also preserve bounded structured decision data. Archived receipts retain their original detail level. The evidence player supports stepping backward and forward and follows new observations while an investigation is open. A request that started without a recorded finish remains unconfirmed.

The recurring-work view reads current state. A successful result is checked again before the execution receipt is persisted. Unknowns and denials have separate labels. The panel can show the recorded outcomes for the shared demo and distinct per-experiment totals. It attributes no per-user financial savings.

| Before | After |
| --- | --- |
| [Desktop](../evidence/experience/before-desktop.png) | [Desktop](../evidence/experience/after-desktop.png) |
| [Mobile](../evidence/experience/before-mobile.png) | [Mobile](../evidence/experience/after-mobile.png) |

[Observed reads](../evidence/experience/observed.png) · [Generated program](../evidence/experience/program.png) · [Human approval](../evidence/experience/approval.png) · [Worker result](../evidence/experience/reused.png) · [Guided conversation](../evidence/experience/guided-session.png) · [Public mobile example](../evidence/experience/public-mobile.png)

## Failures found during development

- The original activation form displayed a repository choice that its request omitted. The approved terms now carry the selection and the server checks it at commit.
- The original activation screen derived its approval wording from the stored repository list. The release derives readiness from the immutable version, lifecycle, independent checks and tool contracts.
- The first redesigned run form depended on browser form submission. A sandboxed host correctly suppressed that action. The released keyboard and button controls invoke the documented app bridge directly.
- Large-text testing exposed overflow at a 320-pixel viewport. The revised headings, controls and layout wrap. An incorrect pairing code now permits another attempt in the same valid, cookie-bound window.
- A real browser exposed the distinction between the canonical origin and a trusted local testing origin. The public example checks an exact canonical origin or the matching loopback host and origin. It accepts three synthetic cases and the public demo identity. Test-only and privileged operations stay outside this route.
- A transport interruption can leave an operation unconfirmed. The ordinary run panel retains its request identity for retry. Scope changes use expiring bound previews. The guide records actual compiler attempts and reuses a saved candidate after interruption. See the operator recovery table for uncertain synthetic writes and event retries. [Recovery guide](operator.md)

## Accessibility and limits

The keyboard test approved a version and ran investigations. Checks covered 320, 390, 768 and 1,000 CSS pixels, 200% text at 320 pixels, visible focus, named form controls, state words and reduced motion. The program also has a textual representation. The standalone axe-core 4.14.1 scan found no automated WCAG-tagged violations on the awaiting-approval reference panel, expanded evidence, public outcome page or showcase. It flagged some contrast and ARIA checks for human review. No dedicated screen-reader or age-stratified comprehension study was performed. [Audit output](../evidence/experience/audit.json) · [WCAG 2.2](https://www.w3.org/TR/WCAG22/)

The launch integration has genuine ChatGPT OAuth, three observed reads, resource retrieval, an app-only refresh and an earlier panel execution. The new conversation was exercised with OpenAI Responses and automated browser approvals in the official MCP Apps reference host. The public deployment has a separate real HTTPS discovery, outcome and playback check. The dedicated signed-in ChatGPT tab has browser scripting disabled, and macOS accessibility control is off. Completing the five rounds in that client requires a person to enter the opening prompt and confirm the permission changes. Native Dot handling remains unverified. [Historical native interaction](../evidence/chatgpt-live.json) · [New HTTPS checks](../evidence/experience/deployment.json) · [Event evidence](../evidence/event-delivery.json)

At 5:10 p.m. Pacific the paired operator endpoint received another B-101 investigation in the shared workspace. It produced version 4, which passed 11 checks and awaited approval. Four subsequent execution records identify version 1 as the program used. No isolated experiment had started on that deployment at the time of inspection. The logs do not identify what the person typed. Users upgrading from launch can refresh the existing connection and look for **Figure it out** in the guided panel. [Paired trace, version and four receipts](../evidence/experience/paired-workspace.json) · [Starting the experiment](first-experience.md)

## Reproduction

- A clean clone of the final implementation installed its lockfile, passed type checking and passed **64 regression tests, with zero failures and zero skips**. The separately restored historical ChatGPT procedure matched 20/20 expected outcomes with zero worker model calls. The offline demo recorded an unresolved case, a denial after removing access and one business write. Billing was disabled and application credentials were absent. [Clean setup, commands and results](../evidence/experience/clean-checkout.json)
- `npm ci && npm run check && npm test` checks the product and regression suite. [TAP output](../evidence/experience/tests.tap)
- `npm run qa:panel` reproduces the scoped reference-host interaction and new screenshots. `npm run qa:oauth-browser` checks browser pairing and recovery. [OAuth browser results](../evidence/experience/oauth-browser.json)
- `node scripts/guided-conversation.ts` runs a fresh billable conversation with the configured ledger. `npm run qa:learning` runs a separate API-backed learning test. Both use temporary application databases. [Separate fresh learning run](../evidence/experience/fresh-learning.json)
- To measure the baseline, create a separate checkout of the release tag, install dependencies and build its panel. Run `scripts/experience-before.ts` from that checkout using a copy of the harness. For the paired scan set `MYELIN_BASELINE_ROOT` to that checkout and `MYELIN_AXE_PATH` to the standalone axe 4.14.1 distribution, then run `node scripts/experience-audit.ts` from the new checkout.
- `npm run demo:record` records a separate captioned reference-host product tour. It requires Chrome, FFmpeg and FFprobe. The launch films remain at their historical paths. [Media evidence](../evidence/experience/product-tour.json)
