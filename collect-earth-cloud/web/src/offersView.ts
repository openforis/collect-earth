import type { MyOffer, NewOffer, OfferRow } from "./api";
import type { Translate } from "./i18n";

// People added to a project by their username or email, waiting to accept (components/AddPeople, the projects page's
// OffersCard): what is said of them.

/** "ana, as Collector, added by maria" (or without who added them, an account deleted since). */
export function offerRowText(t: Translate, offer: OfferRow): string {
  const role = t(`role.${offer.role}`);
  return offer.offeredBy ? t("offers.rowBy", { name: offer.username, role, by: offer.offeredBy }) : t("offers.row", { name: offer.username, role });
}

/** After adding someone: they were told by email, or will see it in Collect Earth and on the website. */
export function offerAddedText(t: Translate, added: NewOffer): string {
  return t(added.mailed ? "offers.addedMailed" : "offers.added", { name: added.offer.username });
}

/** What the person is asked on the projects page: the project, the role and who added them. */
export function myOfferText(t: Translate, offer: MyOffer): string {
  const role = t(`role.${offer.role}`);
  return offer.offeredBy ? t("offers.mineBy", { project: offer.projectName, role, by: offer.offeredBy }) : t("offers.mine", { project: offer.projectName, role });
}
