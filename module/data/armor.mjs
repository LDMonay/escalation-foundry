import { ESCALATION } from "../config.mjs";
import { ItemBarkTemplate } from "./bark.mjs";
import { DescriptionTemplate, HandlingTemplate, migrateReadyToHandling, PointsTemplate } from "./templates.mjs";

const fields = foundry.data.fields;

export class ESCArmor extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            ...DescriptionTemplate(),
            ...PointsTemplate(),
            ...ItemBarkTemplate(),
            ...HandlingTemplate(),
            benefitsDescription: new fields.StringField(),
            armorBonuses: new fields.ArrayField(
                new fields.SchemaField({
                    armorType: new fields.StringField({
                        initial: "untyped",
                        choices: Object.keys(ESCALATION.armorTypes),
                        required: true,
                    }),
                    value: new fields.NumberField({ initial: 0, nullable: false }),
                }),
            ),
        };
    }

    /** @override */
    static migrateData(source, options) {
        return super.migrateData(migrateReadyToHandling(source), options);
    }

    /**
     * Get a display suitable string from armor data.
     *
     * @param {Record<string, number> | Array<{ armorType: string, value: number }>} armor - The armor data, either in actor or item format.
     * @returns {string} - The display string.
     */
    static getArmorString(armor) {
        // The array containing individual armor strings to be joined
        const armorParts = [];

        // Type and value are joined by a non-breaking space, so a wrapping display only breaks between entries
        const NBSP = "\u00A0";

        // Transform `armorBonuses` array into a Record<string, number> using the armor type as key
        if (Array.isArray(armor)) {
            armor = armor.reduce((acc, bonus) => {
                if (bonus.armorType === "all") {
                    for (const armorType of Object.keys(ESCALATION.armorTypes)) {
                        acc[armorType] ??= 0;
                        acc[armorType] += bonus.value;
                    }
                } else {
                    acc[bonus.armorType] ??= 0;
                    acc[bonus.armorType] += bonus.value;
                }
                return acc;
            }, {});
        }

        // Extract the `all` armor type and position it at the beginning of the array
        const armorAll = armor.all ?? 0;
        if (armorAll > 0) armorParts.push(`${ESCALATION.armorTypes.all}${NBSP}${armorAll}`);

        // Add armor types that are not just derived from `all`
        armorParts.push(
            ...Object.entries(armor)
                .map(([type, value]) => ({
                    type: game.i18n.localize(ESCALATION.armorTypes[type]),
                    value,
                }))
                .filter((armor) => armor.value > 0 && armor.value > armorAll)
                .map((armor) => `${armor.type}${NBSP}${armor.value}`),
        );
        return armorParts.join(", ");
    }
}
