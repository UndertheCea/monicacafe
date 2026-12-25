"use client";

// Registers the zh-TW messages for client components (#697). The root layout renders this or EnMessages,
// never both, so the browser loads only the active locale's chunk.
import { registerMessages } from "@/lib/i18n/core";
import { zhTW } from "@/lib/i18n/messages.zh-TW";

registerMessages("zh-TW", zhTW);

// Renders nothing: rendering it is what loads this module (LocaleMessages puts it beside the page, #940).
export function ZhTWMessages() {
  return null;
}
