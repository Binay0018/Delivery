/**
 * Offline demo-city places used by the local geocoder provider.
 *
 * The dataset is intentionally focused on Bengaluru so the customer booking
 * flow is useful with zero network access. Coordinates are approximate
 * neighbourhood/landmark centres and are only meant for demos and tests.
 * Add entries here without touching provider or UI code.
 */
const RAW_PLACES = [
  ['mg-road', 'MG Road, Bengaluru', 'MG Road, Bengaluru, Karnataka 560001', 12.9756, 77.6068, 'MG Road Metro Boulevard Central Bengaluru'],
  ['church-street', 'Church Street, Bengaluru', 'Church Street, Bengaluru, Karnataka 560001', 12.9752, 77.6036, 'Church Street MG Road Central Bengaluru'],
  ['brigade-road', 'Brigade Road, Bengaluru', 'Brigade Road, Bengaluru, Karnataka 560001', 12.9719, 77.6066, 'Brigade Road Central Bengaluru Shopping'],
  ['cubbon-park', 'Cubbon Park, Bengaluru', 'Cubbon Park, Kasturba Road, Bengaluru, Karnataka 560001', 12.9763, 77.5929, 'Cubbon Park Kasturba Road Central Bengaluru'],
  ['majestic', 'Kempegowda Bus Station (Majestic), Bengaluru', 'Kempegowda Bus Station, Majestic, Bengaluru, Karnataka 560009', 12.9779, 77.5713, 'Majestic Bus Stand Kempegowda Railway Station Bengaluru'],
  ['indiranagar', 'Indiranagar 100 Feet Road, Bengaluru', '100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038', 12.9784, 77.6408, 'Indiranagar 100 Feet Road Domlur CMH Road Bengaluru'],
  ['koramangala', 'Koramangala 5th Block, Bengaluru', '5th Block, Koramangala, Bengaluru, Karnataka 560095', 12.9352, 77.6245, 'Koramangala 5th Block Forum Mall Sony World Bengaluru'],
  ['hsr-layout', 'HSR Layout Sector 2, Bengaluru', 'Sector 2, HSR Layout, Bengaluru, Karnataka 560102', 12.9121, 77.6446, 'HSR Layout Sector 2 BDA Complex 27th Main Bengaluru'],
  ['jayangar', 'Jayanagar 4th Block, Bengaluru', '4th Block, Jayanagar, Bengaluru, Karnataka 560011', 12.9299, 77.5838, 'Jayanagar 4th Block Complex Bengaluru'],
  ['malleshwaram', 'Malleshwaram 8th Cross, Bengaluru', '8th Cross, Malleshwaram, Bengaluru, Karnataka 560003', 13.0068, 77.5692, 'Malleshwaram 8th Cross Sampige Road Bengaluru'],
  ['whitefield', 'Whitefield ITPL, Bengaluru', 'ITPL Main Road, Whitefield, Bengaluru, Karnataka 560066', 12.9856, 77.7368, 'Whitefield ITPL Hope Farm Brigade Tech Park Bengaluru'],
  ['electronic-city', 'Electronic City Phase 1, Bengaluru', 'Electronic City Phase 1, Bengaluru, Karnataka 560100', 12.8452, 77.6602, 'Electronic City Phase 1 Infosys Gate Bengaluru'],
  ['marathahalli', 'Marathahalli Bridge, Bengaluru', 'Marathahalli Bridge, Bengaluru, Karnataka 560037', 12.9591, 77.6974, 'Marathahalli Bridge Outer Ring Road Bengaluru'],
  ['bellandur', 'Bellandur Junction, Bengaluru', 'Bellandur, Bengaluru, Karnataka 560103', 12.9304, 77.6784, 'Bellandur Junction Outer Ring Road Ecospace Bengaluru'],
  ['hebbal', 'Hebbal Flyover, Bengaluru', 'Hebbal, Bengaluru, Karnataka 560024', 13.0358, 77.5970, 'Hebbal Flyover Manyata Tech Park Bengaluru'],
  ['yeshwanthpur', 'Yeshwanthpur Junction, Bengaluru', 'Yeshwanthpur, Bengaluru, Karnataka 560022', 13.0236, 77.5520, 'Yeshwanthpur Railway Station Orion Mall Bengaluru'],
  ['rajajinagar', 'Rajajinagar Metro, Bengaluru', 'Rajajinagar, Bengaluru, Karnataka 560010', 12.9915, 77.5560, 'Rajajinagar Metro Navrang Bengaluru'],
  ['banashankari', 'Banashankari Temple, Bengaluru', 'Banashankari, Bengaluru, Karnataka 560070', 12.9255, 77.5468, 'Banashankari Temple Bus Stand Bengaluru'],
  ['jayanagar-9th', 'Jayanagar 9th Block, Bengaluru', '9th Block, Jayanagar, Bengaluru, Karnataka 560069', 12.9200, 77.5830, 'Jayanagar 9th Block Big Bazaar Bengaluru'],
  ['yelahanka', 'Yelahanka New Town, Bengaluru', 'Yelahanka New Town, Bengaluru, Karnataka 560064', 13.1007, 77.5963, 'Yelahanka New Town Railway Station Bengaluru'],
  ['airport', 'Kempegowda International Airport, Bengaluru', 'Kempegowda International Airport, Devanahalli, Bengaluru, Karnataka 560300', 13.1986, 77.7066, 'Kempegowda Airport BLR Terminal Bengaluru'],
  ['mg-road-jaipur', 'MI Road, Jaipur', 'Mirza Ismail Road, Jaipur, Rajasthan 302001', 26.9124, 75.7873, 'MI Road Jaipur Rajasthan'],
  ['connaught-place', 'Connaught Place, New Delhi', 'Connaught Place, New Delhi, Delhi 110001', 28.6315, 77.2167, 'Connaught Place Rajiv Chowk New Delhi Delhi'],
  ['bkc-mumbai', 'Bandra Kurla Complex, Mumbai', 'Bandra Kurla Complex, Mumbai, Maharashtra 400051', 19.0655, 72.8686, 'BKC Bandra Kurla Complex Mumbai Maharashtra'],
].map(([id, name, address, lat, lng, keywords]) =>
  Object.freeze({ id, name, label: name, address, lat, lng, keywords }),
);

export const LOCAL_PLACES = Object.freeze(RAW_PLACES);

function haystack(place) {
  return `${place.name} ${place.address} ${place.keywords}`.toLowerCase();
}

const PLACE_HAYSTACKS = new Map(LOCAL_PLACES.map((place) => [place.id, haystack(place)]));

export function searchLocalPlaces(query, { limit = 5 } = {}) {
  const normalized = String(query || '').trim().toLowerCase();
  if (!normalized) return [];

  const terms = normalized.split(/\s+/).filter(Boolean);
  const matches = [];

  for (const place of LOCAL_PLACES) {
    const text = PLACE_HAYSTACKS.get(place.id);
    const everyTermMatches = terms.every((term) => text.includes(term));
    if (!everyTermMatches) continue;

    const label = place.name.toLowerCase();
    const address = place.address.toLowerCase();
    // Prefer direct name matches, then addresses that start with the query.
    let score = 0;
    if (label === normalized) score += 100;
    else if (label.startsWith(normalized)) score += 60;
    else if (label.includes(normalized)) score += 40;
    if (address.startsWith(normalized)) score += 20;
    score += terms.filter((term) => label.includes(term)).length * 5;

    matches.push({ place, score });
  }

  matches.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
  return matches.slice(0, limit).map((entry) => entry.place);
}

function distanceSquaredMeters(from, to) {
  // Equirectangular approximation is plenty for ranking nearby demo places.
  const latScale = 111_320;
  const lngScale = Math.cos((from.lat * Math.PI) / 180) * 111_320;
  const dLat = (to.lat - from.lat) * latScale;
  const dLng = (to.lng - from.lng) * lngScale;
  return dLat * dLat + dLng * dLng;
}

export function reverseLocalPlace({ lat, lng }) {
  let nearest = null;
  let nearestDistance = Infinity;

  for (const place of LOCAL_PLACES) {
    const distance = distanceSquaredMeters({ lat, lng }, place);
    if (distance < nearestDistance) {
      nearest = place;
      nearestDistance = distance;
    }
  }

  if (!nearest) return null;
  return nearest;
}
