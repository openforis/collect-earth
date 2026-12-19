// The AI assistant's new attributes in words (QuestionsAssistant.tsx): what each would be once added
import type { DesignList, DesignListItem, DesignQuestion, QuestionsProposal } from "../api";
import { conditionWords, questionLabel, requiredWords, ruleWords, textIn, type Words } from "./surveyDesignView";

/** A list's answers in words, those under an answer after it in brackets: "Forest (F) [Natural (FN), Plantation (FP)], Cropland (C)" */
export function itemsWords(w: Words, items: readonly DesignListItem[]): string {
  return items
    .map((i) => {
      const own = `${textIn(i.label, w.language, w.design.languages) || i.code} (${i.code})`;
      return i.items.length > 0 ? `${own} [${itemsWords(w, i.items)}]` : own;
    })
    .join(", ");
}

/** The words of the survey with the proposal's attributes and lists in it: its conditions name them */
export function proposalWords(w: Words, p: Pick<QuestionsProposal, "questions" | "lists">): Words {
  return {
    ...w,
    questions: new Map([...w.questions, ...p.questions.map((q) => [q.name, q] as const)]),
    lists: new Map([...w.lists, ...p.lists.map((l) => [l.name, l] as const)]),
  };
}

/** What an attribute of the proposal is, in lines: its kind, list, required, when it is relevant, checks, help */
export function questionLines(w: Words, q: DesignQuestion, newLists: ReadonlySet<string>): string[] {
  const { t } = w;
  const local = (text: DesignQuestion["label"]) => textIn(text, w.language, w.design.languages);
  const lines: string[] = [];
  const list: DesignList | undefined = q.list ? w.lists.get(q.list) : undefined;
  // A sub-list: the answers under the one given to another question (whose line says the list)
  if (q.parentQuestion) lines.push(t("survey.write.subList", { question: questionLabel(w, q.parentQuestion) }));
  else if (list) {
    lines.push(newLists.has(list.name) ? t("survey.assist.newList", { items: itemsWords(w, list.items) }) : t("survey.assist.list", { list: local(list.label) || list.name }));
  }
  const required = requiredWords(w, q);
  if (required) lines.push(required);
  if (q.shownWhen) lines.push(t("survey.shownWhen", { condition: conditionWords(w, q.shownWhen) }));
  for (const rule of q.rules) lines.push(ruleWords(w, rule, q));
  const help = local(q.help);
  if (help) lines.push(t("survey.write.help", { text: help }));
  return lines;
}

