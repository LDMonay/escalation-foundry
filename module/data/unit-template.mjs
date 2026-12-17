import { DescriptionTemplate, PointsTemplate } from "./templates.mjs";
import { SAVE_KEYS } from "./unit.mjs";

const fields = foundry.data.fields;

/**
 * Data model for the `unitTemplate` item type.
 *
 * A unit template defines the base stats, stances (via its Active Effects) and items an actor starts
 * with. When the template is attached to an actor its non-null field values are snapshotted into the
 * actor's source stats and its base items are copied onto the actor (see {@link ESCItem#applyToActor}).
 * The actor may freely change these afterwards — the template only supplies starting values.
 */
export class ESCUnitTemplate extends foundry.abstract.TypeDataModel {
    /**
     * Maps each template field to the actor source path(s) it seeds. Number fields are `null` when unset;
     * unset fields never override the actor. The per-save `invulnerable` markers are not listed here —
     * they ride along with their save (see {@link ESCUnitTemplate#getActorApplyData}).
     *
     * @type {Record<string, string[]>}
     */
    static FIELD_MAP = {
        maxPoints: ["system.maxPoints"],
        hp: ["system.health.value", "system.health.max"],
        power: ["system.power.value", "system.power.max"],
        heat: ["system.heat.value", "system.heat.max"],
        actions: ["system.actions"],
        minorActions: ["system.minorActions"],
        aim: ["system.aim"],
        melee: ["system.melee"],
        speed: ["system.speed"],
        profile: ["system.profile.base"],
        defense: ["system.defense.base"],
        grit: ["system.saves.grit.value"],
        awareness: ["system.saves.awareness.value"],
        morale: ["system.saves.morale.value"],
    };

    /** @override */
    static defineSchema() {
        // Nullable base stats — `null` means "leave the actor's value untouched" (distinct from 0).
        const stat = () => new fields.NumberField({ required: false, nullable: true, initial: null });

        return {
            ...DescriptionTemplate(),
            ...PointsTemplate(),

            // The actor's maximum point budget, seeded on apply. Distinct from `pointCost` (this template's
            // own cost, counted toward the actor's spent points like any other item).
            maxPoints: stat(),

            // Base stat fields, seeded into the actor on apply.
            hp: stat(),
            power: stat(),
            heat: stat(),
            actions: stat(),
            minorActions: stat(),
            aim: stat(),
            melee: stat(),
            speed: stat(),
            profile: stat(),
            defense: stat(),
            // Saves, each with the marker for units that cannot fail it. A save is only seeded onto the
            // actor when the template defines it — by giving it a number, by marking it invulnerable, or both.
            grit: stat(),
            awareness: stat(),
            morale: stat(),
            gritInvulnerable: new fields.BooleanField(),
            awarenessInvulnerable: new fields.BooleanField(),
            moraleInvulnerable: new fields.BooleanField(),

            // Raw item data copied onto the actor when the template is applied. Items cannot be embedded
            // in items, so their source objects are stored here and instantiated on the actor on apply.
            items: new fields.ArrayField(new fields.ObjectField()),
        };
    }

    /**
     * @override
     * Template saves used to be free text, mirroring the actor's own former shape: a bare number, or the
     * literal "Invulnerable" marker. Split those into the number field and its matching toggle.
     */
    static migrateData(source, options) {
        for (const key of SAVE_KEYS) {
            const save = source[key];
            if (typeof save !== "string") continue;
            const text = save.trim();
            const value = Number(text);
            if (text && Number.isFinite(value)) source[key] = value;
            else {
                source[key] = null;
                if (/^inv/i.test(text)) source[`${key}Invulnerable`] = true;
            }
        }
        return super.migrateData(source, options);
    }

    /**
     * Build the actor `update` payload seeding the actor's base stats from this template's fields.
     * Only fields that are set (non-null number) are included.
     *
     * @returns {Record<string, number | boolean>} A flattened update object for the actor.
     */
    getActorApplyData() {
        const update = {};
        for (const [field, paths] of Object.entries(this.constructor.FIELD_MAP)) {
            const value = this[field];
            if (value === null || value === undefined || value === "") continue;
            for (const path of paths) update[path] = value;
        }

        // A save's invulnerable marker is part of the save rather than a field of its own: it is written
        // whenever the template defines that save, so clearing the marker on a defined save also applies.
        for (const key of SAVE_KEYS) {
            const invulnerable = this[`${key}Invulnerable`];
            if (!invulnerable && update[`system.saves.${key}.value`] === undefined) continue;
            update[`system.saves.${key}.invulnerable`] = Boolean(invulnerable);
        }

        return update;
    }
}
