// Script-scope declarations so renderer.ts compiles as a plain browser script (no imports).
type OverlayBridge = import("../shared/types").OverlayBridge;
type PriceItem = import("../shared/types").PriceItem;
type PriceSearchResult = import("../shared/types").PriceSearchResult;
type RaidState = import("../shared/types").RaidState;
type PlayerFix = import("../shared/types").PlayerFix;
type MinimapMode = import("../shared/types").MinimapMode;
type MapAssets = import("../shared/types").MapAssets;
type Settings = import("../shared/types").Settings;

interface Window {
  overlay: OverlayBridge;
}
type QuestsData = import("../shared/types").QuestsData;
type QuestInfo = import("../shared/types").QuestInfo;
type QuestStep = import("../shared/types").QuestStep;
type AmmoStats = import("../shared/types").AmmoStats;
type BarterOffer = import("../shared/types").BarterOffer;
type AmmoChart = import("../shared/types").AmmoChart;
type AmmoRow = import("../shared/types").AmmoRow;
