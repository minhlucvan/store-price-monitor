# Store Price Monitor: Shopify & WooCommerce prices and stock (MCP server)

Products, prices and stock from any Shopify or WooCommerce store, plus a price-drop and stock feed. An [MCP](https://modelcontextprotocol.io) server for Claude, Cursor, VS Code, Windsurf and any MCP client. Runs locally with `npx`.

![Store Price Monitor: Shopify & WooCommerce prices and stock](https://raw.githubusercontent.com/minhlucvan/store-price-monitor/main/assets/out/hero-store-price-monitor.png)

## Install
**Claude Desktop / Cursor / Windsurf** (`claude_desktop_config.json`, `.cursor/mcp.json`, ...):
```json
{
  "mcpServers": {
    "store-price": {
      "command": "npx",
      "args": ["-y", "@minhlucvan/store-price-mcp"]
    }
  }
}
```
**Claude Code:**
```bash
claude mcp add store-price -- npx -y @minhlucvan/store-price-mcp
```

## Tools
| Tool | What it does |
|---|---|
| `get_store_products` | Catalog of a Shopify or WooCommerce store: price, sale price, currency, stock, SKU, vendor; filters and sorting (cheapest, biggest discount, newest). |
| `get_price_changes` | Price drops, increases, back in stock, out of stock, new and removed products since the last check of a named watch. |
| `detect_store_platform` | Whether a store exposes a public Shopify or WooCommerce catalog. |

No API key needed: it reads public endpoints only.

## Try asking
- "What are the biggest discounts on running shoes under $120 at allbirds.com right now?"
- "Watch these 3 competitor stores and tell me every price drop and stock-out since last week."

Watches (change feeds) keep a small state file in `~/.cache/store-price-mcp/` on your machine.

## Also available as an Apify actor
Scheduled runs, datasets, integrations and no local setup: see the [main README](../README.md).

## License
Apache-2.0. Built by [minhlucvan](https://github.com/minhlucvan): AI agents, MCP servers and data pipelines.
