# Myelin performance and judging evidence

## Three claims for the keynote

| Headline | Measurement | Conditions and limits |
| --- | --- | --- |
| **The second investigation can run without a worker model call.** | Across 20 held-out synthetic builds the conventional Sol agent made **58 calls** and the compiled worker made **0**. Both completed **15/20**. Both escalated three and denied two. On the 15 completed cases alone the agent used 45 calls, 24,561 input and 1,884 output tokens. | The worker read fresh state through 51 domain calls across all 20. ChatGPT host inference is unobservable. Handwritten automation also used zero model calls. A fully batched Sol agent scored 20/20 in one call. [Original rows](evidence/benchmark-20.json) · [ChatGPT-derived graph](evidence/benchmark-chatgpt-v2.json) · [Bulk comparator](evidence/batched-agent.json) |
| **One ChatGPT-derived workflow persisted 10,000 correct decisions in 5.315 seconds.** | **1,881 executions/s**, median **9.07 ms**, P95 **12.81 ms**, P99 **18.00 ms**. Reopening the database verified all 10,000 receipts, including 7,500 completed, 1,500 unresolved, 1,000 denied. Zero incorrect outcomes and zero incident writes. | Apple M1 Pro, 16 concurrent in-process executions, one local SQLite WAL database, 20 distinct held-out builds repeated with fresh event IDs. This measures the governed runtime. ChatGPT and network latency are outside the measurement. [Run](evidence/runtime-prepared.json) · [Per-execution samples](evidence/runtime-prepared-samples.csv.gz) |
| **Behavior changed with the observed procedure, and validation caught a plausible mistake.** | A three-read investigation generated an eight-node triage graph. A two-read investigation generated a five-node graph that classifies without incident lookup. Both passed **11/11** validation cases and matched **20/20** respective held-out outcomes. A structurally valid graph with one branch reversed failed **6/11**, stayed in draft and could not activate. | A real Astra call generated each graph. The negative candidate was an intentional test mutation. Finite fixtures bound the evidence. [Graphs and compilation costs](evidence/amortization.json) · [Classification results](evidence/frontier-resilience.json) · [Negative candidate](evidence/rejected-candidate.json) |

## Cost and outcome comparisons

An individual request asks for one build investigation. The conventional agent can parallelize independent tools and reuse its discovery catalog. The bulk alternative receives fresh authorized evidence for multiple queued requests and makes one structured model call. The handwritten comparator implements the complete known decision procedure. All use the same synthetic repository policies and independent expected outcomes.

| Method | Sample | Completed / matching dispositions | Model requests | Estimated API cost |
| --- | ---: | --- | ---: | ---: |
| Independent requests, Sol, low effort | 20 | 15 / 20 | 58 | $0.086182 |
| Replication of Sol individual requests | 20 | 15 / 20 | 59 | $0.087414 |
| Compiled v2 recurring worker | 20 | 15 / 20 | 0 | $0.000000 |
| Handwritten comparator | 20 | 15 / 20 | 0 | $0.000000 |
| Original v1 lifecycle with general Astra reinvestigations | 20 | 15 / 20 | 13 | $0.084170 |
| Same v1 lifecycle with bounded Astra reviews | 20 | 15 / 20 | 7 | $0.045202 |
| Sol, all builds supplied in one bulk job | 20 | 15 / 20 | 1 | $0.0099225 |
| Astra, all builds supplied in one bulk job | 20 | 15 / 20 | 1 | $0.039690 |
| Astra individual requests, compiler model, low agent effort | 6 | 4 / 6 | 17 | $0.099176 |
| Astra bulk job, compiler model, low or medium effort | 6 per run | 4 / 6 per run | 1 per run | $0.016544 per run |

Each 20-build arm returned three unresolved escalations and two correct denials. The six-item sample included one of each. Zero fallback tasks were resolved. Both full-batch calls used zero provider-reported cached input tokens. The 20-item Sol batch took 7.75 s and requires all inputs to be available together. Across historical and new arms the provider reported no cached tokens, so these runs cannot estimate a prompt-cache speedup. [Original](evidence/benchmark-20.json) · [Replication](evidence/benchmark-20-repeat.json) · [Batch rows, reasoning settings and usage](evidence/batched-agent.json)

The initial Sol discovery trace cost $0.004594. The v1 Astra compilation cost $0.026440. Validation consumed zero model tokens. Retaining these measured one-time charges and replacing general reinvestigations with three measured, evidence-bound Astra reviews ($0.014168 total) reduced lifecycle cost **47.55%** against individual Sol. Correct completions per 1,000 billed tokens rose from **0.4443** to **3.4941**, a **7.86×** ratio. The three reviews each recommended inspecting runner diagnostics. Every case stayed open. The real ChatGPT v2 compile cost $0.026400. Its host-side capture tokens are unavailable. [Routed receipts and paid calls](evidence/routed-lifecycle.json) · [ChatGPT compilation](evidence/chatgpt-live.json)

## Amortization

The 20-item figures below combine measured charges. Larger counts project the observed 75% known, 15% unfamiliar, 10% denied mix and a single unchanged graph. Dollars cover model APIs. Hosting, electricity and human maintenance are additional. [Calculation and sensitivity grid](evidence/amortization.json)

| Tasks | Individual Sol | Original lifecycle | Bounded-review lifecycle | Sol full-batch unit rate |
| ---: | ---: | ---: | ---: | ---: |
| 20 | $0.08618 | $0.08417 | $0.04520 | $0.00992 |
| 50 | $0.21546 | $0.16387 | $0.06645 | $0.02481 |
| 100 | $0.43091 | $0.29671 | $0.10187 | $0.04961 |
| 1,000 | $4.30910 | $2.68783 | $0.73943 | $0.49613 |
| 10,000 | $43.09100 | $26.59903 | $7.11503 | $4.96125 |

At that mix, the modeled break-even against individual Sol moves from **19 to 9 requests**. Against continuously full Sol batches the bounded review charges alone exceed the batch charge, so there is **no break-even at this mix**. The 50-item bulk row prorates a 20-item unit rate. Batch discounts beyond the measured requests are unknown.

At 10% denials, the general fallback loses its recurring cost advantage above approximately **24.3% unfamiliar inputs** using the observed per-outcome prices. The bounded route approaches parity near the top of the feasible novelty range. The runtime separately exercised actual 100-request distributions at 0%, 5%, 15%, 40% and 80% unfamiliar. Only the three original distinct unknowns received paid reviews. Model-only break-even is unchanged when all model prices fall uniformly. Fixed maintenance costs then matter more. The grid includes full reacquisition every 10, 50, 250 and 1,000 tasks, price factors 1, 0.5 and 0.1, and assumed per-version maintenance of $0, $0.01 and $0.10. [Actual routing mixes](evidence/frontier-resilience.json) · [Model and assumptions](evidence/amortization.json)

## Runtime and failure testing

In a 100-run single-request profile, 1,095 grant reads took 6.79 ms and 700 capability reads took 7.92 ms. The optimized SQLite adapter retains at most 128 parameterized prepared statements per connection. Every execution still reads current rows, verifies graph integrity and policy, and commits its receipt. The same SQL groups took 3.38 ms and 3.53 ms after the change. In the 10,000-run comparison, throughput rose from 1,498 to 1,881 executions/s. The two sequential runs provide descriptive evidence on this machine. [Before](evidence/runtime-initial.json) · [After](evidence/runtime-prepared.json)

The 1,000-run sweep measured 1,636, 1,846, 2,023 and 1,663 executions/s at respective concurrency 1, 4, 16 and 64. Tail latency increased at 64. The 10,000-run process sampled 221.3 MiB peak RSS, used 4.04 s user CPU and 0.97 s system CPU, and produced about 10.9 MiB of SQLite files after reopening. In the matched serial 1,000-request stdio comparison, the generated worker ran at 1,221 requests/s and the handwritten implementation at 1,034. The initial 20-item handwritten median was faster. Neither ordering establishes a general advantage over handwritten code. [Timings and resource counters](evidence/runtime-prepared.json) · [MCP discovery, trace, replay and receipt timings](evidence/phase-profile.json)

One thousand deliveries of one logical request resulted in **one receipt**. One hundred distinct event IDs concerning one incident produced **one business operation**, 100 authorization receipts, zero duplicate writes, and recovery after a simulated lost acknowledgement. A separate real race used six SQLite connections. Revoking access blocked both replay and a new request. The regression suite also exercises stale approvals, tampered graphs, changed schemas, malformed inputs, postconditions, log injection, cancellation, unknown write outcomes and four-attempt delivery exhaustion. [Persisted results](evidence/frontier-resilience.json) · [Regression transcript](evidence/tests.tap)

## Questions from judges

- **What does Myelin add to skills and programmatic tool calling?** A skill can convey the procedure and programmatic tools can execute or batch it. Myelin starts from recorded MCP interactions and produces the inspectable, typed program with provenance, negative validation evidence, an approved scope and per-run receipts. The strong programmatic baseline is included above.
- **What changes when access changes or an unfamiliar condition appears?** Current grants and scope are checked before and during dispatch and again when committing. Unknown signatures produce structured exceptions. A bounded investigator can recommend a next step. A review cannot promote a version, grant access or turn uncertainty into success. [Policy and runtime](src/capabilities.ts) · [Investigator](src/exception.ts)
- **What happens after an ambiguous write?** The synthetic adapter reconciles a stable business-operation ID with authoritative state. If it cannot reconcile, the result is UNKNOWN. The demonstrated uniqueness boundary is one SQLite system. Other systems require their own write and reconciliation contracts. [Implementation](src/approval.ts)
- **Which integrations are native?** The private ChatGPT OAuth installation, MCP tools, catalog, resource request, app-only refresh and v1 B-104 panel receipt are recorded. The video uses a reference host to show the actual ChatGPT trace and generated v2 graph. Native v2 consent and a Dot-authored investigation each require their own evidence. The signed independent receiver demonstrates actual Events transport and a separate model response. [Host](evidence/chatgpt-live.json) · [Transport and receiver](evidence/event-investigation.json)
- **What scales beyond CI?** The interpreter accepts a bounded acyclic grammar. Another domain would need typed, authorized adapters, fresh postconditions and an independent oracle. SQLite writes and one host constrain this deployment. Multi-tenant identity, durable hosting and integration-specific reconciliation would be prerequisites for broader deployment. [Architecture](README.md)

## Reproduction

Run `npm ci`, `npm run check` and `npm test`. From the checkout, `node scripts/frontier-runtime.ts local`, `node scripts/frontier-resilience.ts` and `node scripts/frontier-phases.ts` create disposable databases and require no model key. `node scripts/frontier-batch.ts` and `node scripts/frontier-routing.ts` make billable calls through the capped ledger. `node scripts/frontier-economics.ts` recomputes projections from the archived measurements. Use a disposable checkout to preserve the attached observations. The protected runtime revision is `9f71bb7d3960d265d5724c39f2490dd091dec2e9`. The prepared-statement runtime and scale harness are in `79d0232ea7f8e8463728829c11ba0e66d1caf995`. For the before case, use the latter revision’s runner with the former revision’s runtime. The original API measurements preceded the first local commit. [Commands, runner fingerprints and measurement revisions](evidence/experiment-index.json)
