#!/bin/bash
# Starts the Spotcheck MCP server for a local demo, paying from the demo wallet in data/accounts.json.
# The key is read at launch and never written into any client config.
cd "$(dirname "$0")/.." || exit 1
NODE="${NODE:-$HOME/.nvm/versions/node/v26.7.0/bin/node}"
eval "$("$NODE" -e '
  const a = JSON.parse(require("fs").readFileSync("data/accounts.json", "utf8"))["test-asker"];
  console.log(`export HEDERA_ACCOUNT_ID=${a.accountId} HEDERA_KEY=${a.key}`);
')"
exec "$NODE" public/mcp.mjs
