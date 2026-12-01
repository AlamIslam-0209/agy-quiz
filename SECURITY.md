# Security & Privacy Policy

## Privacy Guarantees

- **Local Storage Only**: Quiz definitions, user answers, flags, and mastery statistics are stored locally in `${PLUGIN_DATA}/store.json`. No data is transmitted to third-party servers.
- **No External Network Calls**: The MCP App UI (`dist/app.html`) executes inside an isolated sandboxed iframe under strict Content Security Policy (`default-src 'none'`), with zero external scripts, fonts, or analytics trackers.
- **XSS-Safe Rendering**: Quiz prompts, options, explanations, and code blocks are rendered via safe DOM text nodes (`textContent`) rather than HTML injection (`innerHTML`).

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.2.x` | Yes |
| `< 0.2.0` | No |

## Reporting a Vulnerability

If you discover a security issue (for example, an XSS vector in markdown/syntax rendering, path traversal in storage, or a schema validation bypass):

1. **Do not** disclose sensitive exploit details in a public comment before a fix is ready.
2. Open a **Private Security Advisory** on GitHub (under the repository's **Security** tab) or open an issue describing the affected component without sharing private data.
3. Include steps to reproduce and the Node.js / Antigravity environment version if applicable.
