// Stage 1 bilingual dictionary: zh-TW is primary, English secondary.
// Messages live in messages.zh-TW.ts / messages.en.ts; add keys to both (TypeScript enforces parity via `Messages`).
// This module registers BOTH locales, so it is for the server and tests only. Client components import
// `./core` instead and get the active locale's messages from the root layout (#697).
import { registerMessages, type Locale, type Messages } from "./core.ts";
import { en } from "./messages.en.ts";
import { zhTW } from "./messages.zh-TW.ts";

export * from "./core.ts";

registerMessages("zh-TW", zhTW);
registerMessages("en", en);

export const DICTS: Record<Locale, Messages> = { "zh-TW": zhTW, en };
