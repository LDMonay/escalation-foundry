import { EscalationAction } from "../actions/action.mjs";

export class ESCChatMessage extends ChatMessage {
    /** @type {EscalationAction | undefined} */
    get action() {
        const actionType = this.flags.escalation?.actionType;
        if (actionType && actionType in escalation.config.ACTIONS) {
            this._action ??= escalation.config.ACTIONS[actionType].fromMessage(this);
            return this._action;
        } else {
            return undefined;
        }
    }
}
