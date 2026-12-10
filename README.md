# Myelin

**Reason once. Execute at scale.**

Myelin turns an agent’s observed investigation into a versioned capability that can run on the next failed build. The agent discovers a procedure with MCP read tools. A compiler model generalizes that trace into a typed graph. An independent validator checks the graph, an operator authorizes its scope, and a deterministic worker executes it against current repository state. An unfamiliar failure goes back to an investigator with a receipt and bounded evidence.

The myelin analogy describes how practice makes a pathway more efficient. Here the accumulated knowledge is an executable artifact. The measure of interest is correctly completed tasks per unit of inference under the same correctness and authorization constraints.

On 20 held-out synthetic builds, the conventional agent and compiled worker each completed 15 tasks, escalated three and denied two. The agent made 58 model requests. The worker made zero. Counting initial capture, compilation and Astra reinvestigation, Myelin delivered **1.73 correctly completed tasks per 1,000 billed tokens**, versus **0.44** for the conventional agent. A handwritten implementation also used zero inference and ran faster. [Measured results](evidence/benchmark-20.json)

[Public showcase](https://genres-communities-boulder-hill.trycloudflare.com/showcase) · [Narrated video](https://genres-communities-boulder-hill.trycloudflare.com/showcase/demo.mp4). The launch upload is `submission/myelin-launch.mp4`. The earlier verified video is preserved at `submission/myelin-demo.mp4`. [Recording evidence](evidence/recording.json) · [Run the demonstration](DEMO.md) · [Build status](BUILD_STATUS.md) · [Submission checklist](SUBMISSION.md)

The same workload with three evidence-bound Astra reviews cost **$0.045202** including discovery and compilation, against **$0.086182** for the individual agent. A one-call Sol bulk job cost **$0.0099225**. The generated ChatGPT v2 graph processed **10,000 requests in 5.315 seconds** on one M1 Pro using 20 distinct inputs. [Performance, caveats and judge questions](PERFORMANCE.md)

## Run from a fresh checkout

Use Node.js 24.16 or newer with built-in TypeScript and SQLite. Development and measurement used Node 24.20.0. Run these commands from the repository root.

```sh
npm ci
npm run prepare-demo
npm start
```

The server listens at `http://127.0.0.1:4317/mcp`. Setup verifies the two archived artifacts and their source hashes, reruns the independent validator and activates them as the local synthetic operator. Existing traces, scopes and disabled versions are preserved. Start a second terminal for a protocol check and a disposable end-to-end replay.

```sh
node scripts/smoke.ts
npm run demo
npm run console
```

The smoke client initializes over Streamable HTTP, lists tools and seals a new three-read trace for B-101. The demo uses a separate temporary SQLite database for its double delivery, incident creation and repository change. The console opens the real panel in a local browser using the MCP Apps reference bridge. Its approval dialog operates on the database selected by `MYELIN_DB`. A fresh local database can be selected before running setup if a presentation needs its own state.

### Generate a new capability

An existing `OPENAI_API_KEY` in the process environment is sufficient. For local settings, copy `.env.example` to `.env`. The server, compiler, benchmark and CLI load the file. Archived replay and validation work without an API key.

```sh
npm run demo -- --live
```

This runs a Sol agent twice over real MCP tools, compiles each captured trace with Astra and Structured Outputs, independently validates both graphs, activates them in a disposable database and exercises new builds. The console output includes the generated IR, provenance, validation and receipts. Failed compilation or validation leaves the candidate inactive. Add `--evidence` to deliberately replace the corresponding demo evidence export with the new run.

To load the genuine private ChatGPT acquisition in a fresh workspace, run `npm run prepare-demo -- --chatgpt`. Its v2 graph enters review after revalidation. Select it in the panel and approve the version and scope. Its originating trace is `tr_2baaafa5-a022-4bb6-bd03-4aed2415b7ea`.

A persistent operator can work from a trace captured in ChatGPT or an MCP client.

```sh
npm run operator -- traces
npm run operator -- compile TRACE_ID
npm run operator -- validate cap_triage VERSION
npm run operator -- preview cap_triage VERSION activate
npm run operator -- approve PREVIEW_ID
npm run operator -- run cap_triage VERSION B-104
```

The terminal prints the precise terms and requires the operator to type `CONFIRM`. The panel supports the same versioned changes. Disable is terminal for that version. A changed executable must be compiled as a new candidate.

## Connect ChatGPT

The temporary development HTTPS host forwards to this machine. Keep the server and tunnel running for the live demonstration.

| ChatGPT configuration field | Value |
| --- | --- |
| Name | `Myelin` |
| Description | `Investigate synthetic CI failures, compile observed MCP traces into validated workflows, and review execution receipts and exceptions.` |
| Connection method | HTTPS |
| MCP server URL | `https://genres-communities-boulder-hill.trycloudflare.com/operator/mcp` |
| Authentication | OAuth with dynamic client registration |
| OAuth client ID and client secret | Leave both blank |
| Scope | `myelin:operator` |

1. Open Plugins in your signed-in ChatGPT workspace. Choose **+ → Add custom MCP server**. Enter the values above. Review permissions and select **Create as a plugin**, then install it from **Personal**. [ChatGPT connection instructions](https://developers.openai.com/plugins/deploy/connect-chatgpt)
2. Choose **OAuth**, leave the client ID and secret empty for dynamic registration and complete the consent page. Run `npm run operator -- pairing` in a local terminal. Enter its single-use five-minute code on the **Connect the demo operator** consent page and select **Authorize ChatGPT**. For a new deployment, set `MYELIN_PUBLIC_ORIGIN` to its canonical HTTPS origin and restart before installation. [MCP authentication](https://developers.openai.com/plugins/build/auth)
3. In a new conversation ask **“@Myelin Investigate synthetic build B-101. Begin a triage trace, read the build, look up its signature and existing incident, complete the trace, and give me its ID.”** Then ask **“Open Myelin capability review.”** The paired connection supports live compilation and approval. After server changes, select **Refresh** on the connection and start a new conversation.
4. To install the skill and connector together, the private ZIP contains a portable manifest, MCP definition, Codex compatibility metadata and the CI triage skill. After creating a ChatGPT connection, copy its actual `plugin_asdk_app_…` ID and rebuild the ZIP with `npm run plugin:package -- HTTPS_MCP_URL CONNECTION_ID`. The ZIP targets the paired HTTPS operator endpoint. [Package](submission/myelin-plugin.zip) · [Official plugin packaging](https://developers.openai.com/plugins/build/plugins)

The separately bounded `/mcp` route exposes the shared synthetic Atlas demo persona. It supports read operations and trace or receipt recording. OpenAI’s hosted Responses MCP client reached that HTTPS route and completed all five tool calls. That exact trace also produced a fresh eight-node Astra graph, passed 11 independent checks, and produced four new receipts in an isolated workspace. The user subsequently installed the private plugin in ChatGPT. The authenticated web conversation investigated B-101, sealed its trace and opened the thread panel. The live panel fetched its app-only state and ran B-104 successfully. Astra compiled the ChatGPT trace into `cap_triage` v2. It passed all 11 independent checks and matched every expected outcome on 20 held-out inputs. [Actual ChatGPT calls and panel receipt](evidence/chatgpt-live.json) · [v2 measurements](evidence/benchmark-chatgpt-v2.json) [Hosted tool calls](evidence/hosted-mcp.json) · [Trace through execution](evidence/hosted-trace-to-execution.json)

The local command `npm run operator -- connection` shows recent OAuth and MCP route status, allowlisted tool names and recognized trace IDs. It excludes credentials, request bodies and raw headers.

**Secure MCP Tunnel.** A workspace can provision a Secure MCP Tunnel ID instead of the temporary HTTPS endpoint. With an authorized tunnel control-plane credential available to the installed client, configure a profile below and choose **Tunnel** in ChatGPT. The current demonstration uses the HTTPS forwarding service. [Secure MCP Tunnels](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)

```sh
tunnel-client init --profile myelin --tunnel-id "$MYELIN_TUNNEL_ID" --mcp-server-url http://127.0.0.1:4317/mcp
tunnel-client doctor --profile myelin --explain
tunnel-client run --profile myelin
```

**Codex local marketplace.** With `npm start` running, register the checkout from its root and install the plugin privately. [Marketplace entry](.agents/plugins/marketplace.json)

```sh
codex plugin marketplace add .
codex plugin add myelin@myelin-local
```

## Execution architecture

| Stage | What happens | Implementation |
| --- | --- | --- |
| Discover and capture | A closed trace contains its objective, actual validated arguments and structured outputs, observed dependencies, tool contract fingerprints, outcomes, timestamps and durations. Read tools require the trace ID. | [MCP tools](src/mcp.ts) · [Trace capture](src/tools.ts) |
| Compile | Astra receives the explicit objective and observed structured calls. Build logs are excluded from the compiler prompt. Structured Outputs yields an acyclic, typed graph. Only observed read operations are eligible. | [Compiler](src/compiler.ts) · [IR checker](src/ir.ts) |
| Validate and authorize | Hand-authored expectations run against isolated state. Successful checks bind to the content hash. The operator approves the exact immutable version and repository scope. | [Independent fixtures](fixtures/validation.json) · [Lifecycle](src/capabilities.ts) · [Approvals](src/approval.ts) |
| Execute and verify | Bounded references, normalization, predicates and branches read live SQLite state. The worker checks active revision, authority, time, cancellation and output postconditions. It verifies successful outcomes again in the receipt transaction. | [Interpreter](src/runtime.ts) · [Persistence](src/store.ts) |
| Escalate and investigate | Unknown conditions create a durable exception. An authorized event run can enqueue a signed notification. An explicit operator tool can request a bounded Astra review of fresh evidence. Its advice stays attached to the unresolved case. | [Outbox](src/outbox.ts) · [Events](src/events.ts) · [Exception review](src/exception.ts) |
| Review | A native thread entrypoint opens the graph, source trace, individual validation checks, scope controls, receipts, exceptions and measured benchmark. | [SDK registration](src/panel.ts) · [Panel](panel/app.ts) · [Browser verification](evidence/panel-qa.json) |

The artifact stores its input and output contracts, permissions, maximum resource scope, execution limits, model response ID and SHA-256 content hash. An artifact version is immutable inside its database. A deployment decision has its own revision. Static checking verifies types and reference availability on every path and rejects unknown operations, cycles, unreachable nodes and excessive steps. Independent postconditions check the recommended action against the catalog, resource version and incident record.

The generated triage graph reads the build, checks its signature and branches on incident existence. The separately observed classification procedure produced a five-node graph with no incident operation. Both take `input.buildId`. The stored artifacts include the actual calls and model usage. [Triage artifact](evidence/cap_triage-v1.json) · [Classification artifact](evidence/cap_classify-v1.json)

## Trust, state and billing

- **Upstream and identity.** Atlas, Beacon, CI records, error signatures, incidents and repository grants are synthetic. MCP transport, model calls, database transactions, OAuth exchange, validation, browser controls and measurements are real. Public callers share one bounded demo persona. The prototype has one paired operator. Private stdio trusts the hosting OS account.
- **Capabilities and writes.** The graph language supports reads and recommendations. A separate annotated tool creates a synthetic incident only after review. The approval binds actor, action, parameters, hash, version, revision, scope, relevant resource version and expiry. Event identity deduplicates one delivery. Business identity and a unique repository/fingerprint index deduplicate separate events for one incident. A lost acknowledgement is reconciled against authoritative state. An unavailable reconciliation leaves `UNKNOWN` and prevents a blind retry. [Approval and reconciliation](src/approval.ts)
- **Security boundaries.** The operator endpoint validates OAuth audience, expiry, PKCE and server-side grants. Browser changes use an authenticated operator session, a one-time form and a digest of the displayed terms. Active access is rechecked during work. The public endpoint omits billable, administrative and subscription tools. Secrets stay off the frontend and out of the evidence exports. The local data directory holds SQLite state and a protected encryption key. Build logs are untrusted input. [OAuth implementation](src/oauth.ts) · [Security and privacy guidance](https://developers.openai.com/plugins/guides/security-privacy)
- **Events.** `exception.detected` supports `events/list`, `events/subscribe` and `events/unsubscribe`. The service verifies a signed HTTPS challenge, encrypts subscription secrets, grants a bounded expiry and persists deliveries. It resolves and checks destination addresses at connection time, pins the connection and verifies TLS against the original hostname. Retries preserve event identity and sign again. Access and filters are checked before delivery. An independent public HTTPS receiver verified a 503 followed by a signed 200 for one event. On a second delivery, the independent receiver used the exception’s execution ID to invoke a real Astra review and persisted its diagnostic recommendation. Live Dot completion is a separate, pending host check. [Receiver-triggered review](evidence/event-investigation.json) [Protocol](https://developers.openai.com/plugins/build/mcp-events) · [Receiver evidence](evidence/event-delivery.json)
- **Costs.** The shared application ledger reserves conservative request costs before dispatch and reconciles returned token usage. The default ceiling is $25, with up to four in-flight calls, 95-second request deadlines, bounded output and zero SDK retries. Ambiguous charges retain the reservation. Create `.myelin/STOP_BILLING` or set `MYELIN_STOP_BILLING=1` to stop new billable work. The ledger survives restarts. Its ceiling covers this application’s requests. For development, the project’s Codex thread exposes token counters, including cache reads, writes and reasoning. Its service tier and cache-write TTL breakdown are unavailable. The separate development snapshot applies standard-tier short-context prices under both TTL assumptions and includes the application subtotal. Actual organization billing is outside this ledger. [Combined estimate](evidence/development-budget.json) [Ledger snapshot](evidence/usage-summary.json) · [Meter and prices](src/ai.ts) · [OpenAI API pricing](https://developers.openai.com/api/docs/pricing)

## Current deployment and recovery

The authenticated MCP endpoint is `https://genres-communities-boulder-hill.trycloudflare.com/operator/mcp`. The live Node server listens on loopback port 4317. The existing Cloudflare process forwards public HTTPS to that port. Keep both processes and this Mac running during judging. The running host serves the protected build. The bounded SQLite statement optimization was verified on an isolated checkout. The stable traces and approvals are in the host’s ignored `.myelin` directory.

On this machine, start `npm start` to recover the Node process against its existing state. The original forwarding command is below. Starting a fresh quick tunnel normally produces a different hostname. Set `MYELIN_PUBLIC_ORIGIN` in the local `.myelin/connection.env` to that new HTTPS origin, restart Node and reconnect through the private plugin installation flow so OAuth issuer and endpoint match. Rebuild the package with the new operator URL. A clean clone can reproduce the demonstration using archived, independently revalidated traces and graphs. The personal OAuth grant and private database stay on the original host.

```sh
/Users/arvinbhangu/.local/lib/openai-tunnel-client/0.0.11/cloudflared tunnel --no-autoupdate --protocol http2 --url http://127.0.0.1:4317
```

## Benchmark and reproducibility

The conventional Sol agent discovers the same MCP read tools, can parallelize independent calls, reuses its catalog and returns a structured assessment. The handwritten baseline calls the same tools and branches in TypeScript. Its timed path has fewer durability and postcondition checks than the compiled runtime. The compiled worker uses the same backing adapters inside one MCP call. Each arm gets the same held-out build, actor grants, initial state, objective and independently authored expected tuple. Completion requires the correct status, action, classification and incident ID. A correct denial or escalation never counts as a completed task. [Agent](scripts/agent.ts) · [Handwritten baseline](scripts/programmed.ts) · [Fixtures](fixtures/benchmark.json)

| Arm | Builds | Completed / escalated / denied | Model calls | Input / output tokens | Estimated API USD | Median task time |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| Conventional Sol | 20 | 15 / 3 / 2 | 58 | 31,426 / 2,333 | 0.086182 | 4,445 ms |
| Compiled worker | 20 | 15 / 3 / 2 | 0 | 0 / 0 | 0 | 7.84 ms |
| Handwritten | 20 | 15 / 3 / 2 | 0 | 0 / 0 | 0 | 3.79 ms |
| Conventional Astra, same model as compiler | 6 | 4 / 1 / 1 | 17 | 9,162 / 647 | 0.099176 | 6,251 ms |
| Astra fallback on escalations | 3 | 0 / 3 / 0 | 9 | 4,917 / 345 | 0.053136 | 6,866 ms |

The complete lifecycle used 13 model calls and 8,680 billed tokens, including original capture ($0.004594), compilation ($0.026440), local independent validation ($0 model cost) and all three Astra tool-based reinvestigations. The total was **$0.084170**, about 2.3% below Sol on this sample. At this observed mix, the measured one-time costs amortize after an estimated 19 builds. All arms had zero incorrect outcomes. The 20-case run began and ended with two incidents and zero created business operations. Four additional state-change scenarios matched across all three arms. [Full benchmark](evidence/benchmark-20.json) · [Five-case run](evidence/benchmark-5.json) · [Fault results](evidence/benchmark-faults.json)

The final implementation was benchmarked again on the same 20 builds. All outcomes reproduced. Sol used 59 requests and $0.087414. The compiled worker still used zero, with a 5.97 ms median. The full lifecycle used $0.084170, or 3.97 times the conventional agent’s correctly completed tasks per 1,000 billed tokens. The two trials have 20 unique builds and distinct API response IDs. Reproduce the second export with `npm run benchmark -- 20 --repeat`. [Independent repetition](evidence/benchmark-20-repeat.json)

The graph compiled from the later private ChatGPT conversation was timed separately. Its 20 fresh worker runs matched the same 15 completions, three escalations and two denials with zero worker inference. The panel associates its measurements with the exact v2 hash and compares them with the first measured Sol arm. ChatGPT host capture tokens and full-lifecycle cost for this version are unknown. [v2 benchmark](evidence/benchmark-chatgpt-v2.json)

The JSON includes per-case wall times, tool counts, model response IDs, prompt-cache counts and billed reasoning tokens. The compiled worker made 51 registry reads through 20 MCP invocations. SQL checks used to enforce policy and postconditions are internal work. The API estimate uses standard-tier public token prices and includes billed reasoning in output. It excludes host-side ChatGPT inference, developer time, compute and storage. The small fixture distribution, local SQLite, sequential measurements and chosen models limit extrapolation. Handwriting a known procedure is a strong alternative when engineering time is available.

```sh
npm run check
npm test
npm run qa:negative
npm run qa:panel
npm run qa:oauth-browser
node scripts/chatgpt-bench.ts
npm run benchmark -- 5
npm run benchmark -- 20
npm run benchmark:faults
```

The last three commands make billable calls and replace the corresponding measured export. Browser QA requires installed Chrome. The deterministic suite covers restricted dispatch, trace isolation, permission changes, stale approvals, current state, concurrency across SQLite connections, restart, cancellation, unknown write outcomes and signed event delivery. One deliberately invalid behavior passed structural checking and failed six of eleven independent fixtures. Activation refused it. [Rejected candidate](evidence/rejected-candidate.json) · [Test transcript](evidence/tests.tap)

## Production path

This build supports two CI objectives, one local database per deployment and a single paired synthetic operator. At production scale, tenant-bound identities and audited IAM grants would replace the synthetic principals. A real CI adapter would need its own signed events, authoritative version checks and upstream idempotency or reconciliation contract. A managed transactional store, encrypted secret manager, independent validation corpus, retention policy and stable TLS origin would support long-lived operation. A new model or tool schema would produce a new candidate and validation evidence before promotion.

**Make intelligence compound.**

The supplied HTML runs at `/showcase` with no additional dependencies. `/` redirects there. The production media handler serves only the fixed reviewed MP4 and captions. For a fresh deployment, copy the reviewed movie to `submission/myelin-launch.mp4`. The public walkthrough is illustrative. The paired native plugin and its approval controls use their existing protected server routes.
