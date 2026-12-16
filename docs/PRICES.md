# Grocery prices

What a grocery list or a recipe typically costs, shown as a range, and only where there's data for it.

## How it works

| Piece | Where |
| --- | --- |
| Markets: where one price holds (France; the US has none yet, `import_prices` is off for it). A household's market comes from its time zone; none means no price anywhere in the app | `markets`, `households.market`, `market_of_timezone()` |
| What each shared product is priced by: an Open Food Facts category (`en:carrots`) and a unit (kg, l or piece) | `products.price_category`, `price_unit`, `apply_price_categories()` |
| One price per product and market: the median of the last 12 months of Open Prices (promotions out, far-off prices out), with the pack size it's most often sold in | `product_prices`, `scripts/prices/open_prices.py`, weekly in `.github/workflows/prices.yml` |
| Costs: a range of ±10 % around the median. A recipe costs what it uses, per serving; a list costs whole packs, behind the scenes (the list itself still shows exactly what's needed) | `logic/prices.ts` |
| Hidden rather than guessed: no usable price in the market, nothing shows; a recipe's cost only when every ingredient that counts (not staples, seasonings or optional ones) has a price; a list's total only when at least 70 % of its food lines do. A price needs 3 sightings and one in the last 12 months | `pricesShown()`, `recipeCost()`, `listCost()`, `isUsable()` |

Prices come from [Open Prices](https://prices.openfoodfacts.org) (Open Food Facts), under the ODbL: the app credits it wherever a price shows.

### Running the import

The import connects as its own login, `prices_import`, made by the migration without a password. It can read the markets and the shared products' categories and write prices; it can't read households, change products or delete anything. To set it up on a project, once:

1. In the SQL editor: `alter role prices_import with login password '<a long random password>';`
2. Take the **session pooler** connection string (Connect → Session pooler: GitHub's runners have no IPv6, which the direct connection needs), with `prices_import` as the user: `postgresql://prices_import.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
3. Save it as the `PRICES_DATABASE_URL` secret in the GitHub repository (Settings → Secrets and variables → Actions), then run the **Grocery prices** workflow once by hand.

By hand:

```bash
pip install duckdb 'psycopg[binary]'
PRICES_DATABASE_URL=… scripts/prices/open_prices.py --dry-run   # what it would write
PRICES_DATABASE_URL=… scripts/prices/open_prices.py             # writes it
```

A price set by hand (`source = 'manual'`) is never overwritten.

### Known gaps

- About 270 of the 430 shared products have a French price. Most fresh herbs, many spices and some fish have too few prices in Open Prices; hygiene and household items aren't priced. A recipe that uses one of those (and isn't a staple or seasoning) shows no cost.
- Some categories are broad: pork chops, shoulder and tenderloin share one pork price; "beef stew meat" is all beef.

## Later

- **Barcode scanner**: scan a product, type its price. The barcode gives the name and pack size (Open Food Facts), the price is saved for the household and could be sent to Open Prices (check how posting is authenticated first), which is how prices outside France would grow. A household's scans count for everyone only once there are several, with outliers dropped.
- **US prices**: Open Prices has little for the US (about 120 of our products, some of them off: butter at $32/kg), so `markets.import_prices` is off for it; the public alternatives (BLS average prices, USDA ERS) are national or regional averages, monthly or yearly. Until one is good enough, a US household sees no prices.
- **Market picker** in Us > Household, for a household whose time zone doesn't say (Brussels, Rome).
- **Organic**: Open Prices labels it; a separate organic median would let a household that buys organic see the top of the range.
