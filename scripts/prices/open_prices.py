#!/usr/bin/env python3
"""Typical grocery prices from Open Prices, into public.product_prices.

Open Prices (Open Food Facts' crowdsourced prices, ODbL) publishes every price
it has as one file, refreshed daily. For each market and each product with a
price_category, this takes the last 12 months of the market's prices in that
category, leaves out promotions, brings each to a price per kg, litre or piece
(the product's price_unit), drops the far-off ones and keeps the median, with
the pack size the category is most often sold in. Rows set by hand
(source = 'manual') are never overwritten.

  Loose prices (type CATEGORY): per kg or per piece, as seen on the shelf.
  Packaged (type PRODUCT): the pack's price over its size (Open Food Facts'
  product_quantity), or over the number of pieces in its name ("12 oeufs").

Needs duckdb and psycopg (pip install duckdb 'psycopg[binary]'). Usage:
  scripts/prices/open_prices.py                  # the markets to import, written to the database
  scripts/prices/open_prices.py --dry-run        # prints what it would write
  scripts/prices/open_prices.py --parquet prices.parquet --products products.json --sql-out out.sql

It connects as the prices_import login (PRICES_DATABASE_URL, a Postgres
connection string), which can read the markets and the shared products'
categories and write prices, nothing else. Without --products, the markets
and products come from there; without --sql-out, the prices go there.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import statistics
import sys
import tempfile
import urllib.request
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

DUMP_URL = 'https://huggingface.co/datasets/openfoodfacts/open-prices/resolve/main/prices.parquet'
MONTHS = 12
MIN_SAMPLES = 3  # as logic/prices.ts MIN_SAMPLES: fewer and nothing is written
OUTLIER = 3.0  # a price over 3x or under a third of the first median is dropped
# A fresh product's category also holds what's made from it (dried fennel
# seeds under fennel, fried onions under onions): packaged prices in these
# categories are left out for products from these aisles.
PROCESSED = {
    'produce': ['en:spices', 'en:condiments', 'en:dried-products', 'en:meals', 'en:canned-foods',
                'en:frozen-foods', 'en:snacks', 'en:sauces', 'en:beverages'],
    'meat_fish': ['en:meals', 'en:canned-foods', 'en:frozen-foods', 'en:snacks', 'en:sauces'],
    'dairy_eggs': ['en:meals'],
}

# Grams or millilitres in one of Open Food Facts' quantity units.
MASS = {'g': 1, 'gr': 1, 'kg': 1000, 'mg': 0.001}
VOLUME = {'ml': 1, 'cl': 10, 'dl': 100, 'l': 1000}
# "12 oeufs", "x6", "6 pièces", "lot de 4": how many pieces a pack holds.
PIECES = re.compile(
    r'(?:^|\D)(\d{1,3})\s*(?:x\s*)?(?:gros\s+|moyens\s+|petits\s+|extra\s+)?'
    r'(?:oeufs|œufs|oeuf|œuf|eggs?|pi[eè]ces?|pcs?|unit[eé]s?|pots?|tranches?|sachets?)\b'
    r'|(?:^|\W)x\s*(\d{1,3})\b|lot\s+de\s+(\d{1,3})',
    re.IGNORECASE,
)


def connect():
    import psycopg
    from psycopg.rows import dict_row

    url = os.environ.get('PRICES_DATABASE_URL')
    if not url:
        sys.exit('Set PRICES_DATABASE_URL (the prices_import login, docs/PRICES.md).')
    problem = url_problem(url)
    if problem:
        sys.exit(f'PRICES_DATABASE_URL {problem} (docs/PRICES.md).')
    try:
        return psycopg.connect(url, row_factory=dict_row, autocommit=True)
    except psycopg.Error as e:
        # Never echo the URL: drop every word with an @ or a piece of the login in it.
        login = url.split('://', 1)[-1].rsplit('@', 1)[0]
        pieces = [p for p in re.split(r'[:@]', login) if len(p) >= 4]
        words = [w for w in str(e).split() if '@' not in w and not any(p in w for p in pieces)]
        sys.exit('Could not connect with PRICES_DATABASE_URL: ' + ' '.join(words))


URL_SHAPE = re.compile(r'postgresql://prices_import\.([a-z0-9]+):([A-Za-z0-9]+)@([a-z0-9.-]+):(\d+)/postgres')


def url_problem(url: str) -> str | None:
    """What's wrong with the secret's shape, in words that quote none of it; None if fine."""
    if URL_SHAPE.fullmatch(url):
        port = URL_SHAPE.fullmatch(url).group(4)
        return None if port == '5432' else 'should use port 5432 (the session pooler)'
    if url != url.strip():
        return 'has spaces or a line break at the start or end'
    if not url.startswith('postgresql://prices_import.'):
        return 'should start with postgresql://prices_import.<project-ref>:'
    if url.count('@') != 1:
        return f'has {url.count("@")} @ signs, not 1: the password must be letters and digits only'
    login = url.split('://', 1)[1].split('@')[0]
    if not re.fullmatch(r'prices_import\.[a-z0-9]+:[A-Za-z0-9]+', login):
        return 'has a password with characters other than letters and digits'
    return 'should end with @<pooler host>:5432/postgres'


def per_unit(row: dict, unit: str) -> tuple[float, float] | None:
    """(price per kg, l or piece, pack size in that unit) of a packaged price, or None."""
    price = float(row['price'])
    if unit == 'piece':
        for text in (row['qtext'], row['pname']):
            m = PIECES.search(text or '')
            if m:
                n = int(next(g for g in m.groups() if g))
                if 1 <= n <= 60:
                    return price / n, float(n)
        return None
    q, qu = row['q'], (row['qu'] or '').lower()
    if not q or q <= 0:
        return None
    table = MASS if unit == 'kg' else VOLUME
    if qu not in table:
        return None
    size = q * table[qu] / 1000  # kg or l
    return price / size, size


def pack_of(sizes: list[float]) -> float | None:
    """The size it's most often sold in, to 3 significant figures."""
    if not sizes:
        return None
    rounded = [float(f'{s:.3g}') for s in sizes]
    return Counter(rounded).most_common(1)[0][0]


def compute(con, market: dict, products: list[dict], since: date) -> list[dict]:
    con.execute(
        """create or replace temp table m as
           select type, category_tag, price_per, price, product_product_quantity q,
                  product_product_quantity_unit qu, product_quantity qtext, product_product_name pname,
                  product_categories_tags cats, date
           from prices
           where location_osm_address_country_code = ? and currency = ? and date >= ?
             and duplicate_of is null and not coalesce(price_is_discounted, false) and price > 0""",
        [market['country_code'], market['currency'], since],
    )
    rows = []
    for p in products:
        tag, unit = p['price_category'], p['price_unit']
        per = {'kg': 'KILOGRAM', 'l': 'LITER', 'piece': 'UNIT'}[unit]
        loose = con.execute(
            "select price::double, date from m where type = 'CATEGORY' and category_tag = ? and price_per = ?",
            [tag, per],
        ).fetchall()
        # Fresh produce with enough prices seen loose on the shelf: those are
        # the product as bought (eggs, cheese… are mostly sold packed, whatever
        # a few loose prices say).
        loose_only = p.get('aisle') == 'produce' and len(loose) >= MIN_SAMPLES
        packed = [] if loose_only else con.execute(
            "select price::double, q, qu, qtext, pname, date from m "
            "where type = 'PRODUCT' and list_contains(cats, ?) and not list_has_any(cats, ?)",
            [tag, PROCESSED.get(p.get('aisle') or '', [])],
        ).fetchall()
        values = [(v, d) for v, d in loose]
        sizes = []
        for price, q, qu, qtext, pname, d in packed:
            got = per_unit({'price': price, 'q': q, 'qu': qu, 'qtext': qtext, 'pname': pname}, unit)
            if got:
                values.append((got[0], d))
                sizes.append(got[1])
        if len(values) < MIN_SAMPLES:
            continue
        first = statistics.median(v for v, _ in values)
        kept = [(v, d) for v, d in values if first / OUTLIER <= v <= first * OUTLIER]
        if len(kept) < MIN_SAMPLES:
            continue
        # Mostly loose on the shelf: no pack to round to.
        pack = pack_of(sizes) if len(packed) > len(loose) else None
        rows.append({
            'product_id': p['id'],
            'market': market['code'],
            'unit': unit,
            'median': round(statistics.median(v for v, _ in kept), 4),
            'pack_size': pack,
            'sample_size': len(kept),
            'observed_from': min(d for _, d in kept).isoformat(),
            'observed_to': max(d for _, d in kept).isoformat(),
        })
    return rows


def upsert_sql(rows: list[dict]) -> str:
    if not rows:
        return '-- nothing to write\n'
    def lit(v):
        return 'null' if v is None else (f"'{v}'" if isinstance(v, str) else repr(v))
    values = ',\n  '.join(
        f"({lit(r['product_id'])}::uuid, {lit(r['market'])}, {lit(r['unit'])}, {r['median']}, {lit(r['pack_size'])}, "
        f"{r['sample_size']}, {lit(r['observed_from'])}::date, {lit(r['observed_to'])}::date, 'open_prices')"
        for r in rows
    )
    return f"""insert into public.product_prices
  (product_id, market, unit, median, pack_size, sample_size, observed_from, observed_to, source)
values
  {values}
on conflict (product_id, market) do update set
  unit = excluded.unit, median = excluded.median, pack_size = excluded.pack_size,
  sample_size = excluded.sample_size, observed_from = excluded.observed_from,
  observed_to = excluded.observed_to, source = excluded.source, computed_at = now()
where public.product_prices.source <> 'manual';
"""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--parquet', help='Open Prices dump (downloaded when left out)')
    ap.add_argument('--products', help='JSON: {"markets": [...], "products": [{id, price_category, price_unit, aisle}]}')
    ap.add_argument('--sql-out', help='write the SQL here instead of running it')
    ap.add_argument('--dry-run', action='store_true', help='print the rows, write nothing')
    ap.add_argument('--today', help='YYYY-MM-DD (tests)')
    args = ap.parse_args()

    import duckdb

    db = None
    if args.products:
        data = json.loads(Path(args.products).read_text())
        markets, products = data['markets'], data['products']
    else:
        db = connect()
        markets = db.execute(
            'select code, currency, country_code from public.markets where import_prices order by position'
        ).fetchall()
        products = [
            {**r, 'id': str(r['id'])}
            for r in db.execute(
                'select id, price_category, price_unit, default_aisle::text as aisle from public.products '
                'where household_id is null and price_category is not null'
            ).fetchall()
        ]

    parquet = args.parquet
    if not parquet:
        parquet = str(Path(tempfile.mkdtemp()) / 'prices.parquet')
        print(f'Downloading {DUMP_URL}', file=sys.stderr)
        urllib.request.urlretrieve(DUMP_URL, parquet)

    today = date.fromisoformat(args.today) if args.today else date.today()
    since = today - timedelta(days=round(MONTHS * 30.44))
    con = duckdb.connect()
    path = parquet.replace("'", "''")
    con.execute(f"create view prices as select * from read_parquet('{path}')")

    rows = []
    for market in markets:
        got = compute(con, market, products, since)
        print(f"{market['code']}: {len(got)} of {len(products)} products priced", file=sys.stderr)
        rows += got

    if args.dry_run:
        for r in rows:
            print(json.dumps(r))
        return 0
    sql = upsert_sql(rows)
    if args.sql_out:
        Path(args.sql_out).write_text(sql)
    else:
        db = db or connect()
        with db.transaction():
            db.execute(sql)
        print(f'Wrote {len(rows)} prices.', file=sys.stderr)
    return 0


if __name__ == '__main__':
    sys.exit(main())
