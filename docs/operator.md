# Operate Myelin

## Connect ChatGPT

The private demo is already registered. In its ChatGPT conversation, ask **“Open Myelin and show me what it learned.”** Choose **Investigate failed software builds · v2** to inspect the recorded B-101 investigation. The historical ChatGPT trace and its immutable program are separate from later operator approvals.

For a new authorized installation, use **Plugins → Add custom MCP server**. Enter **Myelin**, choose **HTTPS**, and use `https://genres-communities-boulder-hill.trycloudflare.com/operator/mcp`. Select **OAuth** and dynamic registration. Leave client ID and secret empty. Use **Create as a plugin** and install it from Personal. Enter the five-minute single-use pairing code on Myelin’s consent page. Obtain it in the operator terminal with `npm run operator -- pairing`. A mistyped code can be replaced in the same unexpired window. An expired connection request needs a fresh Connect action in ChatGPT. [Official ChatGPT connection guide](https://developers.openai.com/plugins/deploy/connect-chatgpt)

The paired identity is a shared synthetic operator. It can read authorized demo repositories, capture investigations and request billable compilation and exception review. It can propose access changes. Applying a change requires the operator’s separate approval. The grant lasts up to four hours. Disconnect the plugin in ChatGPT, or run `npm run operator -- disconnect` in the server terminal and choose the specific grant. Keep pairing codes out of chats, recordings and issue reports.

## Approve and use a procedure

1. Open the version you want. Read the independent test results.
2. Choose the repositories this version may read. Select **Review and approve**. In the paired browser, verify the version, repositories and action. Choose **Approve and apply change**.
3. Return to the panel. **Ready to use** and the displayed repositories come from the server. **Check approval** reads the latest state if the browser did not return focus.
4. Enter **B-104** and select **Run investigation**. Under an atlas approval, B-104 is a dependency mismatch with a recommendation to open an incident. B-103 needs investigation. Under beacon-only access, B-104 is denied.
5. Open **Manage permissions** to narrow access or remove permission. Every change requires review. For raw terms, expand **Exact authorization terms** on the approval page. A recommendation and permission to create an incident are separate decisions.

To see a first investigation as it happens, ask **“Investigate failed build B-101 from scratch and let me watch.”** ChatGPT can open the panel with the investigation ID and perform its reads. **Create and test procedure** generates a draft with the configured model, then checks it against independent cases. A failed test leaves it in draft. An open panel refreshes while following that investigation or awaiting a permission decision. Refresh manually to resume following after the bounded watch period.

## Check availability and recover

Run from the repository root with Node 24.16 or later.

```sh
npm run doctor
npm run doctor -- --public
npm run operator -- list
npm run operator -- connection
```

The doctor reads health, the public example, showcase, protected-route challenge and the advertised conversation resource. Connection diagnostics retain route, time, method and status. Keep the private database, grant state, webhook key and canonical origin together on the original host. The development bills ledger is separate from the application data.

| What you see | What to do |
| --- | --- |
| Tunnel or server unavailable | Check the local doctor first. If local fails, start `npm start` in the original checkout. If only public fails, inspect the existing tunnel. |
| Connection expired | Reconnect from ChatGPT. Enter a current code on the consent page. Reuse the paired browser for approval. |
| Stale or expired approval | Refresh the panel, inspect the latest version and create a new review. |
| Awaiting tests, testing failed, tool changed | Inspect the recorded tests and source. Generate a corrected version and validate it. |
| No procedure or trace | Ask ChatGPT to investigate a known build from scratch. Open Myelin with that investigation and its recorded reads. |
| Delayed compilation or interrupted connection | Open the recorded investigation. A saved program can be tested separately. A recorded start without a finish is unconfirmed. Check the application ledger before requesting another billable generation. |
| Run result not received | Refresh and check execution history. The open panel reuses the request identifier after a transport error for the same build and version. After reopening, check history before issuing a new run. |
| Unknown signature or a failed check | Use the execution ID to request a read-only investigation. The worker leaves it unresolved. |
| Access denied | Check actor access, selected immutable version and repository permission. Only an operator can change scope. |
| Cancelled or partially executed | Inspect recorded steps. Already committed changes require reconciliation. |
| Ambiguous synthetic incident write | Run `npm run operator -- reconcile PREVIEW_ID` with the original preview ID. The service compares the saved operation and authoritative incident. An uncertain result stays UNKNOWN. |
| Exception event did not arrive | Inspect the subscription’s resource, grant, expiry and outbox history locally. Retries reuse the event ID. Terminal outcomes and an HTTP acknowledgement do not establish agent completion. |

The local fallback runs the same MCP Apps bridge and real backend with an isolated database. It works without ChatGPT or a tunnel.

```sh
export MYELIN_DB=.myelin/local-guide.sqlite
npm run prepare-demo -- --chatgpt
npm run console
```

## Deployment and rollback

The live Node service listens on loopback port 4317. The existing Cloudflare quick tunnel forwards HTTPS there. Restarting that tunnel can change the hostname, which also changes the OAuth issuer. Keep it running. A replacement origin requires updating the private canonical-origin configuration, restarting Node and reconnecting the private plugin. A stable named HTTPS deployment with persistent SQLite storage and backed-up secrets would remove this dependency. No managed host has been provisioned.

The pre-deadline tag is `release/hackathon-launch-2026-12-10`. From the original project directory, prepare a separate fallback checkout while the service stays online. The archived launch movies are local files.

```sh
git worktree add --detach /private/tmp/myelin-launch-rollback release/hackathon-launch-2026-12-10
npm --prefix /private/tmp/myelin-launch-rollback ci
npm --prefix /private/tmp/myelin-launch-rollback run panel:build
cp submission/myelin-launch.mp4 submission/myelin-demo.mp4 /private/tmp/myelin-launch-rollback/submission/
lsof -nP -iTCP:4317 -sTCP:LISTEN
```

If rollback is needed, stop the identified Node listener in its own terminal. Keep the tunnel process running. In the original project directory run `node /private/tmp/myelin-launch-rollback/src/boot.ts`. In a second terminal run `curl -fsS http://127.0.0.1:4317/health` and `curl -fsSI https://genres-communities-boulder-hill.trycloudflare.com/showcase`. Reopen the panel in the paired ChatGPT conversation and inspect the saved B-101 trace. The server's working directory preserves the original private configuration, database, ledger and vault. The launch source reads its own compiled panel and movies. The newer experiments stay on disk for the product release. To switch forward, stop only the fallback listener, use `npm start` in the original checkout and run `npm run doctor -- --public`.

For a support report, provide the approximate time, build ID, version, execution ID and the doctor’s failed check. Share no codes, cookies, tokens or raw databases. The repository owner operates this demo.
