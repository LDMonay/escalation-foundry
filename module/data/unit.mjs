import { ESCALATION } from "../config.mjs";
import { LocalEffectField } from "./fields/local-effect.mjs";
import { SaveTemplate, ValueIsUsedTemplate } from "./templates.mjs";

const fields = foundry.data.fields;

/** The unit's saving throws, in display order. */
export const SAVE_KEYS = /** @type {const} */ (["grit", "awareness", "morale"]);

export class ESCUnit extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            actions: new fields.NumberField({ initial: 2, nullable: false }),
            minorActions: new fields.NumberField({ initial: 1, nullable: false }),
            aim: new fields.NumberField({ initial: 0, nullable: false }),
            // Modifiers added to attack rolls on top of the unit's own skill. Aim and Melee are how good the
            // unit is at shooting and fighting; this is the bucket for everything else that shifts a roll,
            // so an effect can grant accuracy without inflating a skill (and Melee also feeds Defense, so
            // raising it there would leak into the unit's defenses).
            //
            // Written by Active Effects only — stances and buffs — never by hand, so it is not on the sheet.
            // `all` applies to every attack; `melee` and `ranged` only to their own weapon type.
            accuracy: new fields.SchemaField({
                all: new fields.NumberField({ initial: 0, nullable: false }),
                melee: new fields.NumberField({ initial: 0, nullable: false }),
                ranged: new fields.NumberField({ initial: 0, nullable: false }),
            }),
            // Armor granted by something other than an armor item — Active Effects, chiefly. `system.armor` is
            // rebuilt from the unit's items on every derived-data pass, so an effect cannot write it directly;
            // it writes a bucket here instead and `prepareDerivedData` folds it in. `all` fans out to every
            // damage type exactly as an armor item's "all" bonus does, so one change covers the whole table
            // and adding or renaming a damage type only touches {@link ESCALATION.armorTypes}.
            //
            // Written by Active Effects only, never by hand, so it is not on the sheet.
            armorBonus: new fields.SchemaField(
                Object.fromEntries(
                    Object.keys(ESCALATION.armorTypes).map((key) => [
                        key,
                        new fields.NumberField({ initial: 0, nullable: false }),
                    ]),
                ),
            ),
            defense: new fields.SchemaField(
                {
                    base: new fields.NumberField({ initial: 11, nullable: false }),
                    miscBonus: new fields.NumberField({ initial: 0, nullable: false }),
                },
                { label: "ESC.DefenseTypes.Defense" },
            ),
            health: new fields.SchemaField({
                ...ValueIsUsedTemplate(),
            }),
            // Flavor fields shown on the sheet's Notes tab. `secretNotes` hides the whole tab (and its toggle
            // button) from everyone but the actor's owners; without it, observers and limited viewers can read it.
            faction: new fields.StringField({ blank: true, required: true }),
            origin: new fields.StringField({ blank: true, required: true }),
            title: new fields.StringField({ blank: true, required: true }),
            character: new fields.HTMLField({ blank: true, required: true }),
            secretNotes: new fields.BooleanField(),
            notesLocked: new fields.BooleanField({ initial: true }),
            heat: new fields.SchemaField({
                ...ValueIsUsedTemplate(),
            }),
            maxPoints: new fields.NumberField({ initial: 0, nullable: false }),
            melee: new fields.NumberField({ initial: 0, nullable: false }),
            notes: new fields.HTMLField({ blank: true, required: true }),
            profile: new fields.SchemaField(
                {
                    base: new fields.NumberField({ initial: 6, nullable: false }),
                    miscBonus: new fields.NumberField({ initial: 0, nullable: false }),
                },
                { label: "ESC.DefenseTypes.Profile" },
            ),
            // Accuracy penalty accumulated by attacking with Recoil weapons, subtracted from every attack the
            // unit makes. It is not stored: the Recoil token effect ({@link recoilEffectData}) carries the
            // stack and writes the total here, so the penalty is visible in the effect bar and can be dropped
            // by hand. Cleared outright when the unit's turn starts ({@link ESCCombat#_clearRecoil}), so it
            // only ever punishes repeat fire within a single turn.
            recoil: new fields.NumberField({ initial: 0, nullable: false, min: 0 }),
            saves: new fields.SchemaField({
                grit: new fields.SchemaField(SaveTemplate(), { label: "ESC.Grit" }),
                awareness: new fields.SchemaField(SaveTemplate(), { label: "ESC.Awareness" }),
                morale: new fields.SchemaField(SaveTemplate(), { label: "ESC.Morale" }),
            }),
            vigor: new fields.SchemaField({
                ...ValueIsUsedTemplate(),
                // Vigor may be uncapped: a null max means "no maximum" rather than 0.
                max: new fields.NumberField({ initial: null, nullable: true }),
            }),
            power: new fields.SchemaField({
                ...ValueIsUsedTemplate(),
            }),
            speed: new fields.NumberField({ initial: 0, nullable: false }),
            stance: new LocalEffectField({ type: "stance" }),
        };
    }

    /**
     * @override
     * Saves used to be free text: a bare number, or the literal "Invulnerable" marker. Reshape those into
     * the `{ value, invulnerable }` pair so existing units keep their saves without a world migration.
     */
    static migrateData(source, options) {
        for (const key of SAVE_KEYS) {
            const save = source.saves?.[key];
            if (typeof save !== "string") continue;
            const text = save.trim();
            const value = Number(text);
            source.saves[key] = text && Number.isFinite(value) ? { value } : { invulnerable: /^inv/i.test(text) };
        }
        return super.migrateData(source, options);
    }

    /** @override */
    prepareBaseData() {
        // Initialize `stanceBonus` fields which are derived from active effects.
        this.profile.stanceBonus = 0;
        this.defense.stanceBonus = 0;

        // Recoil belongs entirely to its effect, which adds to it in the "initial" change phase just below.
        // Zeroing it here keeps a stale stored value from an earlier version out of the total.
        this.recoil = 0;
    }

    /** @override */
    prepareDerivedData() {
        const actor = this.parent;

        // Profile/Defense totals
        this.profile.total = this.profile.base + this.profile.stanceBonus + this.profile.miscBonus;
        this.defense.total = this.defense.base + this.defense.stanceBonus + this.melee + this.defense.miscBonus;

        // Accuracy totals — the flat bucket plus the weapon-specific one, picked up by {@link getAttackTerms}.
        this.accuracy.meleeTotal = this.accuracy.all + this.accuracy.melee;
        this.accuracy.rangedTotal = this.accuracy.all + this.accuracy.ranged;

        // Armor Total — the effect-granted buckets seed the tally, then the unit's armor items add to it.
        // Both apply an "all" bonus the same way: spread across every type, so `system.armor.all` stays the
        // baseline `getArmorString` displays and each type carries a value damage mitigation can read.
        const armorTypes = Object.keys(escalation.config.armorTypes);
        const armorSeed = Object.fromEntries(armorTypes.map((key) => [key, 0]));
        for (const armorType of armorTypes) {
            const bonus = this.armorBonus[armorType];
            if (!bonus) continue;
            if (armorType === "all") for (const type of armorTypes) armorSeed[type] += bonus;
            else armorSeed[armorType] += bonus;
        }

        this.armor = actor.itemTypes.armor.reduce((acc, item) => {
            // Armor flagged Require Handling contributes nothing while it is not being handled.
            if (!item.benefitsActive) return acc;
            for (const armorBonus of item.system.armorBonuses) {
                if (armorBonus.armorType === "all") {
                    for (const armorType of armorTypes) acc[armorType] += armorBonus.value;
                } else acc[armorBonus.armorType] += armorBonus.value;
            }
            return acc;
        }, armorSeed);

        // Points — summed from every item's cost (the unit template contributes its own `pointCost`).
        // An ability also charges for the extras bought on it ({@link ESCAbility#extrasCost}).
        this.totalPoints = actor.items.reduce((acc, item) => {
            if (!item.system.ignoreCost) {
                acc += item.system.pointCost ?? 0;
                acc += item.system.extrasCost ?? 0;
            }
            return acc;
        }, 0);
    }

    /**
     * The modifiers making up an attack with the given weapon, in the order they appear in the roll: the
     * weapon's own bonus, the unit's skill with that kind of weapon, the matching accuracy total, and any
     * recoil piled up. Both {@link AttackAction#_rollAttack} and the sheet's weapon list build on this, so
     * the attack bonus displayed is always the one rolled.
     *
     * The terms are kept apart rather than summed here so the roll's breakdown can name every point's
     * source; callers wanting the plain bonus sum the values.
     *
     * @param {ESCItem} weapon - The weapon being attacked with.
     * @returns {{ label: string, value: number }[]}
     */
    getAttackTerms(weapon) {
        const terms = [{ label: "Attack Bonus", value: weapon.system.attackBonus }];

        // Ranged and melee attacks lean on different skills, and on their own slice of the accuracy bucket.
        if (weapon.system.weaponType === "ranged") {
            terms.push({ label: "Aim", value: this.aim }, { label: "Accuracy", value: this.accuracy.rangedTotal });
        } else if (weapon.system.weaponType === "melee") {
            terms.push({ label: "Melee", value: this.melee }, { label: "Accuracy", value: this.accuracy.meleeTotal });
        } else {
            terms.push({ label: "Accuracy", value: this.accuracy.all });
        }

        if (this.recoil) terms.push({ label: "Recoil", value: -this.recoil });

        return terms;
    }
}
