const fields = foundry.data.fields;

/**
 * Basic description data common to items
 */
export const DescriptionTemplate = () => ({
    description: new fields.HTMLField({ textSearch: true, blank: true, initial: "" }),
    tags: new fields.StringField({ textSearch: true, blank: true, initial: "" }),
});

/**
 * Basic data for point costs
 */
export const PointsTemplate = () => ({
    ignoreCost: new fields.BooleanField(),
    pointCost: new fields.NumberField({ initial: 0, nullable: false, integer: true }),
});

/**
 * The wielded state for items that are held. `requireHandling` marks an item whose passive benefits — armor
 * bonuses and the Active Effects it transfers to its owner — only count while it is actually in hand; items
 * without it grant them unconditionally. See {@link ESCItem#benefitsActive}.
 */
export const HandlingTemplate = () => ({
    handling: new fields.BooleanField(),
    requireHandling: new fields.BooleanField(),
});

/**
 * Fold the pre-rename `ready` flag into `handling`. The state was called "Ready" until it was renamed to
 * "Handling" — the latter evokes wielding without implying a weapon, and it no longer collides with the
 * unrelated `Ready` token status effect. Worlds predating the rename still store `system.ready`.
 *
 * @param {object} source - The candidate source data, mutated in place.
 * @returns {object} - The same source object.
 */
export function migrateReadyToHandling(source) {
    if ("ready" in source && !("handling" in source)) source.handling = source.ready;
    return source;
}

/**
 * Data for items that can be used: their action and power cost, and their ammo or uses.
 *
 * @param {object} [options]
 * @param {boolean} [options.actionsToUse=true] - Whether to include the `actionsToUse` cost field.
 */
export const UsableTemplate = ({ actionsToUse = true } = {}) => ({
    ...(actionsToUse ? { actionsToUse: new fields.StringField({ blank: true, initial: "" }) } : {}),
    powerCost: new fields.NumberField(),
    capacity: new fields.SchemaField({
        value: new fields.NumberField(),
        max: new fields.NumberField(),
        // Flips `max` from a reload cap to a starting charge: a restore-only item cannot be reloaded during
        // combat, but a post-combat restore refills it to `max` (see {@link ESCActor#restore}).
        restoreOnly: new fields.BooleanField(),
    }),
});

/**
 * A saving throw: a target number, or the "invulnerable" marker carried by units that simply cannot fail
 * it. The value is kept while invulnerable — it is just not shown or rolled against.
 */
export const SaveTemplate = () => ({
    value: new fields.NumberField({ initial: 0, nullable: false, integer: true }),
    invulnerable: new fields.BooleanField(),
});

export const ValueIsUsedTemplate = () => ({
    value: new fields.NumberField({ initial: 0, nullable: false }),
    max: new fields.NumberField({ initial: 0, nullable: false }),
    isUsed: new fields.BooleanField(),
});
