import { ESCALATION } from "../config.mjs";
import { ItemBarkTemplate } from "./bark.mjs";
import { DescriptionTemplate, migrateReadyToHandling, PointsTemplate, UsableTemplate } from "./templates.mjs";

const fields = foundry.data.fields;

export class ESCWeapon extends foundry.abstract.TypeDataModel {
    /** @override */
    static defineSchema() {
        return {
            ...DescriptionTemplate(),
            ...PointsTemplate(),
            // Weapons have no action cost of their own: a weapon that takes more than one action to fire
            // carries the Windup property instead.
            ...UsableTemplate({ actionsToUse: false }),
            ...ItemBarkTemplate(),
            weaponType: new fields.StringField({
                initial: "ranged",
                choices: ESCALATION.weaponTypes,
                required: true,
            }),
            damageType: new fields.StringField({
                initial: "untyped",
                choices: ESCALATION.damageTypes,
                required: true,
            }),
            damage: new fields.StringField({ initial: "", nullable: false }),
            armorMultiplier: new fields.NumberField({ initial: 1 }),
            attackBonus: new fields.NumberField({ initial: 0 }),
            armorPenetration: new fields.NumberField({ initial: 0 }),
            handedness: new fields.StringField({ initial: "", nullable: false }),
            properties: new fields.StringField({ initial: "", nullable: false }),
            // Machine-readable counterparts to the free-text `properties` line. That line is prose the players
            // write anything they like into, so no rule can be driven off it; every property the system has to
            // act on gets its own field here instead, edited through the gear button beside the sheet's
            // Properties label.
            keyProperties: new fields.SchemaField({
                // The accuracy penalty attacking with this weapon piles onto its wielder, stacking with every
                // further attack until that unit's next turn ({@link ESCUnit} `recoil`).
                // Zero means the weapon has no Recoil property at all.
                recoil: new fields.NumberField({ initial: 0, nullable: false, integer: true, min: 0 }),
            }),
            range: new fields.NumberField({ label: "ESC.Range" }),
            powerCost: new fields.NumberField({ initial: 0, nullable: false }),
            handling: new fields.BooleanField(),
            jammed: new fields.BooleanField(),
        };
    }

    /** @override */
    static migrateData(source, options) {
        return super.migrateData(migrateReadyToHandling(source), options);
    }

    /** @override */
    prepareBaseData() {
        if (typeof this.capacity.max === "number") {
            this.capacity.value ??= 0;
        }
    }
}
