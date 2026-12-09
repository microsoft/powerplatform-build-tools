// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { should } from "chai";
import { existsSync, mkdtempSync, outputJsonSync, readJsonSync, removeSync } from "fs-extra";
import os = require("os");
import path = require("path");
import { installTasksLikeAgent, taskLocationsFile } from "../functional-test/functional-test-lib/taskTestBuilder";
import { findTaskFailures } from "../functional-test/functional-test-lib/taskTestRunner";

should();

describe("functional test harness", () => {
  it("detects failures reported with extra logging command properties", () => {
    findTaskFailures([
      "##vso[task.issue type=error;source=TaskInternal;]Error: Input required: AddToolsToPath",
      "##vso[task.complete result=Failed;]Error: Input required: AddToolsToPath",
    ].join("\n")).should.have.length(2);
  });

  it("ignores warnings and successful completion", () => {
    findTaskFailures([
      "##vso[task.issue type=warning;source=TaskInternal;]LIB_ResourceFile does not exist",
      "##vso[task.complete result=Succeeded;]done",
    ].join("\r\n")).should.be.empty;
  });

  it("installs tasks in the agent's task cache layout", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "ppbt-harness-"));
    try {
      const id = "11111111-2222-4333-8444-555555555555";
      outputJsonSync(path.join(root, "tasks", "whoami", "whoami-v2", "task.json"),
        { name: "PowerPlatformWhoAmi", id: id, version: { Major: 2, Minor: 0, Patch: 7 } });

      installTasksLikeAgent(root);

      const installed = path.join(root, "_work", "_tasks", `PowerPlatformWhoAmi_${id}`, "2.0.7");
      existsSync(path.join(installed, "task.json")).should.be.true;
      readJsonSync(path.join(root, taskLocationsFile)).should.deep.equal({ "/tasks/whoami/whoami-v2": installed });
    } finally {
      removeSync(root);
    }
  });
});
