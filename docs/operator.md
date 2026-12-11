# Operate Myelin

## Connect ChatGPT

Start the service with the local setup in the README. For a ChatGPT connection, provide an HTTPS origin that you operate and set `MYELIN_PUBLIC_ORIGIN` to that origin before starting the server. Run `npm run doctor -- --public` to check it from outside the local process.

In **Plugins → Add custom MCP server**, enter **Myelin**, select **HTTPS**, and enter your configured origin followed by `/operator/mcp`. Choose **OAuth** with dynamic registration and leave the client ID and secret empty. Choose **Create as a plugin** and install it from Personal. Run `npm run operator -- pairing` in the operator terminal. Enter the five-minute, single-use code on Myelin’s consent page. A mistyped code can be replaced while the same connection request is valid. If it expires, start a fresh Connect action in ChatGPT. [ChatGPT connection guide](https://developers.openai.com/plugins/deploy/connect-chatgpt)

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

## Deployment and recovery

Myelin listens on loopback port 4317 by default. The previous temporary public endpoint is offline. A ChatGPT deployment needs a reachable HTTPS origin, a persistent database and the same vault across service restarts. Changing the origin changes the OAuth issuer. Reconnect the private plugin and review its advertised tools after a change.

The [local reader package](../packages/myelin-plugin.zip) connects to the loopback MCP endpoint. To build a paired package for a configured deployment, run the following in the server environment.

```sh
npm run plugin:package -- "$MYELIN_PUBLIC_ORIGIN/operator/mcp"
```

The generated ZIP is in `.myelin/packages/`. The public reader and the paired operator use separate MCP endpoints. Only an operator can grant permission to a procedure.

Before an upgrade, back up the database using SQLite’s backup API and save the vault and configuration separately with restricted permissions. Test the release against a copy. To roll back, stop the Myelin listener, start the previous known-good revision with its compatible data and original origin, then verify health, MCP discovery and the paired panel. Run `npm run doctor` to check local service health.

For a support report, include the time, build ID, program version, execution ID and failed diagnostic. Keep credentials and private databases local.
