import { SYSTEM } from "../const.mjs";
import { createActor } from "./utils.mjs";

/**
 * Build a spent unit: damaged, out of power, carrying a reloadable weapon, a restore-only grenade and an
 * item whose uses have no cap, plus one temporary and one permanent Token effect.
 *
 * @returns {import("../documents/actor.mjs").ESCActor}
 */
function spentActor() {
    return createActor({
        name: "Restore Test",
        health: { value: 4, max: 20, isUsed: true },
        power: { value: 1, max: 6, isUsed: true },
        items: [
            { name: "Rifle", type: "weapon", system: { capacity: { value: 2, max: 6 } } },
            { name: "Grenade", type: "equipment", system: { capacity: { value: 0, max: 3, restoreOnly: true } } },
            { name: "Field Kit", type: "equipment", system: { capacity: { value: 1 } } },
        ],
        effects: [
            { name: "Suppressed", type: "token", duration: { value: 2, units: "rounds" } },
            { name: "Scarred", type: "token", system: { permanent: true }, duration: { value: 1, units: "rounds" } },
        ],
    });
}

/**
 * @param {import("@ethaks/fvtt-quench/lib").Quench} quench
 */
export function registerRestoreTests(quench) {
    quench.registerBatch(
        `${SYSTEM.ID}.actor.restore`,
        (context) => {
            const { describe, it, expect } = context;

            describe("Capacity modes", function () {
                it("offers a reload for a capped item, but not for a restore-only one", function () {
                    const actor = spentActor();
                    const [rifle, grenade] = actor.items.contents;
                    expect(rifle.canReload).to.be.true;
                    expect(grenade.canReload).to.be.false;
                });

                it("tracks uses with or without a cap", function () {
                    const actor = spentActor();
                    const [rifle, grenade, kit] = actor.items.contents;
                    expect(rifle.tracksCapacity).to.be.true;
                    expect(grenade.tracksCapacity).to.be.true;
                    expect(kit.tracksCapacity).to.be.true;

                    const [plain] = createActor({ items: [{ name: "Knife", type: "weapon" }] }).items.contents;
                    expect(plain.tracksCapacity).to.be.false;
                });
            });

            describe("Restore selection", function () {
                it("refills pools and item uses, and clears temporary token effects by default", function () {
                    const actor = spentActor();
                    const { actor: update, items, effectIds } = actor._prepareRestoreUpdates();

                    expect(update["system.health.value"]).to.equal(20);
                    expect(update["system.power.value"]).to.equal(6);

                    // The rifle refills to its magazine, the grenade to its initial charge; the uncapped
                    // item has no value to return to and is left alone.
                    expect(items).to.have.lengthOf(2);
                    expect(items.map((i) => i["system.capacity.value"])).to.have.members([6, 3]);

                    expect(effectIds).to.have.lengthOf(1);
                    expect(actor.effects.get(effectIds[0]).name).to.equal("Suppressed");
                });

                it("clears permanent token effects only when asked", function () {
                    const actor = spentActor();
                    const { effectIds } = actor._prepareRestoreUpdates({
                        temporaryEffects: false,
                        permanentEffects: true,
                    });
                    expect(effectIds).to.have.lengthOf(1);
                    expect(actor.effects.get(effectIds[0]).name).to.equal("Scarred");
                });

                it("skips every part that is deselected", function () {
                    const actor = spentActor();
                    const nothing = {
                        uses: false,
                        health: false,
                        power: false,
                        temporaryEffects: false,
                        permanentEffects: false,
                    };
                    const { actor: update, items, effectIds } = actor._prepareRestoreUpdates(nothing);
                    expect(update).to.deep.equal({});
                    expect(items).to.have.lengthOf(0);
                    expect(effectIds).to.have.lengthOf(0);
                });
            });
        },
        {
            displayName: "ESCALATION: Actor Restore",
        },
    );
}
