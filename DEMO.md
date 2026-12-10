# Demonstrate Myelin in one minute

**Reason once. Execute at scale.** The recording uses the actual MCP Apps reference bridge in Chrome, the actual paired ChatGPT B-101 trace and its generated Astra v2 artifact. Validation, activation, fresh executions and the scope change ran against a disposable database. The recorded webhook delivery came from a separate receiver test. The voiceover is synthesized. 60-second video at local path `submission/myelin-demo.mp4` · [Captions](submission/myelin-demo.vtt) · [Recording receipts](evidence/recording.json)

## Presenter script

| Time | Show | Say |
| --- | --- | --- |
| 0–9 s | Show ChatGPT’s completed B-101 tool calls. The supplied recording opens on that exact stored trace, labeled **ChatGPT · authenticated MCP**. | “Why should an agent rediscover the same procedure? ChatGPT read build 101, classified the failure and found its incident. Myelin captured those calls.” |
| 9–17 s | In **Graph**, select the build node, then the signature branch. The source trace and generated node fields are inspectable. | “Astra compiled that trace into this graph. The build ID is an input. Known signatures branch on current incident state. Unfamiliar signatures escalate.” |
| 17–26 s | Show **Validation**, then the activation preview and operator approval. | “Eleven independent fixtures checked both repositories, unfamiliar signatures and denied access. The operator reviews this exact version and authorizes Atlas.” |
| 26–38 s | Execute B-104. Open its persisted recommendation, then show the measured comparison. | “A new build gets a verified recommendation. Across twenty held-out builds, both systems completed fifteen, escalated three and denied two. Sol made fifty-eight model calls. The compiled worker made zero.” |
| 38–49 s | Change Atlas to Beacon. Open and approve the exact terms, refresh, and execute B-104 again. | “Change the approved repository to Beacon. The same build now returns denied. Myelin enforces the new scope on the server.” |
| 49–56 s | Execute B-108 in Beacon. Open **Receipts**. Show the separately labeled signed event test. If the actual Dot ran, show its investigation and thread. | “A new Beacon fingerprint escalates. In a separate test, a signed event triggered an Astra investigation.” |
| 56–60 s | Display **Myelin — Reason once. Execute at scale. Make intelligence compound.** | “OpenAI is scaling the production of intelligence. Myelin scales its utilization.” |

For a live event whose investigator has responded, replace the receiver sentence with the actual Dot’s evidence. The paired ChatGPT panel also opened the real native resource, refreshed through its app-only tool and executed B-104. [Live ChatGPT evidence](evidence/chatgpt-live.json) [Hosted agent capture](evidence/hosted-mcp.json) · [Event evidence](evidence/event-delivery.json)

## Exact ChatGPT prompts

Start in a fresh conversation with the paired **Myelin** plugin. Complete the private workspace install first. [Installation](README.md#connect-chatgpt)

**1. Capture and compile**

> @Myelin Investigate failed synthetic build B-101. Begin a triage trace. Retrieve the build details, classify the failure, look for an existing incident, and recommend an action. Use the same trace ID for every read and complete the trace. Show the trace ID. Compile that trace into a capability, validate it and show me the generated graph and validation results. Leave activation for my review.

Expected source reads are `read_build`, `lookup_error_signature` and `find_existing_incident`. B-101 has signature `TS2322`, classification `type_error` and existing incident `I-71`. A local operator can use `npm run operator -- compile TRACE_ID` and `npm run operator -- validate cap_triage VERSION` for the private stages. The compiler assigns the next immutable version, so use the version returned in this conversation.

**2. Prove the compiler learned two procedures**

> @Myelin Investigate B-102 with objective classify. Read the build and look up its signature. Complete the trace after the classification. Compile and validate this trace. Show me the generated operations alongside the triage capability.

The archived classification graph has five nodes and no incident lookup. The triage graph has eight. A fresh model run can choose different node names or graphs and must pass the same independent criteria. [Generated triage](evidence/cap_triage-v1.json) · [Generated classification](evidence/cap_classify-v1.json)

**3. Authorize and execute**

> @Myelin Open Myelin capability review. Select the triage version we just validated. Preview activating it for Atlas and show the exact change for my approval.

Approve on the paired browser page or in the local operator terminal. Refresh the panel. Verify **ACTIVE**, the immutable version and **Approved for atlas**. Each execution has its own durable receipt.

> Run that active triage version on previously unseen B-104 with event ID stage-b104-first. Then run it on B-105 with event ID stage-b105-first. Show both persisted receipts, recommended actions and worker model-call counts.

B-104 recommends opening an incident. B-105 links I-71. Both have zero measured worker model dispatches. Those counts describe the worker, while this ChatGPT conversation has its own host inference.

**4. Prove event identity and scope**

> Repeat the exact B-104 request with event ID stage-b104-first. Compare the execution IDs. Preview changing this capability’s scope to Beacon only and show me the approval.

Approve the change. Use a **new** event ID for the next access test.

> Run the same version on B-104 with event ID stage-b104-after-scope. Then run B-108 with event ID stage-beacon-unknown. Show both statuses and the permitted next steps.

Expected outcomes are `DENIED` for Atlas and `ESCALATED` for Beacon’s unknown `PULSE-77`. A preview or stale panel state cannot authorize a write.

**5. Subscribe a real Dot when available**

> Monitor Myelin’s exception.detected event for the atlas repository in this Work conversation. For an unfamiliar build, use the available read tools to investigate, give the execution ID, explain the evidence and recommend a response. Keep unresolved cases open. Permission changes, activation and incident creation require separate operator approval.

Give the Dot the paired operator connection and wait for a successful subscription. Restore the triage scope to Atlas through the approved change flow. Then issue the following in the initiating conversation.

> Run the active triage capability on B-304 with event ID stage-atlas-unknown-304. Show me the execution receipt.

B-304 contains the unknown `NOVA-10` fingerprint. Look for a verified webhook delivery and a subsequent **Dot-authored response citing that execution**. Preserve the Work conversation ID. A delivered webhook establishes transport only. If the same occurrence was already sent before subscribing, B-310 and B-318 are independent unknown Atlas builds. [MCP Events integration](https://developers.openai.com/plugins/build/mcp-events)

## Safe demo controls and recovery

| Need | Reproducible action |
| --- | --- |
| Fast complete replay | `npm run demo` imports both archived generated graphs and independently validates them in a fresh temporary database. The command asserts the expected outputs. |
| New traces and new generations | `npm run demo -- --live` makes actual Sol and Astra requests. It prints both artifacts. Allow model latency before the timed presentation. |
| End-to-end evidence from a hosted agent | `node scripts/hosted-path.ts` compiles the immutable trace in `evidence/hosted-mcp.json`, validates it, approves it as the isolated local test operator and retrieves four new persisted receipts. One billable compilation. |
| Demonstrate business deduplication | `npm run demo` processes `ci-atlas-B104-v1` twice and `ci-atlas-B104-redelivery` separately. Two reviewed synthetic incident previews produce one business operation. A later fresh read links the created incident. [Receipts](evidence/demo.json) |
| Show a real rejection | `npm run qa:negative` swaps the branch destinations in an isolated candidate. Structural checks pass. Six mandatory cases fail and activation is rejected. |
| Inspect the native extension locally | `npm run prepare-demo` then `npm run console`. Select **Graph**, **Validation**, **Overview** or **Receipts**. The scope-control recording starts with a validated candidate. The prepared default workspace starts active. |
| Restore Atlas after the onstage scope change | `npm run operator -- preview cap_triage VERSION scope atlas` and `npm run operator -- approve PREVIEW_ID`. Re-read the approved scope. |
| Handle an uncertain synthetic commit | `npm run operator -- reconcile PREVIEW_ID` reads the business operation and authoritative incident. A read outage leaves the status `UNKNOWN`. |
| Recover a disabled version | Generate and validate a new immutable version, then review activation. For a separate replay, use `npm run demo` or a fresh `MYELIN_DB`. |
| Recover an unavailable HTTPS connection | Keep `npm start` running. Check `node scripts/smoke.ts`, then the same command with the full HTTPS MCP URL. If the temporary tunnel changed, update the canonical origin, restart the server, rebuild the ZIP and refresh or recreate the private ChatGPT connection. |
| Stop new model charges | `touch .myelin/STOP_BILLING`. Existing compiled execution, validation and the offline replay continue. |
| Reproduce the video | On macOS with Chrome, the Samantha voice, `ffmpeg` and `ffprobe`, run `npm run demo:record`. Use `MYELIN_FFMPEG` and `MYELIN_FFPROBE` for explicit binary paths. The recorder asserts media duration, renders the panel through the MCP bridge and saves the actual receipt IDs. |

To trigger and collect a live subscribed Dot test from the paired deployment, use `node scripts/live-dot.ts --trigger --watch`. It waits for an authorized Atlas subscription and suppresses duplicate trigger events. Rerun it after the Dot responds to collect matching MCP read traces.

The ChatGPT acquisition has trace ID `tr_2baaafa5-a022-4bb6-bd03-4aed2415b7ea`. Use `npm run prepare-demo -- --chatgpt` to revalidate and review the same v2 artifact in a fresh workspace.

A hosted OpenAI trace can also be collected with `node scripts/hosted-mcp.ts HTTPS_MCP_URL` while this checkout serves that endpoint. It is billable and writes `evidence/hosted-mcp.json`. To reproduce the independent webhook test, set `MYELIN_CLOUDFLARED` to a working cloudflared binary and run `node scripts/event-proof.ts`. The script runs a temporary challenge receiver, verifies signatures, exercises 503 → 200, unsubscribes and closes the receiver. Append `--investigate` to have the verified delivery itself trigger a bounded Astra review through MCP. [Actual event-triggered investigation](evidence/event-investigation.json) [Live MCP demonstration](evidence/live-mcp-demo.json)

## Numbers to use on stage

- **15 completed out of 20**, with three unresolved escalations and two correct denials in each full-size arm. Zero incorrect outcomes.
- **58 Sol requests versus zero worker requests.** In the first trial median task wall time was 4.45 seconds for Sol, 7.84 ms for compiled v1 and 3.79 ms for the handwritten path. The separately measured ChatGPT-derived v2 had a 1.41 ms worker median.
- **3.89× as many correct completions per 1,000 billed tokens** across the measured full lifecycle as the conventional Sol agent. Capture, compilation, validation and three unresolved Astra fallback investigations are included.
- **$0.084170 full lifecycle versus $0.086182 conventional.** The small cost difference and the measured 19-task break-even estimate depend on the observed exception mix. [Per-case and aggregate results](evidence/benchmark-20.json)

The recording uses the real ChatGPT-derived v2 worker trial and the first measured Sol comparison. The complete lifecycle headline uses the separately measured v1 acquisition, whose worker-side API usage is fully observable. A separate final-code repeat on the same 20 builds produced the same 15 completions, three escalations and two denials, with 59 Sol requests and zero compiled worker requests. [Repetition](evidence/benchmark-20-repeat.json)

The training builds are B-101 and B-102. Independent validation uses B-201 through B-207 plus boundary, permission and malformed cases. B-301 through B-320 are held out for benchmarking. Public MCP schema validation rejects malformed tool arguments directly. Interpreter validation additionally checks the malformed-input outcome. [Validation fixtures](fixtures/validation.json) · [Held-out answers](fixtures/benchmark.json)


## Submission playback and native follow-up

The protected earlier upload is `/Users/arvinbhangu/Desktop/myelin/submission/myelin-demo.mp4`. SHA-256 is `c30b6235ec4771d3326006fcd8f7bd5918f3f50f0200e5439aed836c9cd922b2`. The H.264 video and AAC voiceover each decode for 60.000 seconds. The file is 1,824,084 bytes and has a measured mean audio level of −16.3 dB and a peak of −1.9 dB. The local reference host label is visible. The actual spoken script is in the captions. [Captions](submission/myelin-demo.vtt) · [Receipt provenance](evidence/recording.json)

In the paired ChatGPT panel select **Refresh evidence → CI incident triage · v2 → Activate → Open operator approval → Approve and apply change**. Refresh and execute **B-104** with Atlas approved. Change the repository selections to Beacon alone, select **Review scope change**, approve, refresh and execute **B-104** again. The two receipts should show **SUCCEEDED** and **DENIED**. With Beacon still enabled, **B-108** should return **ESCALATED**. [Portal evidence so far](evidence/chatgpt-live.json)

For the native event test open the Dot conversation in ChatGPT web, with Myelin installed and enabled. In the Work experience use the cloud environment. Send **Monitor Myelin’s exception.detected event for the atlas repository. When an event arrives, investigate its build using Myelin’s read tools, cite the execution ID, explain the evidence, and recommend a response. Leave permissions and incidents unchanged.** The server must record an active, verified Atlas subscription. The local operator can run `node scripts/live-dot.ts --trigger --watch` on the original demo host. A matching subscription triggers one synthetic exception. Record the signed delivery, matching investigation, Dot-authored reply and Work conversation URL separately. [Official MCP Events test sequence](https://developers.openai.com/plugins/build/mcp-events) · [Dots](https://learn.chatgpt.com/docs/dots)

## Public launch video

Use `submission/myelin-launch.mp4` for the form. OpenAI Marin delivers eight Speech API segments at their recorded speed. The visual master named in the handoff was missing, so the release combines the supplied website with recorded reference-host product footage. The original 60-second recording remains intact. [Public video](https://genres-communities-boulder-hill.trycloudflare.com/showcase/demo.mp4) · [Spoken script](submission/myelin-launch.vtt)
