// The side pane's "how to use" guide; its texts are the landing page's help (configure/texts.ts).
import { t } from "../lib/i18n";
import { ct, USE_KEYS } from "../configure/texts";

export default function Guide({ onClose }: { onClose: () => void }) {
  return (
    <section className="guide" aria-label={ct("help.useTitle")}>
      <h2>{ct("help.useTitle")}</h2>
      <ul>
        {USE_KEYS.map((k) => (
          <li key={k}>{ct(k)}</li>
        ))}
      </ul>
      <button onClick={onClose}>{t("guide.close")}</button>
    </section>
  );
}
