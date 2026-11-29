// Script-scope declarations for settings.ts (a plain browser script, no imports).
type SettingsApi = import("../shared/types").SettingsBridge;
type AppSettings = import("../shared/types").Settings;

interface Window {
  settingsApi: SettingsApi;
}
type UpdateCheck = import("../shared/types").UpdateCheck;
