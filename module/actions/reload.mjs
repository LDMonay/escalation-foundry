import { ESCALATION } from "../config.mjs";
import { EscalationAction } from "./action.mjs";

export class ReloadAction extends EscalationAction {
    static ACTION_TYPE = "reload";
    static TEMPLATE = "systems/escalation/templates/chat/reload.hbs";
    static LABEL = "ESC.ActionTypes.Reload";

    async _use(options) {
        this.itemUpdate["system.capacity.value"] = this.item.system.capacity.max;
    }
}

ESCALATION.ACTIONS[ReloadAction.ACTION_TYPE] = ReloadAction;
