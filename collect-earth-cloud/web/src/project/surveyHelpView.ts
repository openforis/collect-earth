// The AI assistant's help in the survey designer (SurveyHelp.tsx): what its answers become in the designer.

import type { DesignListItem, SuggestedItem, SurveyOperation } from "../api";
import { listOptions } from "./surveyLogicView";

/** The items ticked, added as the coordinator's would be: each item, then its description, in the language being edited */
export function suggestedItemOps(list: string, items: readonly SuggestedItem[], language: string, under?: string): SurveyOperation[] {
  return items.flatMap((i): SurveyOperation[] => [
    { op: "addItem", list, item: { code: i.code, label: { [language]: i.label } }, ...(under !== undefined ? { under } : {}) },
    ...(i.description ? [{ op: "setText", target: { kind: "item", list, code: i.code }, part: "help", language, text: i.description } as const] : []),
  ]);
}

/** The descriptions kept, as the items' texts in the language being edited; those emptied left out */
export function itemDescriptionOps(list: string, texts: Readonly<Record<string, string>>, language: string): SurveyOperation[] {
  return Object.entries(texts)
    .filter(([, text]) => text.trim() !== "")
    .map(([code, text]) => ({ op: "setText", target: { kind: "item", list, code }, part: "help", language, text: text.trim() }));
}

/** The items of a list with no description in the language being edited, at every level */
export function itemsWithoutDescription(items: readonly DesignListItem[], language: string): DesignListItem[] {
  return listOptions(items).filter((i) => !(i.help[language] ?? "").trim());
}
