// "Edit an SRD creature" in the creature workshop: the SRD bestiary that comes with NatOne, each creature folded
// so it can be looked over before choosing it. Choosing one opens an editable copy; the original never changes.
import { useEffect, useRef, useState } from "preact/hooks";
import { signed } from "../format";
import { t } from "../i18n";
import { getProfile, listBuiltIn } from "../monsters/library";
import { ABILITIES, type Profile, type ProfileSummary, abilityModifier } from "../monsters/types";

interface Props {
  onPick: (profile: Profile) => void;
  onClose: () => void;
}

export function SrdPicker({ onPick, onClose }: Props) {
  const [list, setList] = useState<ProfileSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listBuiltIn()
      .then(setList)
      .catch(() => setFailed(true));
    search.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const needle = query.trim().toLowerCase();
  const matches = (list ?? []).filter(
    (s) => needle === "" || s.name.toLowerCase().includes(needle) || s.kind.toLowerCase().includes(needle) || s.cr.toLowerCase() === needle,
  );

  return (
    // The dimmed area beside the drawer closes it, like Esc.
    <div class="ws-srd-layer" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section class="ws-srd" role="dialog" aria-labelledby="ws-srd-title">
        <header class="ws-srd-head">
          <h2 id="ws-srd-title">{t("ws.srdTitle")}</h2>
          <button type="button" class="ghost" onClick={onClose}>
            {t("ws.close")}
          </button>
        </header>
        <input
          ref={search}
          class="search"
          type="search"
          aria-label={t("ws.srdSearch")}
          placeholder={t("ws.srdSearch")}
          value={query}
          onInput={(e) => setQuery(e.currentTarget.value)}
        />
        <p class="hint">{t("ws.srdHint")}</p>
        <div class="ws-srd-scroll">
          {failed ? (
            <p class="banner">{t("ws.srdFailed")}</p>
          ) : list === null ? (
            <p class="empty">{t("common.loading")}</p>
          ) : matches.length === 0 ? (
            <p class="empty">{t("mon.noResults")}</p>
          ) : (
            <ul class="ws-srd-list">
              {matches.map((summary) => (
                <SrdItem key={summary.id} summary={summary} onPick={onPick} />
              ))}
            </ul>
          )}
          <p class="hint">
            {t("mon.srdCredit")}{" "}
            <a href="https://anoobdm.com/natone/legal/#terceros" target="_blank" rel="noopener">
              {t("mon.srdCreditLink")}
            </a>
          </p>
        </div>
      </section>
    </div>
  );
}

/** One creature of the list, folded. Its sheet loads the first time it unfolds. */
function SrdItem({ summary, onPick }: { summary: ProfileSummary; onPick: (profile: Profile) => void }) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const toggle = (event: Event) => {
    const unfolded = (event.currentTarget as HTMLDetailsElement).open;
    setOpen(unfolded);
    if (unfolded && !profile) void getProfile(summary.id).then(setProfile);
  };
  return (
    <li>
      {/* The shared name makes the list an accordion: opening one creature folds the one before. */}
      <details name="ws-srd" onToggle={toggle}>
        <summary>
          <span class="name">{summary.name}</span>
          <span class="owner">{[summary.cr !== "" ? `CR ${summary.cr}` : "", summary.kind].filter(Boolean).join(" · ")}</span>
        </summary>
        {open && (profile ? <SrdPreview profile={profile} onPick={() => onPick(profile)} /> : <p class="empty">{t("common.loading")}</p>)}
      </details>
    </li>
  );
}

/** The creature's sheet, to read only. The button comes first, so a long sheet never hides it. */
function SrdPreview({ profile, onPick }: { profile: Profile; onPick: () => void }) {
  const skills = Object.entries(profile.skills).map(([skill, bonus]) => `${skill} ${signed(bonus)}`);
  return (
    <div class="ws-srd-preview">
      <div>
        <button type="button" class="primary" onClick={onPick}>
          {t("ws.srdEdit")}
        </button>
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
            {profile.hp ?? "–"}
            {profile.hpFormula && <small> ({profile.hpFormula})</small>}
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
      <dl class="ws-srd-abilities">
        {ABILITIES.map((ability) => (
          <div key={ability}>
            <dt>{t(`ability.${ability}`)}</dt>
            <dd>
              {profile.abilities[ability]} <small>{signed(abilityModifier(profile.abilities[ability]))}</small>
            </dd>
          </div>
        ))}
      </dl>
      {skills.length > 0 && <p class="ws-srd-skills">{skills.join(", ")}</p>}
      {profile.sections.map((section) => (
        <section key={section.title}>
          <h3 class="log-title">{section.title}</h3>
          {section.features.map((feature, index) => (
            <p class="ws-srd-feature" key={index}>
              {feature.name && <strong>{feature.name}. </strong>}
              {feature.text}
            </p>
          ))}
        </section>
      ))}
    </div>
  );
}
