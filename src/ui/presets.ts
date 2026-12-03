// Three real plots in zone พ.3 (2556 plan), one click each (R37). Rings copied from the test fixtures
// (tests/fixtures/plots.json); labels state the zone and the frontage road the app detects for them.
import type { LngLat } from "./data";

export interface Preset { id: string; label: string; /** D-B22: short name for the top-bar example buttons */ short: string; /** small secondary text: zone code and road */ note: string; ring: LngLat[] }

export const PRESETS: Preset[] = [
  {
    id: "sukhumvit_p333_L",
    label: "Corner L-shaped plot on Sukhumvit Road (commercial zone)",
    short: "L-shaped, Sukhumvit",
    note: "พ.3-33 · faces Sukhumvit Road",
    ring: [[100.6010088, 13.7053296], [100.6008495, 13.705656], [100.600474, 13.7054807], [100.6005536, 13.7053175], [100.6007205, 13.7053954], [100.6008002, 13.7052322]],
  },
  {
    id: "sukhumvit_p331_rect",
    label: "Rectangular plot on Sukhumvit Road near Soi 79",
    short: "Rectangle, Sukhumvit",
    note: "พ.3-31 · faces Sukhumvit Road",
    ring: [[100.6006386, 13.7067601], [100.6007979, 13.7064336], [100.6011734, 13.7066089], [100.6010141, 13.7069354]],
  },
  {
    id: "pointC_sq30",
    label: "Small 30 m square plot on a side street",
    short: "30 m square, side soi",
    note: "พ.3-33 · faces an unnamed residential road",
    ring: [[100.5948613, 13.7108643], [100.5951387, 13.7108643], [100.5951387, 13.7111357], [100.5948613, 13.7111357]],
  },
];
