import { plural, t } from "../i18n";

interface Props {
  /** Edited SRD copies in the library. */
  copies: number;
  /** Creatures made from scratch. Without any, "only my creatures" would export nothing. */
  own: number;
  onExport: (withCopies: boolean) => void;
  onCancel: () => void;
}

/** "Export homebrew" asks before it puts edited SRD copies in the file. The panel and the workshop use it. */
export function ExportAsk({ copies, own, onExport, onCancel }: Props) {
  return (
    <div class="ask" role="group" aria-label={t("mon.export")}>
      <p>{plural(copies, "mon.exportAskOne", "mon.exportAskMany", { n: copies })}</p>
      <div class="ask-buttons">
        <button type="button" class="primary" onClick={() => onExport(true)}>
          {t("mon.exportWithCopies")}
        </button>
        <button type="button" disabled={own === 0} onClick={() => onExport(false)}>
          {t("mon.exportOwnOnly")}
        </button>
        <button type="button" class="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>
    </div>
  );
}
