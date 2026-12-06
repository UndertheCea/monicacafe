"use client";

// Registers the zh-TW messages for client components (#697). The root layout renders this or EnMessages,
// never both, so the browser loads only the active locale's chunk.
import { registerMessages } from "@/lib/i18n/core";
import { zhTW } from "@/lib/i18n/messages.zh-TW";

registerMessages("zh-TW", zhTW);

export function ZhTWMessages({ children }: { children: React.ReactNode }) {
  return children;
}
