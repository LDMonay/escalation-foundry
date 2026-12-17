import { ItemBarkTemplate } from "./bark.mjs";
import { DescriptionTemplate, PointsTemplate, UsableTemplate } from "./templates.mjs";

const fields = foundry.data.fields;

export class ESCAbility extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            ...DescriptionTemplate(),
            ...PointsTemplate(),
            ...UsableTemplate(),
            ...ItemBarkTemplate(),
            // Optional add-ons bought on top of the ability itself. Each is written up like a miniature
            // benefit and only counts — for its own point cost — once it is enabled.
            extras: new fields.ArrayField(
                new fields.SchemaField({
                    benefit: new fields.StringField({ textSearch: true, blank: true, initial: "" }),
                    pointCost: new fields.NumberField({ initial: 0, nullable: false, integer: true }),
                    enabled: new fields.BooleanField(),
                }),
            ),
        };
    }

    /** @override */
    prepareDerivedData() {
        super.prepareDerivedData();

        /**
         * The extras that are currently bought, and what they add to the ability's cost.
         *
         * @type {Array<{benefit: string, pointCost: number, enabled: boolean}>}
         */
        this.enabledExtras = this.extras.filter((extra) => extra.enabled);

        /** @type {number} */
        this.extrasCost = this.enabledExtras.reduce((acc, extra) => acc + (extra.pointCost ?? 0), 0);

        /**
         * What the ability actually costs a unit: its own cost plus every enabled extra.
         *
         * @type {number}
         */
        this.totalPointCost = this.pointCost + this.extrasCost;
    }
}
