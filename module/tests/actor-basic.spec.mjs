import { SYSTEM } from "../const.mjs";
import { createActor, createItems } from "./utils.mjs";

/**
 * @param {import("@ethaks/fvtt-quench/lib").Quench} quench
 */
export function registerBasicActorTests(quench) {
    quench.registerBatch(
        `${SYSTEM.ID}.actor.basic`,
        (context) => {
            const { describe, it, assert, expect, should, before, after } = context;

            describe("Unit point handling", function () {
                it("should have 100 max unit points", function () {
                    const actor = new Actor.implementation({
                        name: "Test Actor",
                        type: "unit",
                        system: { maxPoints: 100 },
                    });
                    expect(actor.system.maxPoints).to.equal(100);
                });

                it("should total item points", function () {
                    const testItem = new Item.implementation({
                        name: "Test Item",
                        type: "weapon",
                        system: { pointCost: 10 },
                    });
                    const actor = new Actor.implementation({
                        name: "Test Actor",
                        type: "unit",
                        system: { maxPoints: 100 },
                        items: [testItem.toObject()],
                    });
                    expect(actor.system.totalPoints).to.equal(10);
                });
            });

            describe("Profile/Defense", function () {
                it("should initialize with default values", function () {
                    const actor = createActor();
                    expect(actor.system.profile.total).to.equal(6);
                    expect(actor.system.defense.total).to.equal(11);
                });

                it("should add misc bonuses", function () {
                    const actor = createActor({ defense: { miscBonus: 5 }, profile: { miscBonus: 5 } });
                    expect(actor.system.profile.total).to.equal(11);
                    expect(actor.system.defense.total).to.equal(16);
                });
            });

            describe("Saves", function () {
                it("should migrate legacy free-text saves", function () {
                    const actor = new Actor.implementation({
                        name: "Legacy Saves",
                        type: "unit",
                        system: { saves: { grit: "12", awareness: "Invulnerable", morale: "" } },
                    });
                    expect(actor.system.saves.grit.value).to.equal(12);
                    expect(actor.system.saves.grit.invulnerable).to.be.false;
                    expect(actor.system.saves.awareness.invulnerable).to.be.true;
                    expect(actor.system.saves.morale.value).to.equal(0);
                    expect(actor.system.saves.morale.invulnerable).to.be.false;
                });

                it("should leave already-migrated saves alone", function () {
                    const actor = createActor({ saves: { grit: { value: 8, invulnerable: true } } });
                    expect(actor.system.saves.grit.value).to.equal(8);
                    expect(actor.system.saves.grit.invulnerable).to.be.true;
                });
            });

            describe("Unit template saves", function () {
                /**
                 * @param {object} system - The template's system data.
                 * @returns {Item} A standalone `unitTemplate` item.
                 */
                const template = (system) =>
                    new Item.implementation({ name: "Test Template", type: "unitTemplate", system });

                it("should seed a save's value and marker together", function () {
                    const data = template({ grit: 10, moraleInvulnerable: true }).system.getActorApplyData();
                    expect(data["system.saves.grit.value"]).to.equal(10);
                    expect(data["system.saves.grit.invulnerable"]).to.be.false;
                    expect(data["system.saves.morale.invulnerable"]).to.be.true;
                    // An undefined save is left to the actor entirely.
                    expect(data).to.not.have.property("system.saves.awareness.invulnerable");
                });

                it("should migrate legacy free-text saves", function () {
                    const item = template({ grit: "12", awareness: "Invulnerable" });
                    expect(item.system.grit).to.equal(12);
                    expect(item.system.awareness).to.be.null;
                    expect(item.system.awarenessInvulnerable).to.be.true;
                });
            });

            describe("Armor", function () {
                it("should initialize with default values", function () {
                    const actor = createActor();
                    expect(Object.values(actor.system.armor).every((armor) => armor === 0)).to.be.true;
                });

                it("should add a single armor bonus", function () {
                    const actor = createActor();
                    createItems([{ type: "armor", system: { armorBonuses: [{ armorType: "piercing", value: 10 }] } }], {
                        parent: actor,
                    });
                    expect(actor.system.armor.piercing).to.equal(10);
                    expect(
                        Object.entries(actor.system.armor)
                            .filter(([armor]) => armor !== "piercing")
                            .every(([, value]) => value === 0),
                    ).to.be.true;
                });

                it("should add an 'all' armor bonus", function () {
                    const actor = createActor();
                    createItems([{ type: "armor", system: { armorBonuses: [{ armorType: "all", value: 10 }] } }], {
                        parent: actor,
                    });
                    expect(Object.values(actor.system.armor).every((armor) => armor === 10)).to.be.true;
                });

                it("should add specific an 'all' armor bonuses", function () {
                    const actor = createActor();
                    createItems(
                        [
                            { type: "armor", system: { armorBonuses: [{ armorType: "piercing", value: 10 }] } },
                            {
                                type: "armor",
                                system: { armorBonuses: [{ armorType: "all", value: 10 }] },
                            },
                        ],
                        {
                            parent: actor,
                        },
                    );
                    expect(actor.system.armor.piercing).to.equal(20);
                    expect(actor.system.armor.slashing).to.equal(10);
                });

                it("should spread an effect's 'all' armor bonus over every damage type", function () {
                    // A Token effect cannot write `system.armor` — it is rebuilt from items every derived-data
                    // pass — so it writes `system.armorBonus.all` and prepareDerivedData fans it out.
                    const actor = createActor({
                        effects: [
                            {
                                name: "Reinforced 2",
                                type: "token",
                                system: {
                                    level: 2,
                                    changes: [
                                        {
                                            key: "system.armorBonus.all",
                                            type: "add",
                                            value: "@effectiveLevel",
                                            phase: "initial",
                                        },
                                    ],
                                },
                            },
                        ],
                    });
                    expect(Object.values(actor.system.armor).every((armor) => armor === 2)).to.be.true;
                });

                it("should stack an effect's armor bonus with an item's", function () {
                    const actor = createActor({
                        effects: [
                            {
                                name: "Reinforced 2",
                                type: "token",
                                system: {
                                    level: 2,
                                    changes: [
                                        {
                                            key: "system.armorBonus.all",
                                            type: "add",
                                            value: "@effectiveLevel",
                                            phase: "initial",
                                        },
                                    ],
                                },
                            },
                        ],
                    });
                    createItems([{ type: "armor", system: { armorBonuses: [{ armorType: "piercing", value: 10 }] } }], {
                        parent: actor,
                    });
                    expect(actor.system.armor.piercing).to.equal(12);
                    expect(actor.system.armor.slashing).to.equal(2);
                    // `all` stays the baseline the armor display reads, so it only carries the spread bonus.
                    expect(actor.system.armor.all).to.equal(2);
                });
            });
        },
        {
            displayName: "ESCALATION: Actor Basic",
        },
    );
}
