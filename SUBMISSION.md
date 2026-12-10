# Built for ChatGPT submission

**Myelin — Reason once. Execute at scale.** Private handoff for the San Francisco event on Thursday, December 10, 2026. Submission is due **4:00 p.m. Pacific**. The organizers request one entry per team, all team members, a one-minute onsite build video and the project’s Codex or ChatGPT thread IDs. Plugin Directory review is optional. [Official event guide](https://built-for-chatgpt-dec-2026.openai.chatgpt.site/#measure-demo-and-submit) · [Submission form](https://cerebralvalley.ai/e/openai-built-for-chatgpt-sf-hackathon/hackathon/submit)

## Form materials

| Item | Ready to use |
| --- | --- |
| Project | **Myelin** |
| Public website | [Myelin showcase](https://genres-communities-boulder-hill.trycloudflare.com/showcase). Public, read-only, served by the temporary judging tunnel. |
| Tagline | **Reason once. Execute at scale.** |
| One sentence | Myelin turns an agent’s observed MCP investigation into a validated, authorized program that handles recurring CI failures and returns unfamiliar cases to an investigator. |
| Category | Agentic intelligence compilation and execution infrastructure |
| Video | Final upload at `/Users/arvinbhangu/Desktop/myelin/submission/myelin-launch.mp4`, 60.000 seconds, 1,644,161 bytes, H.264 + AAC, AI-generated OpenAI Marin narration, English captions. [Public MP4](https://genres-communities-boulder-hill.trycloudflare.com/showcase/demo.mp4) · [Captions](submission/myelin-launch.vtt) |
| Private plugin package | [Myelin ZIP](submission/myelin-plugin.zip). Targets the paired development HTTPS endpoint. Bind the registered connection ID when available. |
| Demonstration | [One-minute script and host prompts](DEMO.md) · [Reference-host panel screenshot](evidence/panel.png) |
| Performance report | [Measured runs, assumptions and judge questions](PERFORMANCE.md) · [Per-request raw data](evidence/runtime-prepared-samples.csv.gz) · [Cost model](evidence/amortization.json) |
| Manifest and deployment | [Plugin manifest](plugins/myelin/plugin.json) · HTTPS endpoint `https://genres-communities-boulder-hill.trycloudflare.com/operator/mcp`. Local Node and Cloudflare processes must stay running. [Recovery](README.md#current-deployment-and-recovery) |
| Code and reproduction | [README](README.md) · [Build status](BUILD_STATUS.md) · [Machine-readable benchmark](evidence/benchmark-20.json) |
| Codex development thread | `01a261e1-0d3e-7422-8283-7a27629127e0` |
| Actual private ChatGPT investigation | `tr_2baaafa5-a022-4bb6-bd03-4aed2415b7ea`. Three low-level reads, a sealed trace, and a generated eight-node v2 workflow. [Evidence](evidence/chatgpt-live.json) |
| Actual OpenAI-hosted MCP trace | `tr_35e4caf2-5c9b-4d4f-b802-7ae9c41da715`. This is an application trace ID. Use the Codex ID above in the form’s thread-ID field. |
| ChatGPT and Work conversation IDs | Private ChatGPT installation and interaction are verified. Copy the conversation ID from its URL for the optional additional thread reference. The Codex thread above meets the published thread-ID requirement. |
| Private GitHub | [freedomfromfiat/myelin](https://github.com/freedomfromfiat/myelin). The published checklist does not require a public repository or judge invitation. The event agreement lets organizers request source during potential-winner verification. The signed-in form may ask additional questions. [Event terms](https://cerebralvalley.ai/e/openai-built-for-chatgpt-sf-hackathon/details) |
| Git | Work started on an empty `main` with no initial commit. The original private first snapshot was `c06300cc1c90764b043581ade03e075b3dff48c7`. The published source root is `3ba6f4436d2fd4937af6a6f1be790f4d1d122776` after excluding the generated movie. The verified protected ChatGPT build is `9f71bb7d3960d265d5724c39f2490dd091dec2e9`. |

### Project description

When an agent solves the same CI incident twice, the second investigation can use what it learned the first time. Myelin captured a real ChatGPT investigation and compiled its three observed tool calls into an eight-node, independently validated program. Across 20 held-out synthetic builds, the individual Sol agent and the compiled worker each completed 15 tasks, escalated three and denied two. Sol made 58 model calls. The worker made zero. Including one-time discovery, compilation and three bounded investigations, Myelin’s measured API cost was $0.04520 against $0.08618 for individual Sol. The private ChatGPT panel exposes the graph, scope and receipts. Unfamiliar cases stay open for investigation. [Evidence and bulk comparison](PERFORMANCE.md)

### Quantitative claims and limits

- **Recurring inference.** The worker used zero additional model calls across all 20 evaluated builds. The 15 correctly completed tasks alone required 45 conventional agent calls. Host inference, infrastructure and human costs are outside the worker ledger. [Raw original comparison](evidence/benchmark-20.json)
- **Throughput.** The ChatGPT-derived graph persisted 10,000/10,000 matching decisions in 5.315 s on one M1 Pro. Twenty distinct fixtures were repeated. Of the resulting receipts, 7,500 completed, 1,500 escalated and 1,000 were denied. [Runtime evidence](evidence/runtime-prepared.json)
- **Independent rejection.** A structurally valid, deliberately corrupted candidate failed six of eleven external behavioral fixtures and remained in draft. [Negative control](evidence/rejected-candidate.json)
- **Baseline integrity.** A single batched Sol call matched all 20 dispositions for $0.0099225. Full batches beat the lifecycle cost at this case mix. The 9-request break-even is a projection against separate conventional Sol investigations. [Bulk comparator](evidence/batched-agent.json) · [Amortization](evidence/amortization.json)

### Native evidence for the live demo

The authorized ChatGPT connection made the B-101 tool calls and closed trace `tr_2baaafa5-a022-4bb6-bd03-4aed2415b7ea`. It classified TS2322 as `type_error` and found I-71. Astra generated version 2, hash `c2925802e865fb184b2c8332c0e09e68f7fb3c17819468164c52476afe5daa88`. The server recorded `open_myelin`, native resource access, app-only refresh and the v1 B-104 panel receipt `ex_cf9f3555-fe9a-40c8-9a5a-018fb71f3597`. These are server-side native interaction observations. The movie’s pixels come from the labeled reference host. Live v2 approval and the native Atlas-to-Beacon interaction remain pending until their receipts are present. [Host evidence](evidence/chatgpt-live.json) · [v2 held-out results](evidence/benchmark-chatgpt-v2.json)

Private event delivery, a signed challenge, 503 retry, 200 acknowledgement and unsubscribe were verified. An independent receiver triggered a genuine Astra investigation. A native Dot subscription and Dot-authored follow-up remain unverified. [Delivery](evidence/event-delivery.json) · [Independent investigation](evidence/event-investigation.json)

Run `npm ci`, `npm run prepare-demo`, `npm test` and `npm run demo` on a fresh checkout. The full suite passed **55/55** with zero failures and zero skips. The negative control is an expected candidate rejection. [Test transcript](evidence/tests.tap) · [Key-free clone](evidence/clean-checkout.json)


### What judges can inspect

- **User value.** Execute an unfamiliar build ID and follow the persistent receipt back to the graph, version and trace. Change repository scope and watch the next request return `DENIED`. [Verified browser interaction](evidence/panel-qa.json)
- **MCP.** Real MCP clients discovered typed tools, called the synthetic CI adapters, read a native resource and negotiated Streamable HTTP and MCP 2026-07-28. The operator surface advertises MCP Events. A public HTTPS receiver verified a challenge and signed retry. [Hosted calls](evidence/hosted-mcp.json) · [Event evidence](evidence/event-delivery.json)
- **Plugin Extension.** The official OpenAI Extensions SDK registers a thread entrypoint. The panel renders the generated graph and source, reviews exact approvals, changes scope and retrieves persisted results. The reference-host video shows those controls in use. The private ChatGPT panel fetched its state through the app-only bridge and executed B-104. [Live host receipt](evidence/chatgpt-live.json) Recording at local path `submission/myelin-demo.mp4`
- **Dot.** The implementation supports subscriptions, repository filters, expiry, disconnection, signed delivery and replay suppression. The recorded delivery reached an independent receiver, which triggered a real Astra review tied to the execution. [Receiver-triggered review](evidence/event-investigation.json) Credit a live Dot investigation only after the workspace shows a Dot-authored follow-up. [Dot prompt](DEMO.md#exact-chatgpt-prompts)
- **Technical execution and originality.** Two materially different observed traces produced different executable operations. A deliberately faulty candidate failed independent validation. Six independent database connections racing reviewed requests produced one incident. Codex built the server, compiler, benchmark and demonstration. Sol generated the observed tool calls and Astra produced the actual graphs and bounded exception advice. [Two fresh compilations](evidence/live-mcp-demo.json) · [Rejected graph](evidence/rejected-candidate.json) · [Tests](evidence/tests.tap)

## Organizer checklist

- [x] Prepare a one-minute recording with a voiceover and a reproducible live demonstration. The video labels its reference host. Its receipts and exact runtime are recorded. [Media verification](evidence/recording.json)
- [x] Collect the Codex development thread ID, measured benchmark, generated artifacts and test evidence.
- [x] Prepare a private plugin ZIP, local marketplace and tested HTTPS MCP endpoint.
- [x] Install Myelin in **ChatGPT → Plugins → + → Add custom MCP server**. Enter the paired Myelin HTTPS configuration, review permissions, choose **Create as a plugin**, then install from **Personal**. Run the B-101 prompt and save its application trace. [Connection details](README.md#connect-chatgpt)
- [x] Open the native panel in ChatGPT and execute B-104. [Live verification](evidence/chatgpt-live.json)
- [ ] For an additional ChatGPT conversation reference, copy its URL. The required Codex development ID is already available.
- [ ] For the native v2 scope proof, approve v2, run B-104, switch Atlas to Beacon through operator review and run B-104 again. The expected receipts are SUCCEEDED and DENIED.
- [ ] For Dot-specific evidence, create the monitor on the paired operator connection, trigger a fresh unknown build, then save the actual Dot’s investigation and Work conversation ID.
- [ ] If bundling the registered ChatGPT connection, run `npm run plugin:package -- HTTPS_MCP_URL CONNECTION_ID` with the real `plugin_asdk_app_…` ID.
- [ ] In the signed-in form, add all participating team members, upload the MP4 and paste the project thread IDs. Review the form and submit **one** entry by **4:00 p.m. Pacific**. Publication and form submission remain with the team. [Official form](https://cerebralvalley.ai/e/openai-built-for-chatgpt-sf-hackathon/hackathon/submit)

The rubric gives equal weight to user value, use of plugins, technical execution, and originality and live demo. The materials above distinguish the hosted OpenAI API client, the reference-host panel, the independent webhook receiver and the user’s ChatGPT workspace. [Judging rubric](https://built-for-chatgpt-dec-2026.openai.chatgpt.site/#measure-demo-and-submit)


## Release revision

The source and measured evidence were independently verified on private GitHub at [69dbb2e09db2f39d892ef35fc614426098557283](https://github.com/freedomfromfiat/myelin/commit/69dbb2e09db2f39d892ef35fc614426098557283). A clean key-free clone at that SHA passed all 55 tests and reproduced the 20-case ChatGPT graph benchmark. The repository’s source archive fills in the exact commit used for this packet. The downloaded archive and local handoff copy at `submission/SUBMISSION.md` display its full SHA. In a Git checkout the same value is available from `git rev-parse HEAD`.

`$Format:%H$`
