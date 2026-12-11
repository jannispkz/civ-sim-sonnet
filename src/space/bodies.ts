/**
 * The Moon and Mars as they are: their sizes and their great features, in the right places and
 * under their real names. Latitude is north, longitude east, in degrees; sizes are diameters in
 * kilometres, to the nearest sensible figure. Everything here is drawn by `surface.ts`: no pictures
 * or measured heights are shipped.
 */
import type { Body } from '../shared/world.ts';

export type { Body };

export type FeatureKind =
  /** A dark plain of old lava (the Moon). */
  | 'mare'
  /** A great low floor left by an impact. */
  | 'basin'
  | 'crater'
  | 'mountains'
  | 'volcano'
  | 'canyon'
  /** A patch of darker or paler ground that telescopes have named (Mars). */
  | 'albedo'
  /** A plain or highland that is more a name than a shape. */
  | 'region'
  | 'cap';

export interface Feature {
  name: string;
  kind: FeatureKind;
  lat: number;
  lon: number;
  /** Diameter, or length for ranges and canyons, in km. */
  size: number;
  /** Width over length, for what is not round. */
  narrow?: number;
  /** Degrees anticlockwise from east of the long axis. */
  turn?: number;
  /** A fresh crater with bright rays, and how far they run in radii. */
  rays?: number;
  /** A crater with a dark lava floor. */
  dark?: boolean;
  /** How much darker (below 0) or paler (above 0) the ground is, from -1 to 1. */
  tone?: number;
  /** Height of a mountain or depth of a canyon, in km. */
  height?: number;
  /** A canyon's course: longitude, latitude pairs. */
  path?: number[];
  /** Not written on the globe: drawn only. */
  quiet?: boolean;
}

export interface BodyFacts {
  body: Body;
  name: string;
  radius: number;
  features: Feature[];
  /** One line on what it is like there. */
  about: string;
}

type More = Partial<Omit<Feature, 'name' | 'kind' | 'lat' | 'lon' | 'size'>>;
const f = (kind: FeatureKind, name: string, lat: number, lon: number, size: number, more: More = {}): Feature => ({ name, kind, lat, lon, size, ...more });

const MOON: Feature[] = [
  f('basin', 'South Pole-Aitken Basin', -53, -169, 2400, { tone: -0.35 }),
  f('mare', 'Oceanus Procellarum', 19, -56, 1900, { narrow: 0.75, turn: 100 }),
  f('mare', 'Mare Imbrium', 34, -17, 1150),
  f('mare', 'Mare Serenitatis', 27, 18, 680),
  f('mare', 'Mare Tranquillitatis', 9, 31, 820, { narrow: 0.85 }),
  f('mare', 'Mare Crisium', 17, 59, 520, { narrow: 0.85 }),
  f('mare', 'Mare Fecunditatis', -8, 52, 760, { narrow: 0.7, turn: 75 }),
  f('mare', 'Mare Nectaris', -15, 35, 340),
  f('mare', 'Mare Nubium', -21, -17, 700),
  f('mare', 'Mare Humorum', -24, -39, 390),
  f('mare', 'Mare Frigoris', 57, 0, 1500, { narrow: 0.17 }),
  f('mare', 'Mare Vaporum', 13, 4, 240),
  f('mare', 'Mare Cognitum', -10, -23, 350),
  f('mare', 'Mare Insularum', 7, -31, 510, { narrow: 0.8 }),
  f('mare', 'Sinus Medii', 2, 1, 290),
  f('mare', 'Sinus Iridum', 45, -31, 250),
  f('mare', 'Mare Humboldtianum', 57, 81, 230),
  f('mare', 'Mare Smythii', 1, 87, 370),
  f('mare', 'Mare Marginis', 13, 86, 360, { tone: 0.35 }),
  f('mare', 'Mare Australe', -45, 92, 600, { tone: 0.45 }),
  f('mare', 'Mare Orientale', -19, -93, 300),
  f('basin', 'Orientale rings', -19, -93, 930, { quiet: true }),
  f('mare', 'Mare Moscoviense', 27, 148, 280),
  f('mare', 'Mare Ingenii', -34, 164, 300, { tone: 0.2 }),
  f('basin', 'Apollo', -36, -151, 530),
  f('basin', 'Hertzsprung', 2, -129, 560),
  f('basin', 'Korolev', -4, -157, 430),
  f('basin', 'Mendeleev', 6, 141, 320),
  f('basin', 'Schrödinger', -75, 133, 310),
  f('crater', 'Tycho', -43.3, -11.4, 86, { rays: 28 }),
  f('crater', 'Copernicus', 9.6, -20.1, 93, { rays: 8 }),
  f('crater', 'Kepler', 8.1, -38, 32, { rays: 9 }),
  f('crater', 'Aristarchus', 23.7, -47.4, 40, { rays: 5, tone: 0.8 }),
  f('crater', 'Plato', 51.6, -9.4, 101, { dark: true }),
  f('crater', 'Archimedes', 29.7, -4, 81, { dark: true }),
  f('crater', 'Clavius', -58.4, -14.4, 231),
  f('crater', 'Ptolemaeus', -9.3, -1.9, 154),
  f('crater', 'Alphonsus', -13.4, -2.8, 119),
  f('crater', 'Theophilus', -11.4, 26.4, 100),
  f('crater', 'Langrenus', -8.9, 61, 132, { rays: 6 }),
  f('crater', 'Petavius', -25.1, 60.4, 177),
  f('crater', 'Grimaldi', -5.5, -68.4, 173, { dark: true }),
  f('crater', 'Schickard', -44.4, -55.3, 227),
  f('crater', 'Aristoteles', 50.2, 17.4, 87),
  f('crater', 'Posidonius', 31.8, 29.9, 95),
  f('crater', 'Gassendi', -17.5, -39.9, 110),
  f('crater', 'Proclus', 16.1, 46.8, 28, { rays: 10 }),
  f('crater', 'Tsiolkovskiy', -20.4, 129, 185, { dark: true }),
  f('crater', 'Daedalus', -5.9, 179.4, 93),
  f('crater', 'Jackson', 22.4, -163.1, 71, { rays: 20 }),
  f('crater', 'Giordano Bruno', 36, 102.8, 24, { rays: 18 }),
  f('crater', 'Antoniadi', -69.7, -172, 143),
  f('crater', 'Compton', 55.3, 103.8, 162),
  f('crater', 'Hermite', 86, -90, 104),
  f('crater', 'Peary', 88.6, 33, 79),
  f('crater', 'Shackleton', -89.7, 0, 21),
  f('crater', 'Haworth', -87.45, -5, 51),
  f('crater', 'Shoemaker', -88.1, 45, 51),
  f('crater', 'Faustini', -87.2, 77, 42),
  f('crater', 'de Gerlache', -88.5, -87, 32),
  f('crater', 'Cabeus', -84.9, -35, 100),
  f('mountains', 'Malapert Mountain', -86, 3, 60, { height: 5, narrow: 0.6 }),
  f('mountains', 'Montes Apenninus', 19.5, -3.5, 600, { height: 4, narrow: 0.16, turn: 35 }),
  f('mountains', 'Montes Alpes', 46.5, -0.8, 280, { height: 2.4, narrow: 0.25, turn: -45 }),
  f('mountains', 'Montes Caucasus', 38.4, 10, 445, { height: 3.5, narrow: 0.15, turn: 80 }),
  f('mountains', 'Montes Carpatus', 14.8, -24, 360, { height: 2, narrow: 0.15 }),
  f('mountains', 'Montes Jura', 47.5, -36, 420, { height: 3, narrow: 0.18, turn: 20 }),
  f('region', 'Marius Hills', 13.6, -56, 200),
  f('region', 'Reiner Gamma', 7.5, -59, 70, { tone: 0.7 }),
];

const MARS: Feature[] = [
  // The dark markings, as they have been drawn from Earth for centuries.
  f('albedo', 'Mare Acidalium', 48, -28, 1700, { tone: -0.75, narrow: 0.75, turn: 60 }),
  f('albedo', 'Mare Erythraeum', -26, -35, 2600, { tone: -0.6, narrow: 0.4, turn: 8 }),
  f('albedo', 'Solis Lacus', -25, -86, 750, { tone: -0.65, narrow: 0.65 }),
  f('albedo', 'Sinus Meridiani', -6, -2, 900, { tone: -0.7, narrow: 0.45 }),
  f('albedo', 'Sinus Sabaeus', -8, 22, 2000, { tone: -0.65, narrow: 0.18, turn: 3 }),
  f('albedo', 'Mare Tyrrhenum', -19, 98, 2100, { tone: -0.6, narrow: 0.38, turn: 8 }),
  f('albedo', 'Mare Cimmerium', -26, 140, 2400, { tone: -0.65, narrow: 0.32, turn: -12 }),
  f('albedo', 'Mare Sirenum', -30, -152, 1900, { tone: -0.65, narrow: 0.28, turn: -20 }),
  f('albedo', 'Utopia dark ground', 52, 100, 1600, { tone: -0.3, narrow: 0.55, quiet: true }),
  f('albedo', 'Vastitas Borealis', 65, -110, 2800, { tone: -0.2, narrow: 0.28, quiet: true }),
  f('albedo', 'Syrtis Major', 9, 70, 1400, { tone: -0.9, narrow: 0.6, turn: 85 }),
  f('region', 'Arabia Terra', 22, 15, 2800, { tone: 0.25 }),
  f('region', 'Amazonis Planitia', 24, -160, 2200, { tone: 0.2 }),
  f('region', 'Tharsis', 5, -98, 3000, { tone: 0.12 }),
  f('region', 'Elysium Planitia', 4, 155, 2000, { tone: 0.15 }),
  f('region', 'Noachis Terra', -45, 5, 2000),
  f('region', 'Terra Cimmeria', -48, 145, 2000),
  f('region', 'Arcadia Planitia', 47, -170, 1900, { tone: 0.1 }),
  f('region', 'Chryse Planitia', 27, -40, 1300, { tone: 0.05 }),
  f('region', 'Meridiani Planum', 1, -3, 700),
  f('region', 'Deuteronilus Mensae', 44, 23, 600),
  f('region', 'Phlegra Montes', 40, 163, 500),
  f('basin', 'Hellas Planitia', -42.4, 70.5, 2300, { height: 7, tone: 0.55 }),
  f('basin', 'Argyre Planitia', -49.7, -43, 1500, { height: 4, tone: 0.35 }),
  f('basin', 'Isidis Planitia', 13.9, 88.4, 1200, { height: 3, tone: 0.25 }),
  f('basin', 'Utopia Planitia', 45, 112, 2800, { height: 2 }),
  f('volcano', 'Olympus Mons', 18.65, -133.8, 610, { height: 21 }),
  f('volcano', 'Ascraeus Mons', 11.9, -104.5, 460, { height: 15 }),
  f('volcano', 'Pavonis Mons', 1.5, -113, 375, { height: 11 }),
  f('volcano', 'Arsia Mons', -8.4, -120.1, 435, { height: 12 }),
  f('volcano', 'Alba Mons', 40.5, -109.6, 1200, { height: 4 }),
  f('volcano', 'Elysium Mons', 25, 147.2, 400, { height: 9 }),
  f('canyon', 'Valles Marineris', -13, -68, 4000, { height: 7, path: [-96, -7.5, -89, -7, -83, -8, -76, -9.5, -69, -11.5, -63, -13.5, -57, -13, -50, -13.5, -44, -13, -38, -10] }),
  f('canyon', 'Melas and Candor', -9, -73, 700, { height: 8, quiet: true, path: [-78, -6, -72, -7, -68, -8.5] }),
  f('canyon', 'Noctis Labyrinthus', -7, -101, 900, { height: 4, path: [-106, -6, -102, -8, -99, -6, -96, -7.5] }),
  f('canyon', 'Kasei Valles', 25, -63, 1500, { height: 1.5, quiet: true, path: [-76, 18, -70, 27, -60, 26, -50, 25] }),
  f('crater', 'Gale', -5.4, 137.8, 154),
  f('crater', 'Jezero', 18.4, 77.7, 45),
  f('crater', 'Gusev', -14.5, 175.4, 166),
  f('crater', 'Schiaparelli', -2.7, 16.7, 460),
  f('crater', 'Huygens', -14, 55.5, 460),
  f('crater', 'Cassini', 23.4, 32, 400),
  f('crater', 'Antoniadi', 21.5, 61, 390),
  f('crater', 'Newton', -40, -158, 300),
  f('crater', 'Lyot', 50.4, 29.3, 230),
  f('crater', 'Korolev', 72.8, 164.6, 82, { tone: 0.9 }),
  f('cap', 'Planum Boreum', 89, 0, 1100),
  f('cap', 'Planum Australe', -86, 160, 420),
];

export const BODIES: Record<Body, BodyFacts> = {
  moon: { body: 'moon', name: 'The Moon', radius: 1737.4, features: MOON, about: 'No air and no weather. A day and its night last a month. Three days from Earth.' },
  mars: { body: 'mars', name: 'Mars', radius: 3389.5, features: MARS, about: 'Thin cold air, a day of 24 hours 39 minutes and a year of 687 days. Seven months from Earth, when the planets line up.' },
};

/** What kind of thing a feature is, for the people reading. */
export const FEATURE_WORDS: Record<FeatureKind, string> = { mare: 'Sea of old lava', basin: 'Impact basin', crater: 'Crater', mountains: 'Mountains', volcano: 'Volcano', canyon: 'Canyon', albedo: 'Marking', region: 'Region', cap: 'Ice cap' };
