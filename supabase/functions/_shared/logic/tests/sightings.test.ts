import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceM, formatDistance, isBarcode, isOutlier, otherProduct, overpassQuery, productFromOff, storesFromNominatim, storesFromOverpass } from '../sightings.ts';

const home = { lat: 48.8566, lon: 2.3522 };

test('distance between two points', () => {
  // About 111 km per degree of latitude.
  assert.ok(Math.abs(distanceM(home, { lat: home.lat + 0.01, lon: home.lon }) - 1112) < 5);
});

test('the Overpass query names food shops around the point', () => {
  const q = overpassQuery(48.85661234, 2.3522, 1500);
  assert.match(q, /around:1500,48\.85661,2\.35220/);
  assert.match(q, /supermarket\|convenience/);
});

test('stores from Overpass, the nearest first, without nameless shops', () => {
  const stores = storesFromOverpass({
    elements: [
      { type: 'way', id: 2, center: { lat: 48.8666, lon: 2.3522 }, tags: { name: 'Monoprix', 'addr:street': 'Rue de Rivoli', 'addr:housenumber': '52', 'addr:city': 'Paris' } },
      { type: 'node', id: 1, lat: 48.8570, lon: 2.3522, tags: { name: 'Carrefour City' } },
      { type: 'node', id: 3, lat: 48.8570, lon: 2.3522, tags: {} },
    ],
  }, home);
  assert.deepEqual(stores.map((s) => s.osm_id), [1, 2]);
  assert.equal(stores[1].address, '52 Rue de Rivoli, Paris');
  assert.equal(stores[0].osm_type, 'node');
  assert.deepEqual(storesFromOverpass(null, home), []);
});

test('stores from Nominatim: shops only', () => {
  const stores = storesFromNominatim([
    { osm_type: 'node', osm_id: 9, category: 'shop', lat: '48.86', lon: '2.35', name: 'Franprix', display_name: 'Franprix, 3, Rue X, Paris, Île-de-France, France' },
    { osm_type: 'relation', osm_id: 7, category: 'boundary', name: 'Paris', display_name: 'Paris, France' },
  ], null);
  assert.equal(stores.length, 1);
  assert.equal(stores[0].address, '3, Rue X, Paris');
  assert.equal(stores[0].distance, null);
});

test('a product from Open Food Facts', () => {
  const p = productFromOff('3017620422003', { status: 1, product: { product_name: 'Kiwis', product_quantity: '6', product_quantity_unit: '', image_small_url: 'https://x/y.jpg', categories_tags: ['en:fruits', 'en:kiwis', 3] } });
  assert.deepEqual(p, { barcode: '3017620422003', name: 'Kiwis', image: 'https://x/y.jpg', quantity: 6, quantityUnit: null, categories: ['en:fruits', 'en:kiwis'] });
  assert.equal(productFromOff('123', { status: 0 }).name, null);
  assert.ok(isBarcode('3017620422003'));
  assert.ok(!isBarcode('12ab'));
});

test('distances as the picker writes them', () => {
  assert.equal(formatDistance(347, 'fr'), '350 m');
  assert.equal(formatDistance(1234, 'fr'), '1,2 km');
  assert.equal(formatDistance(1234, 'en'), '1.2 km');
});

test('a price far off the reference is held back', () => {
  assert.ok(!isOutlier(2.5, 2));
  assert.ok(!isOutlier(9.9, 2));
  assert.ok(isOutlier(10.5, 2));
  assert.ok(isOutlier(0.39, 2));
  // No reference, or no price per unit: nothing to compare.
  assert.ok(!isOutlier(100, null));
  assert.ok(!isOutlier(null, 2));
});

test('a scanned product that is another item than the one priced', () => {
  assert.ok(otherProduct({ categories: ['en:dairies', 'en:skyrs'] }, 'en:thyme'));
  assert.ok(!otherProduct({ categories: ['en:plant-based-foods', 'en:thyme'] }, 'en:thyme'));
  // Nothing to tell from: no categories on the product, or none on the item.
  assert.ok(!otherProduct({ categories: [] }, 'en:thyme'));
  assert.ok(!otherProduct({}, 'en:thyme'));
  assert.ok(!otherProduct({ categories: ['en:skyrs'] }, null));
  assert.ok(!otherProduct(null, 'en:thyme'));
});
