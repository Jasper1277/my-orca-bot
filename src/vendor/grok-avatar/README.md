# grok-avatar (vendored)

Source: https://github.com/RongleCat/grok-bot-avatar-engine (MIT, commit a995c0675e36ba113de41ead3a5d9be3fcd567e3).

Files copied verbatim: `engine.mjs`, `render.mjs`, `data/extracted/src/avatar-engine.js`, `LICENSE`.
`index.mjs` is a trimmed entry that drops `createAvatar`/`mount.mjs`/`mesh` (DOM controller not needed).
The renderer's identity hash maps an agent id (the Orca bot id) to a shape + colour;
`renderAvatarSvg({ agentId, state, size })` returns a standalone `<svg>` string.
