// The AI assistant's new attributes in words (QuestionsAssistant.tsx): what each would be once added
import type { DesignList, DesignQuestion, QuestionsProposal } from "../api";
import { conditionWords, requiredWords, ruleWords, textIn, type Words } from "./surveyDesignView";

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
  if (list) {
    lines.push(
      newLists.has(list.name)
        ? t("survey.assist.newList", { items: list.items.map((i) => `${local(i.label) || i.code} (${i.code})`).join(", ") })
        : t("survey.assist.list", { list: local(list.label) || list.name }),
    );
  }
  const required = requiredWords(w, q);
  if (required) lines.push(required);
  if (q.shownWhen) lines.push(t("survey.shownWhen", { condition: conditionWords(w, q.shownWhen) }));
  for (const rule of q.rules) lines.push(ruleWords(w, rule, q));
  const help = local(q.help);
  if (help) lines.push(t("survey.write.help", { text: help }));
  return lines;
}

