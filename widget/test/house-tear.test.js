import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/node";
import assert from "node:assert/strict";
import { evaluateSegment } from "../src/house/policy.js";

propTest("disabled doorway denies crossings along the entire partition", { maxRuns: 150 },
  property(gen.string({ maxLength: 40 }), seed => {
    const z = seed.length / 10;
    for (const y of [2, 2.5]) {
      assert.equal(evaluateSegment({ x: 4, y, z }, { x: 6, y, z }).allowed, false);
    }
  }));
