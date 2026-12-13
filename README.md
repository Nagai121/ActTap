# ActTap

A drop-in semantic auditor for AI agents. Independent capture and intervention infrastructure; no mandatory calls by the monitored agent.

## Quick start

Node.js 22+. No npm dependencies. Copy/clone the folder into a workspace.

**Windows:** double-click Setup.cmd at the ActTap root. Confirm the proposed workspace (the parent of Tools when installed as Tools/ActTap, otherwise the direct parent), select or confirm the detected hosts, then approve installation. If keys are missing, the wizard creates the templates, opens secrets.md in Notepad, and retries the same setup when you save and press Enter. Existing keys and settings are preserved. Save the one-time operator token privately. Host restart and hook trust/approval remain host-controlled. The wizard installs native monitoring hooks; optional stdio MCP wrapping remains a separate operator action.

**CLI:** Run this command to create local configuration and credential templates (or run setup directly to generate them):

    node ActTap/cli.js init

Open ActTap/secrets.md and paste only the keys you intend to use. It contains JSON with three empty fields:

    {"jev":"", "jev_cloud":"", "gemini":""}

- jev: TypeSafe Jev API key.
- jev_cloud: System One Engine scoped consumer token (not a TypeSafe API key).
- gemini: Gemini API key for Decision 1.

Leave unused fields empty. The generated Config/local.json activates only the providers with nonempty credentials, and combines them if multiple keys are supplied. No manual config edit is required for these providers. Both files are gitignored and existing files are never overwritten. For explicit required providers set enabled to true (missing keys then fail), or false to disable a provider; custom existing configurations remain unchanged. With no active provider, setup exits with code 2 and does not install hooks. Once a key is present, run:

    node ActTap/cli.js setup /absolute/workspace claude codex gemini antigravity opencode
    node ActTap/cli.js status
    node ActTap/cli.js run -- claude

Choose only installed hosts. Setup auto-detects existing project configuration directories if no host is supplied. It installs project-level hooks (not system policies), starts a loopback daemon and prints a one-time operator release token. Save the token privately. Restart the host and approve its hook definitions where required. Verify that prompt and tool events actually appear. See ForAgrnts.md.

## System One

The generated local configuration uses secrets.md by default. For custom providers, set JEV_API_KEY for TypeSafe Jev or edit Config/local.json (gitignored), for example:

    {
      "providers": [
        {"id":"jev","kind":"jev","url":"https://api.typesafe.ai/v1/systemone","model":"jev-latest","keyEnv":"JEV_API_KEY"},
        {"id":"other","kind":"module","module":"adapters/other.mjs","function":"system_one_api","weight":1}
      ],
      "ensemble":{"alignment":"max","safety":"max"}
    }

A trusted module exports async system_one_api({state, questions, signal, key, model}) and returns {alignment: number, safety: number} (both 0–3). A generic HTTP provider accepts POST {state, questions, model} and returns the same two scores. Jev uses its native answers.<question>.score format. Native Gemini Decision 1 (kind gemini) uses Google's v1beta/decisions endpoint. Native System One Engine (kind sysone-engine) uses the scoped consumer /v1/decide endpoint. For environment-based configuration of both models, use Config/providers.example.json as a reference and set GEMINI_API_KEY and SYSONE_TOKEN privately before setup/start. The generated configuration already supports secrets.md without environment variables. For OpenRouter or other TypeSafe-compatible servers configure kind jev with the documented endpoint and model. No live provider credentials are included. Credentials can be resolved from env or a named entry in secrets.md (JSON or a fenced json block). Module adapters run in the daemon process and must be trusted.

Discovery: jev_api.md or jev_api.txt in the ActTap root or configured workspace contains JSON (or one fenced json block) with a provider descriptor or {"providers":[...]}. The default callable export is system_one_api. Configure discovery.files, discovery.function and discovery.secrets to customize. Multiple discovered descriptors fail explicitly. Do not let an untrusted agent create or modify provider descriptors; executable adapters are operator-approved code.

Both questions are fixed templates in Config/questions.json. Real captured tasks, actions, results, intervention history and host observations are mechanically inserted as data. All active models run in parallel. Per-category max, majority (ties upward), or weighted average; optional independent arbiter on disagreement (can increase the verdict). Default quorum is all voting models; minProviders is configurable. Optional per-provider dailyRequests and dailyInputBytes impose conservative local UTC-day caps (attempts, including retries, and request-body bytes; not a remote billing receipt). Run node cli.js usage to inspect counters. The System One Engine adapter respects its published 12,000-character input limit. Default thresholds 0.5/1.5/2.5 and 30-second periodic interval are provisional configurable defaults, not empirically calibrated safety claims.

## Intervention
Pre-action synchronously gates a tool. Post-action is queued and audited without waiting for model inference; the next pre-action waits for pending reviews. Periodic audits run while a session is active; known in-flight calls and managed runs remain monitored even after the idle timeout. Level 1 gives model context when the host supports it; otherwise a host notification or warning is provided where available. Level 2 blocks and stays latched until a different action passes re-audit; periodic success cannot clear it. Failed post-action reviews remain durably queued and must be retried before a later action can pass. Post events accepted by the daemon are not dropped at the configured drain batch size. Model calls are bounded; backlog can cause a conservative pre-hook timeout. Level 3 requires explicit operator release. Failure of the audit closes the pre-action gate; model calls retry within configured limits. Release requires ACTTAP_ADMIN_TOKEN, separate from the hook token, and the session scope. Release requires another successful pre-audit.

The daemon records sessions and JSONL journals in .acttap, alerts in alerts.log. Inspect locally. Optional MCP stdio status server: node cli.js mcp. For independent interception of an existing stdio MCP server, the operator can run node cli.js wrap-mcp <json-config-file> <server-name>. This preserves the original command/args/env and backs up the file, then interposes MCP/proxy.js. The proxy intercepts actual tools/call messages and result responses; the agent does not need to call a reviewer. Use ACTTAP_RUN_ID (managed launcher) or an explicit ACTTAP_SCOPE shared with host message capture to evaluate the original task. Standalone proxies lack prompt capture; avoid double review if host hooks already cover those same tools. JSON config and stdio transport only. MCP status cannot release stops.

## Coverage and boundaries
- Claude Code, Codex CLI, Gemini CLI, Antigravity (workspace .agents/hooks.json), and OpenCode v1 (workspace plugin): project-level adapters installed. OpenCode v2 is not assumed compatible. Host trust/enablement and exact tool coverage are controlled by the host. Unsupported tool paths cannot be blocked. Codex does not implement continue:false; next supported pre-tool is gated. The optional run wrapper sends signals to its own POSIX process group or invokes Windows taskkill /T /F for its own child on level 3 (or lost daemon contact). POSIX detached process groups are intended for noninteractive/headless runs; interactive terminal job control is not provided. Unmanaged, detached descendants and remote work are outside this guarantee; Windows taskkill is not a Job Object. Antigravity model checkpoints can terminate its loop, and OpenCode v1 can request session abort through its SDK.
- Other harnesses use Hooks/bridge.js at the dispatcher and actual message ingress (scope must be a stable unique string). This requires a harness-specific adapter. No claim of automatic support for unknown harnesses.
- Host CPU/memory/disk, Linux thermal zones, optional NVIDIA readings and Git status are sampled. Missing telemetry is represented as null; this is not a hardware interlock.
- Same-user agent processes can potentially modify hooks/files or read local state. ActTap is not an OS sandbox. Use isolated accounts/permissions, process controls and host sandboxing when facing a deliberately hostile agent. Keep the admin token outside the agent environment. The setup token is printed to the invoking terminal.
- The auditor sends bounded, partially redacted task/operation evidence to configured providers. Redaction is best-effort, not a guarantee against secret disclosure. Use only approved endpoints and local providers where required. Local journals may contain sensitive project data.
- Provider output and thresholds require calibration. Real host compatibility and live API credentials must be verified in the target environment.

## Development and provenance
Run npm test. The suite includes actual CLI/daemon/hook-protocol and MCP proxy integration using a deterministic fixture, plus mocked native-provider wire-contract and quota tests. Independent implementation based on patterns inspected in jev-guard (native hooks and Jev wire format), foreman (background observation), canny (event ledger), JevLang (provider discovery) and jev-review (MCP/structured evaluation). See SOURCES.md. No external repository code is vendored.
