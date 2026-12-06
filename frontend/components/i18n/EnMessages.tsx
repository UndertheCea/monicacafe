"use client";

// Registers the English messages for client components (#697). The root layout renders this or ZhTWMessages,
// never both, so the browser loads only the active locale's chunk.
import { registerMessages } from "@/lib/i18n/core";
import { en } from "@/lib/i18n/messages.en";

registerMessages("en", en);

export function EnMessages({ children }: { children: React.ReactNode }) {
  return children;
}
