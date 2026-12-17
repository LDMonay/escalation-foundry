import { ItemBarkTemplate } from "./bark.mjs";
import { DescriptionTemplate, PointsTemplate } from "./templates.mjs";

const fields = foundry.data.fields;

export class ESCSkill extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            ...DescriptionTemplate(),
            ...PointsTemplate(),
            ...ItemBarkTemplate(),
            benefitsDescription: new fields.StringField({ initial: "", nullable: false }),
        };
    }
}
