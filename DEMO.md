# Watch Myelin investigate a build

| Recording | Duration | What it shows |
| --- | --- | --- |
| [Product overview](media/myelin-overview.mp4) · [Captions](media/myelin-overview.vtt) | 60 s | Why a repeated investigation can use tested software. Includes measured worker performance, access checks and the cost comparison. The narration uses OpenAI Marin. |
| [Investigation walkthrough](media/myelin-investigation.mp4) · [Captions](media/myelin-investigation.vtt) | 60 s | A real B-101 investigation recorded in ChatGPT, its generated program, operator approval and execution against synthetic CI. The review and execution footage uses the MCP Apps reference host. The narration is synthesized. |
| [Captioned product tour](media/myelin-product-tour.mp4) · [Captions](media/myelin-product-tour.vtt) | 26.878 s | Inspect the program, review permission and watch a familiar case complete, an unfamiliar one escalate, and a restricted one stop. The tour is silent. |

The repository stores the films with Git LFS. After cloning, run `git lfs pull`. When Myelin is running, open `/showcase` for the narrated overview or `/try/watch` for the captioned tour.

## Run the experiment yourself

Start with **“Show me why Myelin exists.”** The guided version gives you an isolated synthetic workspace. You can inspect what was actually observed, decide whether to teach the procedure and approve where it can run. [Conversation, follow-ups and required approvals](docs/first-experience.md)

For the local version, follow the [setup instructions](README.md#run-locally), then visit `/try`. B-104 demonstrates a familiar failure, B-103 an unresolved case and B-106 a restricted repository. The interactive illustration on the showcase is labeled separately from these live synthetic runs.

## Inspect the evidence

The recorded ChatGPT investigation, reference-host UI actions and generated program have separate provenance. The performance report gives both completed-task counts and expected-outcome agreement. [ChatGPT trace](evidence/chatgpt-live.json) · [Guided experiment](evidence/experience/guided-conversation.json) · [Measured comparisons](PERFORMANCE.md)
