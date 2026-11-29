// Where each map's SVG sits in game coordinates. Copied from tarkov.dev's src/data/maps.json
// (github.com/the-hideout/tarkov-dev, interactive maps with SVG art). Map art by Shebuka and the
// tarkov.dev team (github.com/the-hideout/tarkov-dev-svg-maps), downloaded at runtime.
// The Lab, Labyrinth and Icebreaker only have tile maps on tarkov.dev, so they aren't here yet.
import type { MapConfig } from "../shared/types";

export const MAPS: Record<string, MapConfig> = {
  "streets-of-tarkov": { key: "streets-of-tarkov", name: "Streets", svgPath: "https://assets.tarkov.dev/maps/svg/StreetsOfTarkov.svg", svgLayer: "Ground_Level", transform: [0.38, 0, 0.38, 0], coordinateRotation: 180, bounds: [[323, -295], [-280, 532]] },
  "ground-zero": { key: "ground-zero", name: "Ground Zero", svgPath: "https://assets.tarkov.dev/maps/svg/GroundZero.svg", svgLayer: "Ground_Level", transform: [0.524, 167.3, 0.524, 65.1], coordinateRotation: 180, bounds: [[249, -124], [-99, 364]] },
  customs: { key: "customs", name: "Customs", svgPath: "https://assets.tarkov.dev/maps/svg/Customs.svg", svgLayer: "Ground_Level", transform: [0.239, 168.65, 0.239, 136.35], coordinateRotation: 180, bounds: [[698, -307], [-372, 237]] },
  factory: { key: "factory", name: "Factory", svgPath: "https://assets.tarkov.dev/maps/svg/Factory.svg", svgLayer: "Ground_Floor", transform: [1.629, 119.9, 1.629, 139.3], coordinateRotation: 90, bounds: [[77, -64.5], [-65.5, 67.4]] },
  interchange: { key: "interchange", name: "Interchange", svgPath: "https://assets.tarkov.dev/maps/svg/Interchange.svg", svgLayer: "Ground_Level", transform: [0.265, 150.6, 0.265, 134.6], coordinateRotation: 180, bounds: [[598, -442], [-433, 426]] },
  lighthouse: { key: "lighthouse", name: "Lighthouse", svgPath: "https://assets.tarkov.dev/maps/svg/Lighthouse.svg", svgLayer: "Ground_Level", transform: [0.2, 0, 0.2, 0], coordinateRotation: 180, bounds: [[515, -998], [-545, 725]] },
  // Reserve's SVG uses its own svgBounds rather than the marker bounds.
  reserve: { key: "reserve", name: "Reserve", svgPath: "https://assets.tarkov.dev/maps/svg/Reserve.svg", svgLayer: "Ground_Level", transform: [0.395, 122.0, 0.395, 137.65], coordinateRotation: 180, bounds: [[289, -274], [-303, 272]] },
  shoreline: { key: "shoreline", name: "Shoreline", svgPath: "https://assets.tarkov.dev/maps/svg/Shoreline.svg", svgLayer: "Ground_Level", transform: [0.16, 83.2, 0.16, 111.1], coordinateRotation: 180, bounds: [[504, -415], [-1056, 618]] },
  terminal: { key: "terminal", name: "Terminal", svgPath: "https://assets.tarkov.dev/maps/svg/Terminal.svg", svgLayer: "Ground_Level", transform: [0.2, 0, 0.2, 0], coordinateRotation: 180, bounds: [[463, -580], [-433, 475]] },
  woods: { key: "woods", name: "Woods", svgPath: "https://assets.tarkov.dev/maps/svg/Woods.svg", svgLayer: "Ground_Level", transform: [0.1855, 112.95, 0.1855, 167.85], coordinateRotation: 180, bounds: [[646, -914], [-761, 442]] },
};

/** Log map ids ("Location: bigmap") → tarkov.dev keys. */
const LOG_ID_TO_KEY: Record<string, string> = {
  bigmap: "customs",
  factory4_day: "factory",
  factory4_night: "factory",
  woods: "woods",
  shoreline: "shoreline",
  interchange: "interchange",
  laboratory: "the-lab",
  rezervbase: "reserve",
  lighthouse: "lighthouse",
  tarkovstreets: "streets-of-tarkov",
  sandbox: "ground-zero",
  sandbox_high: "ground-zero",
  labyrinth: "the-labyrinth",
};

export function logIdToMapKey(id: string | null): string | null {
  return id ? (LOG_ID_TO_KEY[id.toLowerCase()] ?? null) : null;
}
