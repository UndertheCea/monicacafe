"use client";

// Registers the English messages for client components (#697). The root layout renders this or ZhTWMessages,
// never both, so the browser loads only the active locale's chunk.
import { registerMessages } from "@/lib/i18n/core";
import { en } from "@/lib/i18n/messages.en";

registerMessages("en", en);

// Renders nothing: rendering it is what loads this module (LocaleMessages puts it beside the page, #940).
export function EnMessages() {
  return null;
}
