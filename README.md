# Myelin

**Reason once. Execute at scale.**

Yesterday an agent investigated a failed software build. Today another build fails. Myelin can turn the first investigation into tested software, ask where it may run, and use it on the next build. A familiar case gets a checked answer. An unfamiliar one goes back for investigation. Missing permission stops the run.

**Try a build.** Start Myelin locally and open `/try`. Choose B-104, B-103 or B-106 to see a completed investigation, an unfamiliar failure, or a permission denial. Each run reads current synthetic CI records and saves its outcome. [Run locally](#run-locally) · [Product films](DEMO.md)

## Start with one question

> Show me why Myelin exists. Give me a problem to solve, teach AI how to handle it, and then show me what happens when the same kind of problem comes back.

Select Myelin in a new ChatGPT conversation. If you installed the launch version, select **Refresh** on its existing ChatGPT Plugins connection first. The experiment gives you a case, follows the investigation, and asks whether you want to make it repeatable. It has its own data and permissions. [The 60-second and three-minute demonstrations](docs/first-experience.md)

## In ChatGPT

In a conversation with the private Myelin plugin, try these prompts.

- **“Investigate failed build B-101 from scratch and let me watch.”** Follow the observed reads from the build record to the signature and incident.
- **“Can you make this investigation repeatable?”** Inspect the generated program and its independent tests. Choose where this version may read records, review the terms and approve them.
- **“Use the approved procedure on B-104.”** See the outcome, current-state check and worker model-call count. Expand the record to follow the actual branch.
- **“What has Myelin learned?”** Choose a version to review its source and the outcomes recorded in the shared workspace.

ChatGPT decides which offered tool to call. Myelin enforces the version and permissions on the server. The panel uses the official MCP Apps bridge and OpenAI thread entrypoint. [Installation, permissions and recovery](docs/operator.md)

## Run locally

Use Node 24.16 or later. Install Git LFS to retrieve the recordings. In a fresh checkout, the following prepares an isolated synthetic workspace, verifies archived generated artifacts, activates the replay fixtures as its local operator, and leaves the genuine ChatGPT v2 candidate awaiting review.

```sh
git lfs pull
npm ci
export MYELIN_DB=.myelin/local-guide.sqlite
npm run prepare-demo -- --chatgpt
npm start
```

Open `http://127.0.0.1:4317/try`. In another terminal use the same database to open the interactive reference host.

```sh
export MYELIN_DB=.myelin/local-guide.sqlite
npm run doctor
npm run console
```

Replay and approved runs need no model key. A fresh generation uses the OpenAI Responses API. Use the server environment and the settings in [.env.example](.env.example). The application ledger reserves estimated cost before requests and enforces a $25 ceiling. Separate Codex usage is outside that ledger.

## What was measured

On 20 held-out synthetic builds, individual Sol requests used 58 model calls. The compiled worker used zero additional calls, completed 15 cases, escalated three and denied two. The optimized lifecycle including learning and exception review cost an estimated $0.045202 against $0.086182 for individual requests. A one-call queued Sol batch was cheaper at $0.009923. Handwritten automation ran faster locally. [Benchmark methodology and raw measurements](PERFORMANCE.md)

A separate local stress test persisted 10,000 receipts in 5.315 seconds on one M1 Pro. It repeated 20 distinct cases and recorded 7,500 completions, 1,500 unresolved escalations and 1,000 denials. This measures the launch worker. The later product release added bounded step evidence to receipts. [Launch runtime measurements](evidence/runtime-prepared.json)

The product review includes browser screenshots, a fresh API-backed investigation, independent tests, scope changes, accessibility checks and the boundaries of native-host verification. [Experience review](docs/experience.md) · [Engineering and security](docs/engineering.md)

## Hosting

Myelin can run on your own machine. The guided ChatGPT experience also needs an operator-managed HTTPS deployment. The original temporary endpoint is offline. [Operator guide](docs/operator.md) · [Engineering reference](docs/engineering.md)
