import { addCatalogues, EN, type Catalogue, type Language } from "../i18n";
import { es } from "./es";
import { fr } from "./fr";
import { pt } from "./pt";
import { tr } from "./tr";

// Every language at once, for the tests (vite.config.ts setupFiles) and the stand-alone analysis page, which works
// offline. Importing this file loads them all; the dashboard never does (it loads one with loadLanguage).

export const CATALOGUES = { en: EN, es, fr, pt, tr } satisfies Record<Language, Catalogue>;

addCatalogues(CATALOGUES);
