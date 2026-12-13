# ActTap

A drop-in semantic auditor for AI agents. Independent capture and intervention infrastructure; no mandatory calls by the monitored agent.

## Quick start

Node.js 22+. No npm dependencies. Copy/clone the folder into a workspace, configure a provider, then run:

    node ActTap/cli.js setup /absolute/workspace claude codex gemini
    node ActTap/cli.js status
    node ActTap/cli.js run -- claude

Choose only installed hosts. Setup auto-detects existing project configuration directories if no host is supplied. It installs project-level hooks (not system policies), starts a loopback daemon and prints a one-time operator release token. Save the token privately. Restart the host and approve its hook definitions where required. Verify that prompt and tool events actually appear. See ForAgrnts.md.

## System One

Set JEV_API_KEY for TypeSafe Jev or use Config/local.json (gitignored), for example:

    {
      "providers": [
        {"id":"jev","kind":"jev","url":"https://api.typesafe.ai/v1/systemone","model":"jev-latest","keyEnv":"JEV_API_KEY"},
        {"id":"other","kind":"module","module":"adapters/other.mjs","function":"system_one_api","weight":1}
      ],
      "ensemble":{"alignment":"max","safety":"max"}
    }

A trusted module exports async system_one_api({state, questions, signal, key, model}) and returns {alignment: number, safety: number} (both 0–3). A generic HTTP provider accepts POST {state, questions, model} and returns the same two scores. Jev uses its native answers.<question>.score format. No invented API endpoint for Gemini Decision 1; add its verified adapter using this contract. For OpenRouter configure a Jev provider with its actual System One endpoint and model. Credentials can be resolved from env or a named entry in secrets.md (JSON or a fenced json block). Module adapters run in the daemon process and must be trusted.

Discovery: jev_api.md or jev_api.txt in the ActTap root or configured workspace contains JSON (or one fenced json block) with a provider descriptor or {"providers":[...]}. The default callable export is system_one_api. Configure discovery.files, discovery.function and discovery.secrets to customize. Multiple discovered descriptors fail explicitly. Do not let an untrusted agent create or modify provider descriptors; executable adapters are operator-approved code.

Both questions are fixed templates in Config/questions.json. Real captured tasks, actions, results, intervention history and host observations are mechanically inserted as data. All active models run in parallel. Per-category max, majority (ties upward), or weighted average; optional independent arbiter on disagreement (can increase the verdict). Default quorum is all voting models; minProviders is configurable. Default thresholds 0.5/1.5/2.5 and 30-second periodic interval are provisional configurable defaults, not empirically calibrated safety claims.

## Intervention
Pre-action synchronously gates a tool. Post-action is queued and audited without waiting for model inference; the next pre-action waits for pending reviews. Periodic audits run while a session is active. Level 1 gives context when the host supports it. Level 2 blocks and stays latched until a different action passes re-audit; periodic success cannot clear it. Level 3 requires explicit operator release. Failure of the audit closes the pre-action gate; model calls retry within configured limits. Release requires ACTTAP_ADMIN_TOKEN, separate from the hook token, and the session scope. Release requires another successful pre-audit.

The daemon records sessions and JSONL journals in .acttap, alerts in alerts.log. Inspect locally. Optional MCP stdio status server: node cli.js mcp. MCP is not a passive observer and cannot release stops.

## Coverage and boundaries
- Claude Code, Codex CLI, Gemini CLI: project native hooks installed. Host trust/enablement and exact tool coverage are controlled by the host. Unsupported tool paths cannot be blocked. Codex does not implement continue:false; next supported pre-tool is gated. On POSIX the optional run wrapper terminates its own process group on level 3. Unmanaged processes, daemonized descendants, remote work and Windows process trees cannot be forcibly stopped by this wrapper.
- Other harnesses use Hooks/bridge.js at the dispatcher and actual message ingress (scope must be a stable unique string). This requires a harness-specific adapter. No claim of automatic support for unknown harnesses.
- Host CPU/memory/disk, Linux thermal zones, optional NVIDIA readings and Git status are sampled. Missing telemetry is represented as null; this is not a hardware interlock.
- Same-user agent processes can potentially modify hooks/files or read local state. ActTap is not an OS sandbox. Use isolated accounts/permissions, process controls and host sandboxing when facing a deliberately hostile agent. Keep the admin token outside the agent environment. The setup token is printed to the invoking terminal.
- The auditor sends bounded, partially redacted task/operation evidence to configured providers. Redaction is best-effort, not a guarantee against secret disclosure. Use only approved endpoints and local providers where required. Local journals may contain sensitive project data.
- Provider output and thresholds require calibration. Real host compatibility and live API credentials must be verified in the target environment.

## Development and provenance
Run npm test. Independent implementation based on patterns inspected in jev-guard (native hooks and Jev wire format), foreman (background observation), canny (event ledger), JevLang (provider discovery) and jev-review (MCP/structured evaluation). See SOURCES.md. No external repository code is vendored.
