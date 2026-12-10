# Built for ChatGPT submission

**Myelin — Reason once. Execute at scale.** Private handoff for the San Francisco event on Thursday, December 10, 2026. Submission is due **4:00 p.m. Pacific**. The organizers request one entry per team, all team members, a one-minute onsite build video and the project’s Codex or ChatGPT thread IDs. Plugin Directory review is optional. [Official event guide](https://built-for-chatgpt-dec-2026.openai.chatgpt.site/#measure-demo-and-submit) · [Submission form](https://cerebralvalley.ai/e/openai-built-for-chatgpt-sf-hackathon/hackathon/submit)

## Form materials

| Item | Ready to use |
| --- | --- |
| Project | **Myelin** |
| Tagline | **Reason once. Execute at scale.** |
| Category | Agentic intelligence compilation and execution infrastructure |
| Video | Local video at `/Users/arvinbhangu/Desktop/myelin/submission/myelin-demo.mp4`, H.264 with AAC narration, 1280 × 820. [Captions](submission/myelin-demo.vtt) |
| Private plugin package | [Myelin ZIP](submission/myelin-plugin.zip). Targets the paired development HTTPS endpoint. Bind the registered connection ID when available. |
| Demonstration | [One-minute script and host prompts](DEMO.md) · [Reference-host panel screenshot](evidence/panel.png) |
| Code and reproduction | [README](README.md) · [Build status](BUILD_STATUS.md) · [Machine-readable benchmark](evidence/benchmark-20.json) |
| Codex development thread | `01a261e1-0d3e-7422-8283-7a27629127e0` |
| Actual private ChatGPT investigation | `tr_2baaafa5-a022-4bb6-bd03-4aed2415b7ea`. Three low-level reads, a sealed trace, and a generated eight-node v2 workflow. [Evidence](evidence/chatgpt-live.json) |
| Actual OpenAI-hosted MCP trace | `tr_35e4caf2-5c9b-4d4f-b802-7ae9c41da715`. This is an application trace ID. Use the Codex ID above in the form’s thread-ID field. |
| ChatGPT and Work conversation IDs | Private ChatGPT installation and interaction are verified. Copy the conversation ID from its URL for the optional additional thread reference. The Codex thread above meets the published thread-ID requirement. |
| Private GitHub | [freedomfromfiat/myelin](https://github.com/freedomfromfiat/myelin). The published judging checklist does not specify source access. The signed-in form may ask additional questions. No invitations or visibility changes are authorized. |
| Git | Work started on an empty `main` with no initial commit. Run `git rev-parse HEAD` in the delivered checkout for the immutable revision. |

### Project description

Myelin captures the MCP calls an agent actually makes while investigating a failed build. Astra compiles the trace into a typed execution graph. Independent fixtures test the graph before an operator can activate it. A worker then reads fresh CI state, enforces the approved scope and escalates unknown failures. Across 20 held-out synthetic builds, Myelin and a conventional Sol agent each completed 15 tasks, escalated three and denied two. The worker used zero model calls. Counting capture, compilation and all fallback investigations, Myelin delivered 3.89 times as many correct completions per 1,000 billed tokens on this sample. [Artifacts and measurements](evidence/benchmark-20.json)

### What judges can inspect

- **User value.** Execute an unfamiliar build ID and follow the persistent receipt back to the graph, version and trace. Change repository scope and watch the next request return `DENIED`. [Verified browser interaction](evidence/panel-qa.json)
- **MCP.** Real MCP clients discovered typed tools, called the synthetic CI adapters, read a native resource and negotiated Streamable HTTP and MCP 2026-07-28. The operator surface advertises MCP Events. A public HTTPS receiver verified a challenge and signed retry. [Hosted calls](evidence/hosted-mcp.json) · [Event evidence](evidence/event-delivery.json)
- **Plugin Extension.** The official OpenAI Extensions SDK registers a thread entrypoint. The panel renders the generated graph and source, reviews exact approvals, changes scope and retrieves persisted results. The reference-host video shows those controls in use. The private ChatGPT panel fetched its state through the app-only bridge and executed B-104. [Live host receipt](evidence/chatgpt-live.json) [Recording](submission/myelin-demo.mp4)
- **Dot.** The implementation supports subscriptions, repository filters, expiry, disconnection, signed delivery and replay suppression. The recorded delivery reached an independent receiver, which triggered a real Astra review tied to the execution. [Receiver-triggered review](evidence/event-investigation.json) Credit a live Dot investigation only after the workspace shows a Dot-authored follow-up. [Dot prompt](DEMO.md#exact-chatgpt-prompts)
- **Technical execution and originality.** Two materially different observed traces produced different executable operations. A deliberately faulty candidate failed independent validation. Six independent database connections racing reviewed requests produced one incident. Codex built the server, compiler, benchmark and demonstration. Sol generated the observed tool calls and Astra produced the actual graphs and bounded exception advice. [Two fresh compilations](evidence/live-mcp-demo.json) · [Rejected graph](evidence/rejected-candidate.json) · [Tests](evidence/tests.tap)

## Organizer checklist

- [x] Prepare a one-minute recording with a voiceover and a reproducible live demonstration. The video labels its reference host. Its receipts and exact runtime are recorded. [Media verification](evidence/recording.json)
- [x] Collect the Codex development thread ID, measured benchmark, generated artifacts and test evidence.
- [x] Prepare a private plugin ZIP, local marketplace and tested HTTPS MCP endpoint.
- [x] Install Myelin in **ChatGPT → Plugins → + → Add custom MCP server**. Enter the paired Myelin HTTPS configuration, review permissions, choose **Create as a plugin**, then install from **Personal**. Run the B-101 prompt and save the trace ID and ChatGPT thread ID. [Connection details](README.md#connect-chatgpt)
- [x] Open the native panel in ChatGPT and execute B-104. [Live verification](evidence/chatgpt-live.json)
- [ ] For Dot-specific evidence, create the monitor on the paired operator connection, trigger a fresh unknown build, then save the actual Dot’s investigation and Work conversation ID.
- [ ] If bundling the registered ChatGPT connection, run `npm run plugin:package -- HTTPS_MCP_URL CONNECTION_ID` with the real `plugin_asdk_app_…` ID.
- [ ] In the signed-in form, add all participating team members, upload the MP4 and paste the project thread IDs. Review the form and submit **one** entry by **4:00 p.m. Pacific**. Publication and form submission remain with the team. [Official form](https://cerebralvalley.ai/e/openai-built-for-chatgpt-sf-hackathon/hackathon/submit)

The rubric gives equal weight to user value, use of plugins, technical execution, and originality and live demo. The materials above distinguish the hosted OpenAI API client, the reference-host panel, the independent webhook receiver and the user’s ChatGPT workspace. [Judging rubric](https://built-for-chatgpt-dec-2026.openai.chatgpt.site/#measure-demo-and-submit)
