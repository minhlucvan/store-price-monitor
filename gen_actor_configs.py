"""Generate .actor configs for the combined actor and the Shopify / WooCommerce SEO pages (same engine, same image).
Run: python3 gen_actor_configs.py"""
import json, os

ROOT = os.path.dirname(os.path.abspath(__file__))

VARIANTS = {
    None: dict(name="store-price-monitor", title="Shopify & WooCommerce Price Monitor: Products, Prices, Stock",
               desc="Scrape products, prices and stock from any Shopify or WooCommerce store, then get a change feed: price drops, price increases, back in stock, out of stock, new and removed products. Public catalog endpoints only, no login, no browser.",
               field_desc="Store URLs or domains, Shopify or WooCommerce (auto-detected). Add /collections/<handle> to limit a Shopify store to one collection.",
               prefill=["https://www.allbirds.com", "https://scrubdaddy.com"]),
    "shopify": dict(name="shopify-scraper", title="Shopify Scraper: Products, Prices & Stock Monitor",
               desc="Scrape every product and variant from any Shopify store: price, compare-at (sale) price, SKU, vendor, type, tags, availability and images. Schedule it to get price drops, back-in-stock and new products as a feed. Uses the public products.json, no login.",
               field_desc="Shopify store URLs or domains, e.g. https://www.allbirds.com or colourpop.com. Add /collections/<handle> for one collection.",
               prefill=["https://www.allbirds.com", "colourpop.com"]),
    "woocommerce": dict(name="woocommerce-scraper", title="WooCommerce Scraper: Products, Prices & Stock Monitor",
               desc="Scrape products from any WooCommerce store through the public Store API: price, regular and sale price, currency, stock status, categories, brands, ratings and images. Schedule it to get price drops and stock changes as a feed. No login, no API keys.",
               field_desc="WooCommerce store URLs or domains, e.g. https://scrubdaddy.com. The store must have the public WooCommerce Store API enabled (default on modern stores).",
               prefill=["https://scrubdaddy.com", "https://www.bloomscape.com"]),
}

def input_schema(v, platform):
    props = {
        "stores": {"title": "Stores", "type": "array", "editor": "stringList", "description": v["field_desc"], "prefill": v["prefill"]},
        "mode": {"title": "Mode", "type": "string", "editor": "select", "default": "all", "enum": ["all", "changes"],
                 "enumTitles": ["All matching products", "Only changes since last run (price drops, stock changes, new, removed)"],
                 "description": "Use 'changes' on a schedule to get a price and stock change feed. The first run returns everything as new. State is kept per 'State key'."},
        "changeTypes": {"title": "Changes to report (changes mode)", "type": "array", "editor": "select",
                        "items": {"type": "string", "enum": ["new", "price_drop", "price_increase", "back_in_stock", "out_of_stock", "updated", "removed"],
                                  "enumTitles": ["New products", "Price drops", "Price increases", "Back in stock", "Out of stock", "Other updates (sale price, title)", "Removed products"]},
                        "description": "Empty = all change types."},
        "keywords": {"title": "Title keywords", "type": "array", "editor": "stringList", "sectionCaption": "Filters",
                     "description": "Keep products whose title (or a tag) contains any of these."},
        "excludeKeywords": {"title": "Exclude title keywords", "type": "array", "editor": "stringList"},
        "vendors": {"title": "Vendors / brands", "type": "array", "editor": "stringList"},
        "categories": {"title": "Categories / product types / tags", "type": "array", "editor": "stringList"},
        "minPrice": {"title": "Min price", "type": "integer", "minimum": 0},
        "maxPrice": {"title": "Max price", "type": "integer", "minimum": 0},
        "onlyInStock": {"title": "Only in stock", "type": "boolean", "default": False},
        "onlyOnSale": {"title": "Only on sale", "type": "boolean", "default": False, "description": "Price below the compare-at / regular price."},
        "level": {"title": "Row per", "type": "string", "editor": "select", "default": "variant", "enum": ["variant", "product"],
                  "enumTitles": ["Variant (size/colour, Shopify)", "Product (price range)"], "sectionCaption": "Output",
                  "description": "WooCommerce always returns one row per product with a price range for variable products."},
        "includeDescription": {"title": "Include product description (text)", "type": "boolean", "default": False},
        "maxProductsPerStore": {"title": "Max products per store", "type": "integer", "default": 5000, "minimum": 1, "maximum": 50000},
        "stateKey": {"title": "State key", "type": "string", "default": "default",
                     "description": "Name of the saved state used by 'changes' mode. Use different keys for different monitors."},
    }
    if platform is None:
        props["platform"] = {"title": "Platform", "type": "string", "editor": "select", "default": "auto", "enum": ["auto", "shopify", "woocommerce"],
                             "enumTitles": ["Auto-detect", "Shopify", "WooCommerce"]}
    return {"title": v["title"], "description": v["desc"], "type": "object", "schemaVersion": 1, "properties": props, "required": ["stores"]}

DATASET = {"actorSpecification": 1, "fields": {}, "views": {"overview": {"title": "Products",
    "transformation": {"fields": ["changeType", "store", "title", "variantTitle", "price", "compareAtPrice", "currency", "available", "previousPrice", "url"]},
    "display": {"component": "table", "properties": {
        "changeType": {"label": "Change"}, "store": {"label": "Store"}, "title": {"label": "Product"}, "variantTitle": {"label": "Variant"},
        "price": {"label": "Price", "format": "number"}, "compareAtPrice": {"label": "Was", "format": "number"}, "currency": {"label": "Cur."},
        "available": {"label": "In stock", "format": "boolean"}, "previousPrice": {"label": "Prev. price", "format": "number"}, "url": {"label": "URL", "format": "link"}}}}}}

def write(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False); f.write("\n")

for platform, v in VARIANTS.items():
    adir = os.path.join(ROOT, ".actor") if platform is None else os.path.join(ROOT, "variants", platform, ".actor")
    actor = {"actorSpecification": 1, "name": v["name"], "title": v["title"], "description": v["desc"], "version": "0.1", "buildTag": "latest",
             "dockerfile": "../Dockerfile", "dockerContextDir": "..", "input": "./input_schema.json", "readme": "./README.md",
             "storages": {"dataset": "./dataset_schema.json"}, "defaultRunOptions": {"memoryMbytes": 512, "timeoutSecs": 3600}, "minMemoryMbytes": 256}
    if platform:
        actor["environmentVariables"] = {"PLATFORM_DEFAULT": platform}
    write(os.path.join(adir, "actor.json"), actor)
    write(os.path.join(adir, "input_schema.json"), input_schema(v, platform))
    write(os.path.join(adir, "dataset_schema.json"), DATASET)
    print("wrote", os.path.relpath(adir, ROOT))
