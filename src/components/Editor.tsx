import { useState } from "preact/hooks";
import {
  type Draft,
  type FeatureDraft,
  HOMEBREW_SOURCE,
  SECTION_TITLES,
  draftToProfile,
  emptyDraft,
  emptyFeature,
  newHomebrewId,
  profileToDraft,
} from "../monsters/homebrew";
import { ABILITIES, type Ability, type Profile, abilityModifier } from "../monsters/types";
import { signed } from "../format";
import { t } from "../i18n";

interface Props {
  /** Sheet to edit, or null for a new one. */
  initial: Profile | null;
  onSave: (profile: Profile) => Promise<void>;
  onCancel: () => void;
}

const abilityLabel = (ability: Ability) => t(`ability.${ability}`);

/** The panel's editor: the fields, then the save button. Nothing is stored until the sheet is valid. */
export function Editor({ initial, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState<Draft>(() => (initial ? profileToDraft(initial) : emptyDraft()));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const result = draftToProfile(draft, {
      id: initial?.id ?? newHomebrewId(),
      source: initial?.source ?? HOMEBREW_SOURCE,
      basedOn: initial?.basedOn ?? null,
    });
    setErrors(result.errors);
    if (!result.profile) return;
    setSaving(true);
    try {
      await onSave(result.profile);
    } catch {
      setErrors([t("ed.saveFailed")]);
      setSaving(false);
    }
  };

  return (
    <form
      class="monsters editor"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div class="statusbar">
        <strong class="round">{initial ? t("ed.titleEdit") : t("mon.new")}</strong>
        <button type="button" class="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </button>
      </div>

      <EditorFields draft={draft} onChange={setDraft} />

      {errors.length > 0 && <ErrorList errors={errors} />}
      <button type="submit" class="primary wide" disabled={saving}>
        {saving ? t("ed.saving") : t("ed.save")}
      </button>
    </form>
  );
}

/** What is wrong in the fields, one line each. */
export function ErrorList({ errors }: { errors: readonly string[] }) {
  return (
    <ul class="banner error-list" role="alert">
      {errors.map((error) => (
        <li key={error}>{error}</li>
      ))}
    </ul>
  );
}

interface FieldsProps {
  draft: Draft;
  /** Gets a change to apply to the current draft, so fast typing never loses a keystroke. */
  onChange: (update: (current: Draft) => Draft) => void;
}

/** Every field of a sheet. The panel's editor and the creature workshop on the website both use them. */
export function EditorFields({ draft, onChange }: FieldsProps) {
  const set = (patch: Partial<Draft>) => onChange((current) => ({ ...current, ...patch }));
  const setFeature = (index: number, patch: Partial<FeatureDraft>) =>
    onChange((current) => ({
      ...current,
      features: current.features.map((feature, i) => (i === index ? { ...feature, ...patch } : feature)),
    }));

  const field = (key: "name" | "kind" | "cr" | "ac" | "acNote" | "hp" | "hpFormula" | "speed" | "initiative" | "skills") => ({
    value: draft[key],
    onInput: (e: { currentTarget: HTMLInputElement }) => set({ [key]: e.currentTarget.value }),
  });

  const modifierOf = (ability: Ability) => {
    const score = Number(draft.abilities[ability]);
    return Number.isFinite(score) && draft.abilities[ability].trim() !== "" ? abilityModifier(score) : 0;
  };

  // Sections of an imported sheet may have titles the editor does not offer by default.
  const sectionOptions = [...SECTION_TITLES, ...draft.features.map((f) => f.section)].filter((t, i, all) => all.indexOf(t) === i);

  return (
    <>
      <label class="f">
        {t("ed.name")}
        <input type="text" {...field("name")} />
      </label>
      <div class="form-row">
        <label class="f grow">
          {t("ed.kind")}
          <input type="text" placeholder="Medium beast" {...field("kind")} />
        </label>
        <label class="f short">
          CR
          <input type="text" placeholder="1/2" {...field("cr")} />
        </label>
      </div>
      <div class="form-row">
        <label class="f short">
          {t("stat.ac")}
          <input type="text" inputMode="numeric" {...field("ac")} />
        </label>
        <label class="f grow">
          {t("ed.acNote")}
          <input type="text" placeholder={t("ed.acNotePlaceholder")} {...field("acNote")} />
        </label>
      </div>
      <div class="form-row">
        <label class="f short">
          {t("stat.hp")}
          <input type="text" inputMode="numeric" {...field("hp")} />
        </label>
        <label class="f grow">
          {t("ed.hitDice")}
          <input type="text" placeholder="5d8 + 15" {...field("hpFormula")} />
        </label>
      </div>
      <div class="form-row">
        <label class="f grow">
          {t("ed.speed")}
          <input type="text" {...field("speed")} />
        </label>
        <label class="f short">
          {t("ed.initiative")}
          <input type="text" inputMode="numeric" placeholder={signed(modifierOf("dex"))} {...field("initiative")} />
        </label>
      </div>

      <fieldset class="ability-editor">
        <legend>{t("ed.abilities")}</legend>
        {ABILITIES.map((ability) => (
          <div class="ability-edit" key={ability}>
            <span class="ability-name">{abilityLabel(ability)}</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={t("ed.scoreOf", { ability: abilityLabel(ability) })}
              value={draft.abilities[ability]}
              onInput={(e) => {
                const value = e.currentTarget.value;
                onChange((current) => ({ ...current, abilities: { ...current.abilities, [ability]: value } }));
              }}
            />
            <input
              type="text"
              inputMode="numeric"
              aria-label={t("ed.saveOf", { ability: abilityLabel(ability) })}
              placeholder={`${t("mon.saveShort")} ${signed(modifierOf(ability))}`}
              value={draft.saves[ability]}
              onInput={(e) => {
                const value = e.currentTarget.value;
                onChange((current) => ({ ...current, saves: { ...current.saves, [ability]: value } }));
              }}
            />
          </div>
        ))}
        <p class="field-help">{t("ed.abilityHelp")}</p>
      </fieldset>

      <label class="f">
        {t("ed.skills")}
        <input type="text" placeholder="stealth +6, perception +4" {...field("skills")} />
      </label>

      <h3 class="log-title">{t("ed.features")}</h3>
      {draft.features.map((feature, index) => (
        <div class="feature-edit" key={index}>
          <div class="form-row">
            <label class="f grow">
              {t("ed.section")}
              <select value={feature.section} onChange={(e) => setFeature(index, { section: e.currentTarget.value })}>
                {sectionOptions.map((title) => (
                  <option key={title} value={title}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              class="ghost danger"
              aria-label={t("ed.removeFeature", { name: feature.name || t("ed.featureFallback") })}
              onClick={() => onChange((current) => ({ ...current, features: current.features.filter((_, i) => i !== index) }))}
            >
              {t("common.remove")}
            </button>
          </div>
          <label class="f">
            {t("ed.name")}
            <input type="text" value={feature.name} onInput={(e) => setFeature(index, { name: e.currentTarget.value })} />
          </label>
          <div class="form-row">
            <label class="f short">
              {t("ed.attack")}
              <input
                type="text"
                inputMode="numeric"
                placeholder="+5"
                value={feature.hit}
                onInput={(e) => setFeature(index, { hit: e.currentTarget.value })}
              />
            </label>
            <label class="f grow">
              {t("ed.damage")}
              <input
                type="text"
                placeholder="2d6 + 3 piercing, 1d6 fire"
                value={feature.damage}
                onInput={(e) => setFeature(index, { damage: e.currentTarget.value })}
              />
            </label>
          </div>
          <label class="f">
            {t("ed.description")}
            <textarea rows={3} value={feature.text} onInput={(e) => setFeature(index, { text: e.currentTarget.value })} />
          </label>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange((current) => ({ ...current, features: [...current.features, emptyFeature(current.features.at(-1)?.section)] }))}
      >
        {t("ed.addFeature")}
      </button>
    </>
  );
}
