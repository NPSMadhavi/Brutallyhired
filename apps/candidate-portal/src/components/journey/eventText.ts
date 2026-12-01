import type { PublicEvent } from "@verity/shared";
import { useTranslation } from "react-i18next";
import { useFormat } from "@/lib/format";

function cleanRenderedText(text: string): string {
  return text
    .replace(/\{\{[^}]+\}\}/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s*·\s*$/g, "")
    .replace(/^\s*·\s*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function humanizeType(type: string): string {
  return type
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Public events carry only ids, titles and dates; text comes from the message catalog. */
export function useEventText() {
  const { t, i18n } = useTranslation();
  const f = useFormat();
  return (e: Pick<PublicEvent, "type" | "data">) => {
    const d = (e.data ?? {}) as Record<string, string | undefined>;
    const dateSrc = d.respondBy ?? d.startDate ?? d.dueAt;
    const defaultTitle =
      d.title ||
      d.roundTitle ||
      d.assessmentTitle ||
      (e.type.startsWith("interview") ? "Interview Session" : e.type.startsWith("assessment") ? "Technical Assessment" : "");
    const vars = {
      ...d,
      title: defaultTitle,
      reference: d.reference ?? "",
      when: d.startsAt ? f.dateTime(d.startsAt) : (d.when ?? ""),
      date: dateSrc ? f.date(dateSrc) : "",
    };
    const titleKey = `events.${e.type}.title`;
    const bodyKey = `events.${e.type}.body`;
    const rawTitle = i18n.exists(titleKey) ? t(titleKey, vars) : humanizeType(e.type);
    const rawBody = i18n.exists(bodyKey) ? t(bodyKey, vars) : (d.reason ?? "");
    return {
      title: cleanRenderedText(rawTitle) || humanizeType(e.type),
      body: cleanRenderedText(rawBody),
    };
  };
}
