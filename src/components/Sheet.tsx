import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { makeEntry } from "../dice/entry";
import { type Adv, type Pool, diceToThrow, parseNotation } from "../dice/notation";
import type { ThrowDice } from "../dice/throw";
import { signed } from "../format";
import { type Key, t } from "../i18n";
import { isSrdCopy, sourceLabel } from "../monsters/homebrew";
import { isBuiltIn } from "../monsters/library";
import { ABILITIES, type Ability, type Feature, type Profile, abilityModifier } from "../monsters/types";
import type { Me, RollEntry } from "../types";
import { Help } from "./Help";
import { RollLine } from "./RollLine";

interface Props {
  profile: Profile;
  me: Me;
  throwDice: ThrowDice;
  /** Dice are rolling in the tray, from this sheet or from anywhere else. */
  rolling: boolean;
  /** Takes the rolls made on the sheet: the panel shares them with the room, the workshop keeps them in its log. */
  onRolls: (entries: RollEntry[]) => void;
  /** Goes above the name: the panel's back, edit and delete buttons. */
  toolbar?: ComponentChildren;
  /** Assigns the sheet to the selected tokens and returns what to tell the GM. Only where there is a map. */
  onAssign?: () => Promise<string>;
  /** Hidden rolls only mean something at a table. */
  canHide?: boolean;
  /** Downloads the sheet and returns what to tell the user. Without it there is no export button. */
  onExport?: () => string;
  /** Why the export button is off for now, when it is. */
  exportBlocked?: string;
}

const abilityLabel = (ability: Ability) => t(`ability.${ability}`);
const ADV_LABEL: Record<Adv, Key> = { normal: "adv.normal", adv: "dice.advantage", dis: "dice.disadvantage" };
const d20 = (modifier: number): Pool => ({ counts: { 20: 1 }, modifier });

/** A monster sheet whose numbers roll. The panel and the creature workshop show the same one. */
export function SheetView({ profile, me, throwDice, rolling, onRolls, toolbar, onAssign, canHide = false, onExport, exportBlocked }: Props) {
  const [adv, setAdv] = useState<Adv>("normal");
  const [crit, setCrit] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [last, setLast] = useState<RollEntry | null>(null);
  const [status, setStatus] = useState("");
  const [exported, setExported] = useState("");

  const roll = async (label: string, pool: Pool, withAdv: boolean) => {
    // One roll at a time while dice are in the tray.
    if (rolling) return;
    const mode = withAdv ? adv : "normal";
    const thrown = await throwDice(diceToThrow(pool, mode));
    const entry = makeEntry(me, pool, mode, thrown, { label: `${profile.name} · ${label}`, hidden: canHide && hidden });
    setLast(entry);
    onRolls([entry]);
  };
  const rollDamage = (feature: Feature, notation: string) => {
    const pool = parseNotation(notation);
    if (!pool) return;
    const counts = crit ? Object.fromEntries(Object.entries(pool.counts).map(([sides, n]) => [sides, n * 2])) : pool.counts;
    void roll(`${feature.name}${crit ? ` (${t("roll.critical")})` : ""}`, { ...pool, counts }, false);
  };

  const hpPool = parseNotation(profile.hpFormula);
  const credit = isBuiltIn(profile.id) ? t("mon.srdCredit") : isSrdCopy(profile) ? t("mon.srdCopyCredit") : "";

  return (
    <div class={`monsters sheet ${rolling ? "busy" : ""}`}>
      {toolbar}

      <div>
        <h2 class="sheet-name">{profile.name}</h2>
        <p class="field-help">{[profile.kind, profile.cr && `CR ${profile.cr}`, sourceLabel(profile)].filter(Boolean).join(" · ")}</p>
      </div>

      <div class="result" aria-live="polite">
        {rolling ? (
          <span class="muted">{t("common.rolling")}</span>
        ) : last ? (
          <RollLine roll={last} big />
        ) : (
          <span class="muted">{t("mon.prompt")}</span>
        )}
      </div>

      <dl class="stat-line">
        <div>
          <dt>{t("stat.ac")}</dt>
          <dd>
            {profile.ac ?? "–"}
            {profile.acNote && <small> ({profile.acNote})</small>}
          </dd>
        </div>
        <div>
          <dt>{t("stat.hp")}</dt>
          <dd>
            {profile.hp ?? "–"}{" "}
            {profile.hpFormula &&
              (hpPool ? (
                <button type="button" class="chip" title={t("mon.rollHitPoints")} onClick={() => roll(t("roll.hitPoints"), hpPool, false)}>
                  {profile.hpFormula}
                </button>
              ) : (
                <small>({profile.hpFormula})</small>
              ))}
          </dd>
        </div>
        <div>
          <dt>{t("stat.init")}</dt>
          <dd>{signed(profile.initiative)}</dd>
        </div>
        {profile.speed && (
          <div class="full">
            <dt>{t("stat.speed")}</dt>
            <dd>{profile.speed}</dd>
          </div>
        )}
      </dl>

      {onAssign && (
        <button type="button" onClick={async () => setStatus(await onAssign())}>
          {t("mon.assign")}
        </button>
      )}
      {status && <p class="banner">{status}</p>}

      <div class="roll-row">
        <div class="segmented small" role="group" aria-label={t("dice.advantage")}>
          {(["normal", "adv", "dis"] as const).map((value) => (
            <button key={value} type="button" class={adv === value ? "on" : ""} aria-pressed={adv === value} onClick={() => setAdv(value)}>
              {t(ADV_LABEL[value])}
            </button>
          ))}
        </div>
      </div>
      <div class="roll-row">
        <label class="check">
          <input type="checkbox" checked={crit} onChange={(e) => setCrit(e.currentTarget.checked)} />
          {t("mon.critical")}
          <Help text={t("mon.criticalHelp")} />
        </label>
        {canHide && (
          <label class="check">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.currentTarget.checked)} />
            {t("mon.hiddenRolls")}
            <Help text={t("mon.hiddenRollsHelp")} />
          </label>
        )}
      </div>

      <div class="abilities">
        {ABILITIES.map((ability) => {
          const modifier = abilityModifier(profile.abilities[ability]);
          const save = profile.saves[ability] ?? modifier;
          return (
            <div class="ability" key={ability}>
              <span class="ability-name">
                {abilityLabel(ability)} <small>{profile.abilities[ability]}</small>
              </span>
              <button
                type="button"
                class="chip"
                aria-label={t("mon.checkOf", { ability: abilityLabel(ability), bonus: signed(modifier) })}
                onClick={() => roll(t("roll.check", { ability: abilityLabel(ability) }), d20(modifier), true)}
              >
                {signed(modifier)}
              </button>
              <button
                type="button"
                class={`chip ${ability in profile.saves ? "strong" : ""}`}
                aria-label={t("mon.saveOf", { ability: abilityLabel(ability), bonus: signed(save) })}
                onClick={() => roll(t("roll.save", { ability: abilityLabel(ability) }), d20(save), true)}
              >
                {t("mon.saveShort")} {signed(save)}
              </button>
            </div>
          );
        })}
      </div>

      {Object.keys(profile.skills).length > 0 && (
        <div class="chips">
          {Object.entries(profile.skills).map(([skill, bonus]) => (
            <button key={skill} type="button" class="chip" onClick={() => roll(skill, d20(bonus), true)}>
              {skill} {signed(bonus)}
            </button>
          ))}
        </div>
      )}

      {profile.sections.map((section) => (
        <section key={section.title}>
          <h3 class="log-title">{section.title}</h3>
          {section.features.map((feature, index) => (
            <div class="feature" key={index}>
              <p>
                {feature.name && <strong>{feature.name}. </strong>}
                {feature.text}
              </p>
              {(feature.hit !== null || feature.damage.length > 0) && (
                <div class="chips">
                  {feature.hit !== null && (
                    <button type="button" class="chip strong" onClick={() => roll(`${feature.name} (${t("roll.attack")})`, d20(feature.hit!), true)}>
                      {t("mon.attack", { bonus: signed(feature.hit) })}
                    </button>
                  )}
                  {feature.damage.map((damage, i) =>
                    parseNotation(damage.notation) ? (
                      <button key={i} type="button" class="chip" onClick={() => rollDamage(feature, damage.notation)}>
                        {damage.notation} {damage.type}
                      </button>
                    ) : (
                      <span key={i} class="muted">
                        {damage.notation} {damage.type}
                      </span>
                    ),
                  )}
                </div>
              )}
            </div>
          ))}
        </section>
      ))}

      {credit && (
        <p class="hint">
          {credit}{" "}
          <a href="https://anoobdm.com/natone/legal/#terceros" target="_blank" rel="noopener">
            {t("mon.srdCreditLink")}
          </a>
        </p>
      )}

      {onExport && (
        <div class="sheet-export">
          <button type="button" disabled={exportBlocked !== undefined} onClick={() => setExported(onExport())}>
            {t("mon.exportOne")}
          </button>
          {exportBlocked !== undefined ? <p class="field-help">{exportBlocked}</p> : exported && <p class="banner">{exported}</p>}
        </div>
      )}
    </div>
  );
}
