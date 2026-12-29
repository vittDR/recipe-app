# Grocery prices

What a grocery list or a recipe typically costs, shown as a range, and only where there's data for it.

## How it works

| Piece | Where |
| --- | --- |
| Markets: where one price holds (France; the US has none yet, `import_prices` is off for it). A household's market comes from its time zone; none means no price anywhere in the app | `markets`, `households.market`, `market_of_timezone()` |
| What each shared product is priced by: an Open Food Facts category (`en:carrots`) and a unit (kg, l or piece) | `products.price_category`, `price_unit`, `apply_price_categories()` |
| One price per product and market: the median of the last 12 months of Open Prices (promotions out, far-off prices out), with the pack size it's most often sold in | `product_prices`, `scripts/prices/open_prices.py`, weekly in `.github/workflows/prices.yml` |
| Costs: a range of ±10 % around the median. A recipe costs what it uses, per serving; a list costs whole packs, behind the scenes (the list itself still shows exactly what's needed) | `logic/prices.ts` |
| Estimates where Open Prices is thin: a typical French price for about 30 ingredients many recipes use (fresh herbs, spring onions, cabbage, some fish and minced meats), `source = 'estimate'`. The import replaces one as soon as it has enough prices of its own | `apply_price_estimates()` |
| On screen: the swipe card's tier, € to €€€€ (`priceTier()`: the cost per serving of the recipe as written, under 4, 5 and 6 in the market's currency, so a recipe has one tier everywhere); the recipe page's cost per portion (the pot as scaled for the table), in its info grid; on Groceries a floating "Estimated €25–30" pill opening every line's range, the dearest first, then the lines left out of the total | `features/tonight/parts.tsx` (`PriceTier`), `Swipe.tsx`, `RecipeBody.tsx`, `features/groceries/PriceSheet.tsx` |
| Hidden rather than guessed: no usable price in the market, nothing shows; a recipe's cost only when every major ingredient that counts (not staples, seasonings or optional ones) has a price, where an unpriced one under 15 g a serving is minor and left out; a list's total only when at least 70 % of its food lines do. An imported price needs 3 sightings; any price, one in the last 12 months. A line in a unit that doesn't fit its price has no cost rather than a guessed one: a unit typed on the list ("dozen"), or a volume of a solid whose density isn't known (a litre of eggs; spoons are weighed as water) | `pricesShown()`, `recipeCost()`, `listCost()`, `isUsable()`, `MINOR_GRAMS_PER_SERVING`, `quantityIn()` |
| Your price: what a household pays for an item, per the unit it's on the list in (1 bottle: per bottle; grams: per kg), typed in the item's sheet on Groceries and kept with that unit. Its estimates use it in place of the reference, exactly (no range), as long as it fits the amount on the list: a price per pack also costs grams when the reference knows the pack's size; otherwise the reference is used, or a new price asked for. Never shared | `household_prices`, `ownPriceUnit()`, `householdPrice()`, `linePrice()`, `features/groceries/ItemSheet.tsx` |
| Missing prices: the Groceries pill shows whenever a line has a price or can be given one (not only past 70 %), with an amber "!" whenever the total leaves an item out, whatever its aisle; the Estimated prices sheet keeps the items in the total apart from those left out of it, which offer "Add a price". Tapping any item there opens its sheet, where its price is set or changed; closing it goes back to the prices. Hygiene and household items have no reference price, on purpose: Open Prices has some (shampoo, toothpaste, deodorant) but almost nothing for the rest (December 2026). They never count for the 70 %, and take no price checks, but the household's own price adds to the total | `ListCost.costed`, `ListCost.left`, `UNPRICED_AISLES`, `PricePill`, `PriceSheet` |
| Price checks: a photo of the shelf tag (never a receipt: it can carry a name or a card number), the price, the store from OpenStreetMap, sent to Open Prices under Dineamite's Open Food Facts account, so the reference grows. Packaged items by their barcode (a product whose Open Food Facts categories don't include the item's price category, a skyr scanned for thyme, is questioned: scan another, or keep it), loose ones by the item's category per kg or per piece. Safeguards, since the photo is published there under Dineamite's name: a photo with no price the phone can read (a face, a room, anything but a tag) is refused before it leaves the phone; the camera says the photo is public, and Send asks once more with Open Food Facts' terms; 5 checks a person a day (`DAILY_SIGHTINGS`), then the Open Prices app with their own account, which is also what the web gets (no text reading there); a unit price 5 times above or below the reference (`OUTLIER_FACTOR`) is kept as `held` and not posted: review those in the dashboard. The photo isn't kept by us. Once Open Prices has enough prices, the weekly import moves the reference; until then the household's own price is used | `price_sightings`, `functions/price-sightings`, `features/groceries/sighting/`, `logic/sightings.ts` |
| Price tier on the swipe card, € to €€€€, by cost per serving: under 4, 5, 6, then above (about a quarter of the French library in each, December 2026) | `priceTier()` |

Prices come from [Open Prices](https://prices.openfoodfacts.org) (Open Food Facts), under the ODbL: the app credits it wherever a price shows.

### Running the import

The import connects as its own login, `prices_import`, made by the migration without a password. It can read the markets and the shared products' categories and write prices; it can't read households, change products or delete anything. To set it up on a project, once:

1. In the SQL editor: `alter role prices_import with login password '<a long random password>';`. Letters and digits only: it goes in a URL, where `@`, `:`, `/` or `#` would break it.
2. Take the **session pooler** connection string (Connect → Session pooler, or the management API's `GET /v1/projects/{ref}/config/database/pooler` with port 5432 in place of 6543: GitHub's runners have no IPv6, which the direct connection needs), with `prices_import` as the user: `postgresql://prices_import.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`.
3. Save it as the `PRICES_DATABASE_URL` secret in the GitHub repository (Settings → Secrets and variables → Actions), then run the **Grocery prices** workflow once by hand.

By hand:

```bash
pip install -r scripts/prices/requirements.txt
PRICES_DATABASE_URL=… scripts/prices/open_prices.py --dry-run   # what it would write
PRICES_DATABASE_URL=… scripts/prices/open_prices.py             # writes it
```

A price set by hand (`source = 'manual'`) is never overwritten; an estimate (`source = 'estimate'`) is, once Open Prices has enough.

### Price checks: the Open Food Facts account

The `price-sightings` function posts as one Open Food Facts account. Once per project:

1. Make an account on [Open Food Facts](https://world.openfoodfacts.org) for the app (its user id, not an email, is the username).
2. Set the function's secrets: `supabase secrets set OPEN_PRICES_USERNAME=… OPEN_PRICES_PASSWORD=…`. To try it first on Open Prices' test server, set `OPEN_PRICES_URL=https://prices.openfoodfacts.net`, and unset it for production: the **Open Prices server** workflow (Actions tab, `open-prices-server.yml`) does either. The test server may not know an account created on the main site: if checks come back "not sent" there, create the same account on openfoodfacts.net.
3. Deploy: `supabase functions deploy price-sightings`.

Without the secrets, a check is saved as `failed` (with the reason) and the household's price is still set. Stores come from OpenStreetMap, asked by the phone itself (`householdPrices.ts`): Overpass around the phone (overpass-api.de, then overpass.private.coffee when it's down), Nominatim by name, once per search. Not through the function: their free services turn away shared server addresses (Overpass answers Supabase with 406). Products come from Open Food Facts, through the function.

The app needs a new build for it (camera, location and on-device text recognition are native modules: expo-camera, expo-location, expo-text-extractor); the web app has the camera and the barcode but no text recognition, so the price is typed.

### Known gaps

- About 300 of the 430 shared products have a French price (about 30 of them estimates). Many spices and a few rarer ingredients have none; hygiene and household items aren't priced. About 98 % of the library's recipes show a cost (December 2026).
- Estimates are used for a year after they're set; re-run `select apply_price_estimates();` to refresh them.
- Some categories are broad: pork chops, shoulder and tenderloin share one pork price; "beef stew meat" is all beef.

## Later

- **Prices outside France**: price checks already go to Open Prices from any market with prices; a market without any (the US) sees no price feature at all, price checks included, until `markets.import_prices` and enough data turn it on.
- **US prices**: Open Prices has little for the US (about 120 of our products, some of them off: butter at $32/kg), so `markets.import_prices` is off for it; the public alternatives (BLS average prices, USDA ERS) are national or regional averages, monthly or yearly. Until one is good enough, a US household sees no prices.
- **Market picker** in Us > Household, for a household whose time zone doesn't say (Brussels, Rome).
- **Organic**: Open Prices labels it; a separate organic median would let a household that buys organic see the top of the range.
