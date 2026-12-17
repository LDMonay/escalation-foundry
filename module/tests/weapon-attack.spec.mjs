import { SYSTEM } from "../const.mjs";
import { DamageRoll } from "../dice/damage-roll.mjs";
import { ESCCombat } from "../documents/combat.mjs";
import { getRecoilEffect } from "../effects.mjs";

/** @param {import("@ethaks/fvtt-quench/lib").Quench} quench */
export function registerWeaponAttackTest(quench) {
    quench.registerBatch(
        `${SYSTEM.ID}.weapon-attack`,
        (context) => {
            const { describe, it, assert, expect, should, before, beforeEach, after } = context;

            describe("Basic Attack", function () {
                let actor, item, message;
                const messages = [];
                before(async function () {
                    actor = await Actor.create({ name: "Test Actor", type: "unit" });
                    item = await Item.create(
                        {
                            type: "weapon",
                            name: "Test Weapon",
                            system: {
                                damage: "1d6 + 1",
                            },
                        },
                        { parent: actor },
                    );
                });
                after(async function () {
                    await actor.delete();
                    await ChatMessage.deleteDocuments(messages.map((m) => m.id));
                });

                it("should create a message", async function () {
                    message = await item.use();
                    messages.push(message);
                    expect(message).to.be.an.instanceof(ChatMessage);
                    // Check Rolls
                    expect(message.rolls).to.have.lengthOf(2);
                });

                it("should create rolls", function () {
                    expect(message.rolls).to.have.lengthOf(2);
                    expect(message.rolls[0]).to.be.an.instanceof(Roll);
                    expect(message.rolls[1]).to.be.an.instanceof(DamageRoll);
                });

                it("should roll damage", async () => {
                    expect(message.action.damageRoll).to.be.an.instanceof(DamageRoll);
                    // Check Damage formula; expects normal crit rules
                    expect(message.action.damageRoll.formula).to.equal("1d6x + 1");
                });
            });

            describe("Recoil", function () {
                let actor, recoiler, steady;
                const messages = [];
                before(async function () {
                    actor = await Actor.create({ name: "Recoil Test Actor", type: "unit" });
                    [recoiler, steady] = await Item.createDocuments(
                        [
                            {
                                type: "weapon",
                                name: "Autocannon",
                                system: { damage: "1d6", keyProperties: { recoil: 2 } },
                            },
                            { type: "weapon", name: "Sidearm", system: { damage: "1d6" } },
                        ],
                        { parent: actor },
                    );
                });
                beforeEach(async function () {
                    await getRecoilEffect(actor)?.delete();
                });
                after(async function () {
                    await actor.delete();
                    await ChatMessage.deleteDocuments(messages.map((m) => m.id));
                });

                it("piles up a penalty with each attack made with a Recoil weapon", async function () {
                    messages.push(await recoiler.use());
                    expect(actor.system.recoil).to.equal(2);
                    messages.push(await recoiler.use());
                    expect(actor.system.recoil).to.equal(4);
                });

                it("carries the pile as a single stacking effect on the bar", async function () {
                    messages.push(await recoiler.use());
                    messages.push(await recoiler.use());

                    // Two attacks stack one tile rather than adding a second.
                    const effects = actor.effects.filter((e) => e.flags.escalation?.recoil);
                    expect(effects).to.have.lengthOf(1);
                    expect(effects[0].type).to.equal("token");
                    expect(effects[0].system.amount).to.equal(4);
                    // Permanent in the "does not tick down each round" sense; the turn start wipes it whole.
                    expect(effects[0].system.permanent).to.be.true;
                });

                it("drops the penalty when the effect is removed by hand", async function () {
                    messages.push(await recoiler.use());
                    expect(actor.system.recoil).to.equal(2);

                    await getRecoilEffect(actor).delete();
                    expect(actor.system.recoil).to.equal(0);
                });

                it("leaves the pile alone for a weapon without the property", async function () {
                    messages.push(await steady.use());
                    expect(actor.system.recoil).to.equal(0);
                    expect(getRecoilEffect(actor)).to.be.undefined;
                });

                it("does not penalize the attack that generates it, but does penalize the next one", async function () {
                    const first = await recoiler.use();
                    messages.push(first);
                    expect(first.rolls[0].formula).to.not.contain("Recoil");

                    const second = await recoiler.use();
                    messages.push(second);
                    // The penalty is its own term so the breakdown shows where it came from.
                    expect(second.rolls[0].formula).to.contain("- 2[");
                });

                it("subtracts the pile from a weapon's displayed attack bonus", async function () {
                    messages.push(await recoiler.use());
                    const sheet = actor.sheet;
                    const weapons = sheet._prepareItems(actor.items.contents).weapons.items;
                    const shown = weapons.find((w) => w.id === steady.id).attackBonus;
                    expect(shown).to.equal(-2);
                });

                it("clears the pile when the unit's turn starts", async function () {
                    messages.push(await recoiler.use());
                    expect(actor.system.recoil).to.equal(2);

                    // A team is only a bag of actors as far as clearing is concerned.
                    await ESCCombat.prototype._clearRecoil.call(null, { actors: [actor] });
                    expect(actor.system.recoil).to.equal(0);
                    expect(getRecoilEffect(actor)).to.be.undefined;
                });

                it("clears the pile on a restore, whatever else was selected", async function () {
                    messages.push(await recoiler.use());
                    const nothing = {
                        uses: false,
                        health: false,
                        power: false,
                        temporaryEffects: false,
                        permanentEffects: false,
                    };
                    const { effectIds } = actor._prepareRestoreUpdates(nothing);
                    expect(effectIds).to.have.members([getRecoilEffect(actor).id]);
                });

                it("lists the recoil effect once when permanent effects are swept too", async function () {
                    messages.push(await recoiler.use());
                    const { effectIds } = actor._prepareRestoreUpdates({ permanentEffects: true });
                    expect(effectIds).to.have.lengthOf(1);
                });
            });
        },
        {
            displayName: "ESCALATION: Weapon Attack",
        },
    );
}
