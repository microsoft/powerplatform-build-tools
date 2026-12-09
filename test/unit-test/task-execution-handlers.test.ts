// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { should } from "chai";
import { existsSync, readdirSync, readFileSync } from "fs";
import path = require("path");

should();

const tasksRoot = path.resolve(__dirname, "..", "..", "src", "tasks");

const taskManifests: string[] = [];
for (const task of readdirSync(tasksRoot)) {
  for (const version of readdirSync(path.join(tasksRoot, task))) {
    const manifest = path.join(tasksRoot, task, version, "task.json");
    if (existsSync(manifest)) {
      taskManifests.push(manifest);
    }
  }
}

describe("task.json execution handlers", () => {
  it("finds the task manifests", () => {
    taskManifests.should.not.be.empty;
  });

  // Agents built from the pipelines-agent package ship only Node 24 (#1530); agents older
  // than 4.265.1 don't know the Node24 handler and fall back to Node20_1.
  for (const manifest of taskManifests) {
    it(`${path.relative(tasksRoot, manifest)} declares Node24 and keeps Node20_1`, () => {
      const execution = JSON.parse(readFileSync(manifest, "utf8")).execution;
      execution.should.have.nested.property("Node24.target", "index.js");
      execution.should.have.nested.property("Node20_1.target", "index.js");
    });
  }
});
