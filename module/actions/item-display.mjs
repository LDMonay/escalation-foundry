import { ESCALATION } from "../config.mjs";
import { EscalationAction } from "./action.mjs";

/**
 * Post an item's summary card to chat.
 *
 * This is the action behind the chat button on passive item rows (skills), and the one a hotbar macro built
 * from such a row invokes. Unlike the other actions it rolls nothing, spends nothing and updates nothing, so
 * it skips the instance machinery entirely: the card's shape depends on the item type, which
 * {@link ESCItem#displayInChat} already resolves. Working off the static also keeps it usable for an unowned
 * item, which has no actor for the base constructor to bind to.
 */
export class ItemDisplayAction extends EscalationAction {
    static ACTION_TYPE = "display";
    static LABEL = "ESC.ActionTypes.Display";

    /** @override */
    static async use({ item } = {}) {
        return item.displayInChat();
    }
}

ESCALATION.ACTIONS[ItemDisplayAction.ACTION_TYPE] = ItemDisplayAction;
