# References inspected for implementation

- https://github.com/leepokai/jev-guard — hook setup/normalization, native System One request/answer format.
- https://github.com/thruwire/foreman — independent scheduled observation.
- https://github.com/qkal/canny — event/fact ledger design.
- https://github.com/TimMikeladze/JevLang — provider resolution.
- https://github.com/NiazMorshed2007/jev-review — MCP review contract (ActTap intentionally uses read-only status instead of agent-driven review).
- https://code.claude.com/docs/en/hooks
- https://learn.chatgpt.com/docs/hooks
- https://geminicli.com/docs/hooks/reference/

ActTap is independently implemented; references are not vendored or copied verbatim. No license for ActTap has been selected by its owner.

- https://antigravity.google/docs/hooks/ — workspace hook groups and event contracts.
- https://opencode.ai/docs/plugins/ — plugin configuration; v1 event integration cross-checked against jev-guard/src/opencode.js.

- https://aistudio.google.com/api-reference/decisions/create-decision — Gemini Decision 1 REST contract.
- https://systemoneengine.com/docs/ and https://github.com/reachjalil/sysone (src/contracts.ts, examples/decide.mjs, test/client.test.mjs) — scoped decision API and client fixtures.
