import { SYSTEM } from "../const.mjs";
import { createActor } from "./utils.mjs";

/**
 * Build a unit actor with explicit health/vigor pools for Damage-over-Time tests.
 *
 * @param {object} [overrides] - Partial `health`/`vigor`/other system overrides.
 * @returns {import("../documents/actor.mjs").ESCActor}
 */
function dotActor({ health, vigor, ...rest } = {}) {
    return createActor({
        name: "DoT Test",
        health: { value: 20, max: 30, isUsed: true, ...health },
        vigor: { value: 5, max: null, isUsed: true, ...vigor },
        ...rest,
    });
}

/**
 * @param {import("@ethaks/fvtt-quench/lib").Quench} quench
 */
export function registerDamageOverTimeTests(quench) {
    quench.registerBatch(
        `${SYSTEM.ID}.active-effects.dot`,
        (context) => {
            const { describe, it, expect } = context;

            describe("`damage` key resolution", function () {
                it("depletes vigor before health", function () {
                    const actor = dotActor();
                    const update = actor._prepareOverTimeUpdate([{ key: "damage", value: -10 }]);
                    // 5 absorbed by vigor, remaining 5 falls through to health.
                    expect(update["system.vigor.value"]).to.equal(0);
                    expect(update["system.health.value"]).to.equal(15);
                });

                it("skips vigor when it is not in use", function () {
                    const actor = dotActor({ vigor: { isUsed: false } });
                    const update = actor._prepareOverTimeUpdate([{ key: "damage", value: -10 }]);
                    expect(update).to.not.have.property("system.vigor.value");
                    expect(update["system.health.value"]).to.equal(10);
                });

                it("clamps health to zero when damage exceeds the total pool", function () {
                    const actor = dotActor({ health: { value: 5 }, vigor: { value: 3 } });
                    const update = actor._prepareOverTimeUpdate([{ key: "damage", value: -20 }]);
                    expect(update["system.vigor.value"]).to.equal(0);
                    expect(update["system.health.value"]).to.equal(0);
                });

                it("heals health for a positive value, clamped to max", function () {
                    const actor = dotActor();
                    expect(actor._prepareOverTimeUpdate([{ key: "damage", value: 5 }])["system.health.value"]).to.equal(
                        25,
                    );
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "damage", value: 20 }])["system.health.value"],
                    ).to.equal(30);
                });
            });

            describe("literal attribute keys", function () {
                it("subtracts directly from health without touching vigor", function () {
                    const actor = dotActor();
                    const update = actor._prepareOverTimeUpdate([{ key: "system.health.value", value: -8 }]);
                    expect(update).to.not.have.property("system.vigor.value");
                    expect(update["system.health.value"]).to.equal(12);
                });

                it("heals health and clamps to max", function () {
                    const actor = dotActor();
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.health.value", value: 100 }])[
                            "system.health.value"
                        ],
                    ).to.equal(30);
                });

                it("clamps other pool attributes to [0, max]", function () {
                    const actor = dotActor({ power: { value: 2, max: 10, isUsed: true } });
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.power.value", value: 5 }])["system.power.value"],
                    ).to.equal(7);
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.power.value", value: 20 }])["system.power.value"],
                    ).to.equal(10);
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.power.value", value: -20 }])["system.power.value"],
                    ).to.equal(0);
                });
            });

            describe("values over the maximum", function () {
                it("reduces an over-max health toward max without clamping down to it", function () {
                    const actor = dotActor({ health: { value: 40 } }); // max 30, currently over
                    const update = actor._prepareOverTimeUpdate([{ key: "system.health.value", value: -5 }]);
                    expect(update["system.health.value"]).to.equal(35);
                });

                it("does not add to an over-max health nor force it down to max", function () {
                    const actor = dotActor({ health: { value: 40 } });
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.health.value", value: 5 }]),
                    ).to.not.have.property("system.health.value");
                    // Healing through the damage pool is likewise inert while over max.
                    expect(actor._prepareOverTimeUpdate([{ key: "damage", value: 5 }])).to.not.have.property(
                        "system.health.value",
                    );
                });

                it("reduces an over-max vigor pool toward max but blocks additions", function () {
                    const actor = dotActor({ vigor: { value: 12, max: 5 } }); // over its max of 5
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.vigor.value", value: -4 }])["system.vigor.value"],
                    ).to.equal(8);
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.vigor.value", value: 4 }]),
                    ).to.not.have.property("system.vigor.value");
                });

                it("reduces an over-max pool attribute toward max but blocks additions", function () {
                    const actor = dotActor({ power: { value: 15, max: 10, isUsed: true } });
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.power.value", value: -3 }])["system.power.value"],
                    ).to.equal(12);
                    expect(
                        actor._prepareOverTimeUpdate([{ key: "system.power.value", value: 3 }]),
                    ).to.not.have.property("system.power.value");
                });
            });

            describe("combining and edge cases", function () {
                it("combines a `damage` pool change with a literal health change", function () {
                    const actor = dotActor();
                    // +3 to health (23), then -10 damage: 5 absorbed by vigor, 5 to health -> 18.
                    const update = actor._prepareOverTimeUpdate([
                        { key: "damage", value: -10 },
                        { key: "system.health.value", value: 3 },
                    ]);
                    expect(update["system.vigor.value"]).to.equal(0);
                    expect(update["system.health.value"]).to.equal(18);
                });

                it("sums multiple changes targeting the same key", function () {
                    const actor = dotActor();
                    const update = actor._prepareOverTimeUpdate([
                        { key: "damage", value: -3 },
                        { key: "damage", value: -4 },
                    ]);
                    // 5 vigor absorbs the first 5 of 7 damage; 2 falls through to health.
                    expect(update["system.vigor.value"]).to.equal(0);
                    expect(update["system.health.value"]).to.equal(18);
                });

                it("produces no update for a net-zero or unresolvable change", function () {
                    const actor = dotActor();
                    expect(actor._prepareOverTimeUpdate([{ key: "system.health.value", value: 0 }])).to.be.empty;
                    expect(actor._prepareOverTimeUpdate([{ key: "damage", value: "abc" }])).to.be.empty;
                    expect(actor._prepareOverTimeUpdate([])).to.be.empty;
                });
            });

            describe("inertness during data preparation", function () {
                it("does not apply `custom` changes while preparing effects", function () {
                    // A custom-type change is DoT: it must not modify the actor during normal preparation.
                    const actor = dotActor({
                        effects: [
                            {
                                name: "Poison",
                                type: "standard",
                                system: {
                                    changes: [
                                        { key: "system.health.value", type: "custom", value: "-5", phase: "initial" },
                                    ],
                                },
                            },
                        ],
                    });
                    expect(actor.system.health.value).to.equal(20);
                });
            });
        },
        {
            displayName: "ESCALATION: Damage Over Time",
        },
    );
}
