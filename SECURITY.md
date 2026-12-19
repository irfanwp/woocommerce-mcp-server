# Security

## Reporting a problem

Please don't open a public issue for a security problem. Use GitHub's
[private vulnerability reporting](https://github.com/irfanwp/woocommerce-mcp-server/security/advisories/new)
instead. I'll reply within a week.

## How the server protects a store

- Read-only: v0.1 has no tools that change anything. Give it a REST API key with **Read** permission
  only, so the store refuses writes as well.
- Credentials are read from environment variables and are never included in tool results, error
  messages or logs. Signed URLs are never logged.
- `https://` is required for remote stores. Plain `http://` is accepted only for `localhost`,
  `127.0.0.1` and `::1`.
- Redirects are not followed, so credentials can't be forwarded to another host.
- Customer names, emails, phones and street addresses are masked by default
  (`WOO_MCP_SHOW_PII=false`).
- Page sizes and report date ranges are capped, requests time out, and a rate limit protects the store
  from a model calling tools in a loop.

## What it can't protect against

- Anyone who can read the MCP client's config file can read the API key. Keep that file private.
- With `WOO_MCP_SHOW_PII=true`, customer data reaches the model provider. Use it only where that is
  allowed.
- Masking free text (order notes, customer notes) catches emails and phone numbers, not names or
  street addresses typed into the text.
