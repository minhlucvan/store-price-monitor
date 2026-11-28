# Store Price Monitor: Shopify & WooCommerce products, prices and stock as a change feed

![Store Price Monitor](assets/out/hero-store-price-monitor.png)

An [Apify](https://apify.com) actor that reads the public catalog of **any Shopify or WooCommerce store** and returns every product (and Shopify variant) with price, sale price, currency, stock status, SKU, vendor and categories. Run it on a schedule in **changes mode** to get **price drops, price increases, back in stock, out of stock, new and removed products** instead of a full dump.

**Use it on Apify (no setup):**
[Shopify & WooCommerce Price Monitor](https://apify.com/minhlucvan/store-price-monitor) ·
[Shopify Scraper](https://apify.com/minhlucvan/shopify-scraper) ·
[WooCommerce Scraper](https://apify.com/minhlucvan/woocommerce-scraper)

![Sample change feed](assets/out/output-preview.png)

## Use it as an MCP server
The same engine ships as an MCP server for Claude, Cursor and other MCP clients: `npx -y @minhlucvan/store-price-mcp`. Tools: `get_store_products`, `get_price_changes`, `detect_store_platform`. Setup: [mcp/README.md](mcp/README.md).

## How it works
- **Sources:** Shopify `/products.json` (+ `/meta.json` for currency) and the WooCommerce Store API `/wp-json/wc/store/v1/products`. Plain HTTPS JSON, no login, no browser, no proxies. The platform is auto-detected per store; stores that block automated access are reported, never forced.
- **Normalization:** one schema for both platforms; Woo prices converted from minor units; sale price detected from compare-at / regular price.
- **Change feed:** per-store state (item ID, price, compare-at, availability, first seen) in a named key-value store. Each run labels items `new`, `price_drop`, `price_increase`, `back_in_stock`, `out_of_stock`, `updated` or `removed`, with `previousPrice` and `priceChangePct`. Removals are reported only when the full catalog was read.

## Input (short version)
```json
{
  "stores": ["https://www.allbirds.com", "https://scrubdaddy.com"],
  "mode": "changes",
  "changeTypes": ["price_drop", "back_in_stock"],
  "maxPrice": 150
}
```
All options: [`.actor/input_schema.json`](.actor/input_schema.json) and the [Store README](.actor/README.md).

## Development
```bash
npm install
npm test
mkdir -p storage/key_value_stores/default
echo '{"stores":["https://www.allbirds.com"],"maxProductsPerStore":20}' > storage/key_value_stores/default/INPUT.json
npm start
```
Layout: `src/` (engine: `sources.js` detection and fetchers, `feed.js` filters and change detection, `main.js`), `.actor/` (combined actor), `variants/<platform>/.actor/` (Shopify and WooCommerce pages, same engine), `gen_*.py` (configs and READMEs), `build_dist.sh` (one folder per actor for `apify push`), `assets/` (icons, banners, preview).

Also by me: [ats-job-feed](https://github.com/minhlucvan/ats-job-feed), a job feed for Greenhouse, Lever, Ashby and Workday.

## Need something custom?
Other platforms (Magento, BigCommerce, custom sites), price history dashboards or alerts into your stack: open an issue. I build data pipelines, AI agents and automation: [github.com/minhlucvan](https://github.com/minhlucvan).

## License
Apache-2.0
