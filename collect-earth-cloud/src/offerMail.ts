// "You were added to a project": the mail a person gets when a coordinator adds their account to a project by its
// username or email (POST /v1/projects/:pid/offers), to the account's confirmed address only. They are not a member
// until they accept: in Collect Earth, which asks at its start, or on the dashboard's projects page. In the dashboard's
// five languages, as plain text and simple HTML (digestText.ts's renderers). Transactional: one mail per adding, no
// unsubscribe link; it names the project, the role and who added them, nothing collected.
import { fill, oneLine, renderHtml, renderText, type MailLine } from './digestText.js';
import type { MailMessage } from './mail.js';
import type { MailLanguage } from './types.js';
import type { Role } from './wire/account.js';

const en = {
  subject: '{server}: you were added to {project}',
  introBy: '{by} added your account {name} to the project {project} on {server}, as {role}.',
  intro: 'Your account {name} was added to the project {project} on {server}, as {role}.',
  collect: 'Open Collect Earth to answer: it asks whether you accept, and once you do it downloads the project so you can start collecting. You can also answer on the website.',
  coordinate: 'You can answer on the website: once you accept, the project is on your list there.',
  open: 'Answer on the website',
  nothing: 'Nothing changes until you accept; if you do not want to join, decline.',
  why: 'You get this email because a coordinator on {server} added your account to a project.',
  operator: 'a collector',
  reviewer: 'a reviewer',
  admin: 'a coordinator',
};
type Words = typeof en;

const es: Words = {
  subject: '{server}: le agregaron a {project}',
  introBy: '{by} agregó su cuenta {name} al proyecto {project} en {server}, como {role}.',
  intro: 'Su cuenta {name} fue agregada al proyecto {project} en {server}, como {role}.',
  collect: 'Abra Collect Earth para responder: le pregunta si acepta y, cuando acepta, descarga el proyecto para que pueda empezar a recolectar. También puede responder en el sitio web.',
  coordinate: 'Puede responder en el sitio web: cuando acepte, el proyecto estará en su lista allí.',
  open: 'Responder en el sitio web',
  nothing: 'Nada cambia hasta que acepte; si no quiere unirse, rechácelo.',
  why: 'Recibe este correo porque un coordinador de {server} agregó su cuenta a un proyecto.',
  operator: 'recolector',
  reviewer: 'revisor',
  admin: 'coordinador',
};

const fr: Words = {
  subject: '{server} : vous avez été ajouté à {project}',
  introBy: '{by} a ajouté votre compte {name} au projet {project} sur {server}, comme {role}.',
  intro: 'Votre compte {name} a été ajouté au projet {project} sur {server}, comme {role}.',
  collect: 'Ouvrez Collect Earth pour répondre : il vous demande si vous acceptez et, une fois accepté, télécharge le projet pour que vous puissiez commencer à collecter. Vous pouvez aussi répondre sur le site.',
  coordinate: 'Vous pouvez répondre sur le site : une fois accepté, le projet figure dans votre liste.',
  open: 'Répondre sur le site',
  nothing: 'Rien ne change tant que vous n’acceptez pas ; si vous ne voulez pas le rejoindre, refusez.',
  why: 'Vous recevez ce courriel parce qu’un coordinateur de {server} a ajouté votre compte à un projet.',
  operator: 'collecteur',
  reviewer: 'réviseur',
  admin: 'coordinateur',
};

const pt: Words = {
  subject: '{server}: você foi adicionado a {project}',
  introBy: '{by} adicionou a sua conta {name} ao projeto {project} em {server}, como {role}.',
  intro: 'A sua conta {name} foi adicionada ao projeto {project} em {server}, como {role}.',
  collect: 'Abra o Collect Earth para responder: ele pergunta se você aceita e, quando aceitar, baixa o projeto para você começar a coletar. Também pode responder no site.',
  coordinate: 'Pode responder no site: quando aceitar, o projeto estará na sua lista lá.',
  open: 'Responder no site',
  nothing: 'Nada muda até você aceitar; se não quiser participar, recuse.',
  why: 'Você recebe este e-mail porque um coordenador em {server} adicionou a sua conta a um projeto.',
  operator: 'coletor',
  reviewer: 'revisor',
  admin: 'coordenador',
};

const tr: Words = {
  subject: '{server}: {project} projesine eklendiniz',
  introBy: '{by}, {name} hesabınızı {server} üzerindeki {project} projesine {role} olarak ekledi.',
  intro: '{name} hesabınız {server} üzerindeki {project} projesine {role} olarak eklendi.',
  collect: 'Yanıtlamak için Collect Earth’ü açın: kabul edip etmediğinizi sorar ve kabul ettiğinizde projeyi indirir, böylece toplamaya başlayabilirsiniz. Web sitesinde de yanıtlayabilirsiniz.',
  coordinate: 'Web sitesinde yanıtlayabilirsiniz: kabul ettiğinizde proje oradaki listenizde olur.',
  open: 'Web sitesinde yanıtla',
  nothing: 'Kabul edene kadar hiçbir şey değişmez; katılmak istemiyorsanız reddedin.',
  why: 'Bu e-postayı, {server} üzerindeki bir koordinatör hesabınızı bir projeye eklediği için alıyorsunuz.',
  operator: 'toplayıcı',
  reviewer: 'gözden geçiren',
  admin: 'koordinatör',
};

export const OFFER_WORDS: Record<MailLanguage, Words> = { en, es, fr, pt, tr };

export interface OfferMailContext {
  serverName: string;
  language: MailLanguage;
  /** The dashboard's address (PUBLIC_BASE_URL): the projects page, where the offer can be answered */
  baseUrl: string;
}

export interface Offered {
  projectName: string;
  /** The account added */
  username: string;
  role: Role;
  /** The coordinator who added them, when known */
  by: string | null;
}

export function offerMail(ctx: OfferMailContext, offered: Offered, to: string): MailMessage {
  const words = OFFER_WORDS[ctx.language] ?? OFFER_WORDS.en;
  const w = (key: keyof Words, params: Record<string, string> = {}) => fill(words[key], params);
  const p = { server: oneLine(ctx.serverName), name: oneLine(offered.username), project: oneLine(offered.projectName), role: w(offered.role), by: oneLine(offered.by ?? '') };
  const lines: MailLine[] = [
    { kind: 'para', text: w(offered.by ? 'introBy' : 'intro', p) },
    // A coordinator works on the website; the others collect in Collect Earth, which asks them at its start
    { kind: 'para', text: w(offered.role === 'admin' ? 'coordinate' : 'collect') },
    { kind: 'link', label: w('open'), url: `${ctx.baseUrl}/` },
    { kind: 'para', text: w('nothing') },
    { kind: 'rule' },
    { kind: 'para', text: w('why', p) },
  ];
  return {
    to,
    subject: oneLine(w('subject', p)),
    text: renderText(lines, ctx.language),
    html: renderHtml(lines, ctx.language, ctx.serverName),
    tag: 'project.offer',
    headers: { 'Auto-Submitted': 'auto-generated' },
  };
}
