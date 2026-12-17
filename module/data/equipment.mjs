import { ItemBarkTemplate } from "./bark.mjs";
import {
    DescriptionTemplate,
    HandlingTemplate,
    migrateReadyToHandling,
    PointsTemplate,
    UsableTemplate,
} from "./templates.mjs";

const fields = foundry.data.fields;

export class ESCEquipment extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            ...DescriptionTemplate(),
            ...PointsTemplate(),
            ...UsableTemplate(),
            ...ItemBarkTemplate(),
            ...HandlingTemplate(),
            jammed: new fields.BooleanField(),
        };
    }

    /** @override */
    static migrateData(source, options) {
        return super.migrateData(migrateReadyToHandling(source), options);
    }
}
