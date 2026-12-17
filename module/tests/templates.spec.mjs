import { templateOffsets } from "../canvas/templates.mjs";
import { SYSTEM } from "../const.mjs";

/**
 * The patterns from the ruleset, as art. `#` is a covered grid space, `.` an empty one, and the middle
 * cell of the middle row is the origin. These pin {@link templateOffsets} to the published pictures so a
 * change to its construction cannot silently redraw the templates.
 *
 * @type {Record<string, string[][]>}
 */
const PUBLISHED_PATTERNS = {
    cross: [
        [".#.", "###", ".#."],
        ["..#..", ".###.", "#####", ".###.", "..#.."],
        ["...#...", "..###..", ".#####.", "#######", ".#####.", "..###..", "...#..."],
    ],
    xShaped: [
        ["#.#", ".#.", "#.#"],
        ["#...#", ".###.", ".###.", ".###.", "#...#"],
        ["##...##", "##...##", "..###..", "..###..", "..###..", "##...##", "##...##"],
    ],
};

/**
 * Render the offsets of a template back into the `#`/`.` art used by {@link PUBLISHED_PATTERNS}.
 *
 * @param {string} shape
 * @param {number} level
 * @returns {string[]}
 */
function renderPattern(shape, level) {
    const covered = new Set(templateOffsets(shape, level).map(({ i, j }) => `${i}.${j}`));
    const rows = [];
    for (let i = -level; i <= level; i++) {
        let row = "";
        for (let j = -level; j <= level; j++) row += covered.has(`${i}.${j}`) ? "#" : ".";
        rows.push(row);
    }
    return rows;
}

/**
 * @param {import("@ethaks/fvtt-quench/lib").Quench} quench
 */
export function registerTemplateTests(quench) {
    quench.registerBatch(
        `${SYSTEM.ID}.canvas.templates`,
        (context) => {
            const { describe, it, expect } = context;

            describe("Published template patterns", function () {
                for (const [shape, patterns] of Object.entries(PUBLISHED_PATTERNS)) {
                    for (const [index, pattern] of patterns.entries()) {
                        it(`should draw ${shape} level ${index + 1} as published`, function () {
                            expect(renderPattern(shape, index + 1).join("\n")).to.equal(pattern.join("\n"));
                        });
                    }
                }
            });

            describe("Template scaling", function () {
                it("should cover 2n^2 + 2n + 1 spaces for both shapes at every level", function () {
                    for (let level = 1; level <= 8; level++) {
                        const expected = 2 * level ** 2 + 2 * level + 1;
                        expect(templateOffsets("cross", level).length, `cross level ${level}`).to.equal(expected);
                        expect(templateOffsets("xShaped", level).length, `x level ${level}`).to.equal(expected);
                    }
                });

                it("should grow monotonically", function () {
                    for (const shape of Object.keys(PUBLISHED_PATTERNS)) {
                        for (let level = 2; level <= 8; level++) {
                            const previous = templateOffsets(shape, level - 1).length;
                            const current = templateOffsets(shape, level).length;
                            expect(current, `${shape} level ${level}`).to.be.greaterThan(previous);
                        }
                    }
                });

                it("should centre on the requested grid space", function () {
                    const offsets = templateOffsets("cross", 2, { i: 10, j: -4 });
                    expect(offsets).to.deep.include({ i: 10, j: -4 });
                    expect(offsets).to.deep.include({ i: 8, j: -4 });
                    expect(offsets).to.not.deep.include({ i: 8, j: -6 });
                });
            });
        },
        { displayName: "ESCALATION: Measured Templates" },
    );
}
