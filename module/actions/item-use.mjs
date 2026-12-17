import { ESCALATION } from "../config.mjs";
import { SYSTEM } from "../const.mjs";
import { EscalationAction } from "./action.mjs";

export class ItemUseAction extends EscalationAction {
    static ACTION_TYPE = "itemUse";
    static TEMPLATE = `${SYSTEM.TEMPLATE_PATH}/chat/item-use.hbs`;
    static LABEL = "ESC.ActionTypes.Use";

    /** @override */
    async _use(options) {
        // Capacity — consume a use whenever the item tracks any. That covers items with a cap as well as
        // those holding a bare pool of uses, which only ever counts down until the unit is restored.
        // Items with no capacity at all (usable at will, e.g. freshly created ones) are left untouched.
        const { value: capacityValue } = this.item.system.capacity;
        if (this.item.tracksCapacity) {
            if (!(capacityValue > 0)) {
                this._renderData.noCapacity = true;
            }
            this.itemUpdate["system.capacity.value"] = Math.max((capacityValue ?? 0) - 1, 0);
        }

        // Actor power — only deduct when the item has a real, non-zero power cost.
        const powerCost = this.item.system.powerCost;
        if (this.actor.system.power.isUsed && typeof powerCost === "number" && powerCost !== 0) {
            const { value: powerValue, max: powerMax } = this.actor.system.power;
            const power = (this._renderData.power = {
                cost: powerCost,
                value: powerValue,
                max: powerMax,
            });
            if (powerCost > powerValue) {
                power.warning = true;
            }
            this.actorUpdate["system.power.value"] = Math.clamp(powerValue - powerCost, 0, powerMax);
        }

        if (this.item.effects) this._addOnUseEffects();
    }
}

ESCALATION.ACTIONS[ItemUseAction.ACTION_TYPE] = ItemUseAction;
