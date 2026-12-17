import { SYSTEM } from "./const.mjs";

/** The system's socket channel, enabled by `"socket": true` in the manifest. */
const CHANNEL = `system.${SYSTEM.ID}`;

/**
 * Socket requests a GM performs on behalf of a player who lacks the permission to do it themselves.
 *
 * @type {Record<string, (data: object) => Promise<void>>}
 */
const HANDLERS = {
    updateNotes: onUpdateNotes,
};

/**
 * Listen on the system socket. Every client listens, but only the designated active GM acts on a request,
 * so a request is applied exactly once however many GMs are connected.
 */
export function registerSocket() {
    game.socket.on(CHANNEL, (data) => {
        if (!game.users.activeGM?.isSelf) return;
        const handler = HANDLERS[data?.action];
        if (!handler) return;
        handler(data).catch((err) => console.error(`${SYSTEM.NAME} | Socket request "${data.action}" failed`, err));
    });
}

/**
 * Whether a user may write a unit's Notes box. Owners write it directly; anyone else who can open the sheet
 * (observers and limited users) may too while an owner has unlocked it, unless the Notes tab is secret — then
 * they cannot even see it.
 *
 * @param {Actor} actor
 * @param {User} user
 * @returns {boolean}
 */
export function canEditNotes(actor, user) {
    if (actor.testUserPermission(user, "OWNER")) return true;
    if (actor.system.notesLocked || actor.system.secretNotes) return false;
    return actor.testUserPermission(user, "LIMITED");
}

/**
 * Write a unit's Notes box. Owners update the actor themselves; anyone else has no write access to the actor,
 * so the change is relayed to the active GM, who applies it. Requires a GM to be connected.
 *
 * @param {Actor} actor - The unit whose notes change.
 * @param {string} notes - The new notes HTML.
 * @returns {boolean} Whether the change was applied or sent.
 */
export function requestNotesUpdate(actor, notes) {
    if (actor.isOwner) {
        actor.update({ "system.notes": notes });
        return true;
    }
    if (!game.users.activeGM) {
        ui.notifications.warn("ESC.Notes.NoGM", { localize: true });
        return false;
    }
    game.socket.emit(CHANNEL, { action: "updateNotes", userId: game.user.id, actorUuid: actor.uuid, notes });
    return true;
}

/**
 * GM side of {@link requestNotesUpdate}. The requester's rights are re-checked here rather than trusted, and the
 * HTML is cleaned, since it arrives straight off the wire rather than from the editor.
 *
 * @param {{ userId: string, actorUuid: string, notes: string }} data
 */
async function onUpdateNotes({ userId, actorUuid, notes }) {
    const user = game.users.get(userId);
    const actor = await fromUuid(actorUuid);
    if (!user || !(actor instanceof Actor) || typeof notes !== "string") return;
    if (!canEditNotes(actor, user)) return;
    await actor.update({ "system.notes": foundry.utils.cleanHTML(notes) });
}
