/** Real rivers, islands and regions in the way of a sentence: "the Nile", "Patagonia", "in the Philippines". */
interface Named {
  name: string;
  kind: string;
}

/** Deserts, highlands and wetlands that take an article though they are one plain word. */
const THE_LAND = /^(Altiplano|Betpak-Dala|Caatinga|Drakensberg|Namib|Ogaden|Pantanal|Punjab|Qinling|Riverina|Sahara|Sahel|Selva|Sikhote-Alin|Sudd|Taklamakan|Ténéré)$/;
/** Names of more than one word that take none. */
const BARE_LAND = /(^(Cape|Central America|West Antarctica|Mainland|Serra|El|Entre)\b| Land$)/;
/** Islands that are many, or a country, which one lives in and not on. */
const IN_ISLES = /^(the (British Isles|Comoros|Greater Antilles|Lesser Antilles|Philippines)|Cape Verde|Japan|Labrador|Melanesia|New Zealand|Nova Scotia|Polynesia|Tasmania)$|(Islands|Archipelago|Chain)$/;
const THE_ISLE = /^(British Isles|Comoros|Greater Antilles|Lesser Antilles|Philippines|North Island|South Island)$|(Islands|Archipelago|Chain)$/;

const tidy = (name: string) => name.replace(/ \(.*\)$|\/.*$/, '').replace(/\s+/g, ' ');

/** "the Nile"; empty for a river without a real name. */
export function riverName(river: Named | undefined): string {
  if (!river?.name || river.name.includes('.')) return '';
  const name = tidy(river.name);
  return /^La /.test(name) ? name : `the ${name}`;
}

/** "Patagonia", "the Alps", "the Philippines"; empty for land without a real name. */
export function landName(land: Named | undefined): string {
  if (!land?.name || land.name.includes('.')) return '';
  const name = tidy(land.name).replace(/^horn/, 'Horn').replace(/^Mainland Tasmania$/, 'Tasmania').replace(/^Enugu Nigeria$/, 'Enugu');
  if (name.startsWith('the ')) return name;
  const the = land.kind === 'island' ? THE_ISLE.test(name) : THE_LAND.test(name) || ((name.includes(' ') || name.endsWith('s')) && !BARE_LAND.test(name));
  return the ? `the ${name}` : name;
}

/** "on the Nile", "in Patagonia", "in the Philippines", "on Java"; empty if neither has a real name. */
export function situated(river: Named | undefined, land: Named | undefined): string {
  const water = riverName(river);
  if (water) return `on ${water}`;
  const name = landName(land);
  if (!name) return '';
  return `${land!.kind === 'island' && !IN_ISLES.test(name) ? 'on' : 'in'} ${name}`;
}
