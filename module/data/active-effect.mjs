const fields = foundry.data.fields;

/**
 * Data model for "Standard" active effects.
 * Standard effects use default Foundry active effect behavior with no extra fields.
 */
export class ESCStandardEffect extends foundry.data.ActiveEffectTypeDataModel {}

/**
 * Data model for "Token" active effects.
 *
 * Token effects have a level and an amount (stored as `duration.value` in rounds) that controls stacking.
 * When permanent, their duration never decrements and their effective level is `level * amount`.
 * When temporary, their duration ticks down normally and their effective level equals `level`.
 * Token effects with the same name and base level stack: adding a duplicate increases the existing
 * effect's amount rather than creating a new one.
 */
export class ESCTokenEffect extends foundry.data.ActiveEffectTypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            ...super.defineSchema(),
            /** The base level of this token effect. Used when referencing `@level` in change values. */
            level: new fields.NumberField({ initial: 1, integer: true, nullable: false, min: 0 }),
            /** If true, the effect's duration is frozen and never decrements. */
            permanent: new fields.BooleanField({ initial: false }),
        };
    }

    /**
     * The stack amount of this token effect, stored as its duration value in rounds.
     * @type {number}
     */
    get amount() {
        const value = this.parent._source.duration.value;
        return Number.isFinite(value) ? value : 0;
    }

    /** @override */
    prepareDerivedData() {
        /**
         * The effective level for the purpose of applying buffs.
         * For permanent effects: `level * amount`; for temporary effects: `level`.
         */
        this.effectiveLevel = this.permanent ? this.level * this.amount : this.level;

        // Substitute level references in change values. Change application in v14 resolves "@" expressions
        // against the actor's roll data, which cannot know about per-effect levels, so resolve them here
        // in prepared (not source) data. Order matters: @effectiveLevel first, since @level is its prefix.
        for (const change of this.changes) {
            if (typeof change.value !== "string" || !change.value.includes("@")) continue;
            change.value = change.value
                .replaceAll("@effectiveLevel", String(this.effectiveLevel))
                .replaceAll("@level", String(this.level));
        }
    }
}

/**
 * Data model for "Stance" active effects.
 * Stance effects list themselves in the actor's stance selector.
 * Item-embedded stance effects only apply when selected as the active stance.
 */
export class ESCStanceEffect extends foundry.data.ActiveEffectTypeDataModel {}
