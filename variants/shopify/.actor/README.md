# Shopify Scraper: products, variants, prices & stock monitor for any Shopify store

![Shopify Scraper: products, variants, prices & stock monitor for any Shopify store](https://raw.githubusercontent.com/minhlucvan/store-price-monitor/main/assets/out/hero-shopify-scraper.png)

Scrape every **product and variant** from any **Shopify store**: price, compare-at (sale) price, SKU, vendor, product type, tags, availability, images and product URLs, with the store currency. Limit it to one collection by adding `/collections/<handle>`. Schedule it in **changes mode** to get **price drops, back in stock and new products** as a feed.

**What it costs:** pay per product row returned (see the Pricing tab). No proxies, no browser: it reads the public catalog JSON the store itself serves, so runs are fast and cheap (thousands of products in seconds).

## Who uses it
- **Ecommerce brands and sellers:** watch competitor prices, sales and stock-outs every day, delivered to Sheets, Slack or a webhook.
- **Deal sites and affiliates:** a feed of real price drops and back-in-stock items.
- **Resellers and dropshippers:** catalog, SKU and availability sync from supplier stores.
- **Market researchers and agencies:** assortment, pricing and discount depth across a category.
- **AI agents:** structured product and price JSON via the Apify API, MCP server or n8n.

## How to use
1. Add stores: URLs or domains, e.g. `["https://www.allbirds.com", "colourpop.com", "https://www.taylorstitch.com/collections/mens-shirts"]`.
2. Optional filters: title keywords, vendors, categories or tags, price range, only in stock, only on sale.
3. Choose **All matching products**, or **Only changes since last run** for a monitor.
4. Run it, or **schedule it** (hourly or daily) in changes mode and connect an integration (Google Sheets, Slack, email, webhook, n8n, Make, Zapier).

## Output example
![Sample change feed: price drops and stock changes across Shopify and WooCommerce stores](https://raw.githubusercontent.com/minhlucvan/store-price-monitor/main/assets/out/output-preview.png)

One item from a scheduled run in changes mode (values illustrative):
```json
{
  "id": "shopify:allbirds.com:41971062997072",
  "changeType": "price_drop",
  "platform": "shopify",
  "store": "allbirds.com",
  "productId": "7389342171216",
  "title": "Women's Cruiser Jersey - True Navy (Blizzard Sole)",
  "variantTitle": "5",
  "sku": "A12866W050",
  "vendor": "Allbirds",
  "price": 120,
  "compareAtPrice": null,
  "currency": "USD",
  "available": true,
  "previousPrice": 135,
  "priceChangePct": -11.11,
  "url": "https://www.allbirds.com/products/womens-cruiser-jersey-true-navy-blizzard-sole?variant=41971062997072",
  "firstSeenAt": "2026-11-21T02:00:00.000Z"
}
```

## Changes mode: a price and stock monitor
The actor keeps a small state per store (item ID, price, compare-at price, availability, first seen) under your **State key**. Each run compares the catalog with that state and labels every item:

| changeType | Meaning |
|---|---|
| `new` | not in the catalog last time |
| `price_drop` / `price_increase` | price changed; `previousPrice` and `priceChangePct` included |
| `back_in_stock` / `out_of_stock` | availability flipped |
| `updated` | sale (compare-at) price or title changed |
| `removed` | disappeared from the catalog (reported only when the full catalog was read) |

The first run returns every item as `new`. Pick the change types you care about (for example only `price_drop` and `back_in_stock`). Items that your spending limit kept out of a run are not marked as seen, so they arrive next time.

## Input options
| Field | What it does |
|---|---|
| stores | Store URLs or domains (required); `/collections/<handle>` limits a Shopify store to one collection |
| mode | `all` or `changes` |
| changeTypes | Which changes to report in changes mode (empty = all) |
| keywords / excludeKeywords | Title (or tag) contains any of / none of |
| vendors, categories | Vendor or brand; category, product type or tag |
| minPrice / maxPrice | Price range |
| onlyInStock / onlyOnSale | Availability and sale filters |
| level | One row per variant (Shopify) or per product |
| includeDescription | Add the product description as plain text |
| maxProductsPerStore | Cap per store (default 5000) |

## Notes and limits
- Shopify: reads the public `/products.json` (and `/meta.json` for the currency). Some large stores disable it or block automated access; those are reported as failed in the run's OUTPUT, never forced.
- WooCommerce: reads the public Store API (`/wp-json/wc/store/v1/products`), enabled by default on modern stores. Stores that turned it off or block bots are reported as failed.
- Inventory counts are not public on Shopify; availability (in stock or not) is. WooCommerce exposes a low-stock count when the store shows it.
- Only public catalog data. No login, no cookies, no customer data.

## Use with n8n, MCP and the API
- **API:** `POST https://api.apify.com/v2/acts/minhlucvan~shopify-scraper/run-sync-get-dataset-items?token=...` with the input above.
- **MCP / AI agents:** add it as a tool through the Apify MCP server.
- **n8n:** use the Apify node, or the community node `n8n-nodes-apify`.

## Related actors
- [Shopify & WooCommerce Price Monitor](https://apify.com/minhlucvan/store-price-monitor)
- [WooCommerce Scraper](https://apify.com/minhlucvan/woocommerce-scraper)
- [Career Page Job Scraper (Greenhouse, Lever, Ashby, Workday)](https://apify.com/minhlucvan/career-page-job-scraper)

## Need a custom monitor?
Other platforms (Magento, BigCommerce, custom sites), Google Shopping matching, price history dashboards or alerts into your stack: open an issue on this actor or contact me through Apify.

Keywords: shopify scraper, shopify product scraper, shopify store scraper, products.json scraper, shopify price tracker, shopify stock monitor, product price API, ecommerce scraper, price drop alert, price monitoring n8n, price tracker MCP.
