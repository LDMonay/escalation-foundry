import { ESCALATION } from "../config.mjs";

const fields = foundry.data.fields;

/**
 * The list of sound effects that make up a bark. Each entry binds a sound file to a trigger; multiple
 * entries may share a trigger, in which case one is chosen at random when that trigger fires. Sound files
 * are referenced by path only and loaded lazily at playback time (see {@link module:barks}).
 *
 * Reused by both the `bark` item's schema (`system.sounds`) and the private copy embedded on other items
 * (`system.bark.sounds`), so they share one shape.
 *
 * @returns {foundry.data.fields.ArrayField} The sounds array field.
 */
export const barkSoundsField = () =>
    new fields.ArrayField(
        new fields.SchemaField({
            trigger: new fields.StringField({
                required: true,
                blank: false,
                choices: ESCALATION.barkTriggers,
                initial: Object.keys(ESCALATION.barkTriggers)[0],
            }),
            path: new fields.FilePathField({ categories: ["AUDIO"], required: true, blank: true, initial: "" }),
            volume: new fields.NumberField({ required: true, nullable: false, initial: 0.8, min: 0, max: 1 }),
        }),
    );

/**
 * Data model for the `bark` item type — the reusable "wrapper" that holds a set of trigger-bound sound
 * effects. A bark can be authored standalone, stored in a compendium, embedded on an actor, or copied
 * into another item's private `system.bark` (see {@link ItemBarkTemplate}).
 */
export class ESCBark extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            sounds: barkSoundsField(),
        };
    }
}

/**
 * Schema fragment giving a (non-bark) item a private copy of a bark, since items cannot embed other
 * documents. `null` means the item has no bark; an object mirrors an {@link ESCBark}'s `sounds`.
 *
 * @returns {{ bark: foundry.data.fields.SchemaField }}
 */
export const ItemBarkTemplate = () => ({
    bark: new fields.SchemaField(
        {
            sounds: barkSoundsField(),
        },
        { required: false, nullable: true, initial: null },
    ),
});
