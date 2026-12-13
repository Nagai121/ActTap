# Implementation audit

Review of the initial implementation identified and corrected:

1. Failed asynchronous post-audits were removed from the pending queue; an unrelated successful pre-audit could hide the failure. Keep pending evidence until its own successful audit, recover after restart, and gate later actions. Never discard accepted post events at the batch limit.
2. A new post event could arrive during a pre-review. Recheck pending evidence before returning permission.
3. A cleared level-2 latch could return a stale level-2 warning as a level-1 result. Separate pending warnings from stop notices and consume warnings only once.
4. Reordered object keys changed the blocked action fingerprint. Canonicalize object keys before hashing.
5. Active in-flight work could stop receiving periodic audits after the idle timeout. Track in-flight calls and managed runs.
6. An unknown status lookup fabricated a healthy session. Reject unknown scope.
7. Managed wrapper status polling inherited the long hook timeout; use a dedicated short timeout. Avoid signaling an exited child's PID/group.
8. Arbiter could exceed configured timeout budget; validate both inference rounds. Reject malformed provider results even on injected adapters. Prioritize the explicitly configured custom Jev endpoint over the default credential.
9. Multi-host setup could leave partial configuration on write failure; snapshot and roll back. Preserve preexisting plugin files.
10. Correct host-specific return schemas, including Gemini stop and Antigravity explicit allow/deny. Add Antigravity workspace hooks and OpenCode v1 plugin with SDK context capture.

Regression tests are in test/core.test.js. CI runs Node 22 on Linux and Windows. Real host/API integration, cross-account isolation, model accuracy and hardware coverage require target-environment validation. Static review and mocked tests do not establish complete protection.

## Additional integration and audit

- Native Gemini Decisions and scoped System One Engine adapters use their respective documented payloads; verified through mock wire tests, not paid/live requests.
- Per-provider UTC usage reservations persist before attempts and reject requests beyond configured caps.
- Subagent completion clears its own active-member state, and repeated task IDs are hashed rather than duplicating raw prompts in IDs.
- Added actual temporary-workspace CLI setup, daemon, hook, permission, operator-token, MCP transport interception and usage tests. No live agent installations or external API secrets are used in CI.

## Credential onboarding

- init and setup create gitignored local templates with exclusive file creation; existing files are preserved.
- Empty auto-provider credential fields do not block other configured models; explicit enabled:true retains strict credential validation. No hooks are installed on first setup without an active provider.
- Added fresh-install, repeat-init, partial credential, multi-provider and strict missing-credential regression tests. No external API calls are required.

## Windows setup launcher

- Setup.cmd checks Node.js availability, changes to the actual script directory and propagates the setup exit code while keeping the result visible.
- The wizard confirms target workspace and host selection, invokes the existing CLI without shell interpolation, opens the generated secrets file only when setup reports no provider, and continues from the same console after the operator saves it. Existing installation binding is respected. EOF, cancellation and failure never report successful installation.
- Wizard regression tests cover workspace inference, host selection, missing-key retry, preconfigured setup, cancellation, failures and existing binding. Native Explorer/Notepad interaction must still be verified on the target Windows desktop.
