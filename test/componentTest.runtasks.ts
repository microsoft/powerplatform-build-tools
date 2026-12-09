// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import path = require('path');
import os = require('os');
import process = require('process');
import { expect } from "chai";
import { isRunningOnAgent } from '../src/params/auth/isRunningOnAgent';
import { AuthTypes, TaskInfo, TaskRunner, TaskTestBuilder } from './functional-test/functional-test-lib';

if (process.env.NODE_ENV === 'development') {
  // create a .env file in root directory for testing locally with NODE_ENV = "development"
  require('dotenv').config();
}
const testOutDir = 'out/test';

// Sets AGENT_JOBNAME, so tasks-under-test run as if they were launched on an AzDevOps agent, and the
// service connection for the selected authN mode. PA_BT_ORG_* env variables override its defaults.
const testBuilder = new TaskTestBuilder(AuthTypes.Legacy, path.resolve(__dirname, '..', 'out', 'packages'));
const envUrl = process.env['PA_BT_ORG_URL'] ?? 'https://ppbt-comp-test.crm.dynamics.com';

//checker inputs
process.env['INPUT_FilesToAnalyze'] = path.join(__dirname, 'Test-Data', 'componentsTestSolution_1_0_0_1.zip');
process.env['INPUT_ArtifactDestinationName'] = 'PA-Checker-logs';
process.env['INPUT_RuleSet'] = '0ad12346-e108-40b8-a956-9a8f95ea18c9';  // SolutionChecker, see task.json

//unpack solution inputs
const emptySolutionPath = path.join(__dirname, 'Test-Data', 'emptySolution_0_1_0_0.zip');
const output = `${testOutDir}/output`;
process.env['INPUT_SolutionInputFile'] = emptySolutionPath;
process.env['INPUT_SolutionTargetFolder'] = output;

//pack solution inputs
process.env['INPUT_SolutionOutputFile'] = path.join(testOutDir, 'packed', 'solution.zip');
process.env['INPUT_SolutionSourceFolder'] = output;
process.env['ProcessCanvasApps'] = 'true';

//import solution inputs
process.env['INPUT_SolutionInputFile'] = emptySolutionPath;
process.env['INPUT_AsyncOperation'] = "true";
process.env['INPUT_MaxAsyncWaitTime'] = "60";
process.env['INPUT_ConvertToManaged'] = "false";
process.env['INPUT_SkipProductUpdateDependencies'] = "false";
process.env['INPUT_SkipLowerVersion'] = "false";
process.env['INPUT_OverwriteUnmanagedCustomizations'] = "false";
process.env['INPUT_HoldingSolution'] = "false";

// deploy package
process.env['INPUT_PackageFile'] = `${path.join(__dirname, 'Test-Data', 'testPkg', 'bin', 'Debug', 'testPkg.1.0.0.pdpkg.zip')}`;

//export solution inputs
process.env['INPUT_SolutionName'] = "emptySolution";
process.env['INPUT_SolutionVersionNumber'] = "0.42.0.0"

//create environment inputs
process.env["INPUT_LocationName"] = "unitedstates";
process.env["INPUT_EnvironmentSku"] = "Sandbox";
process.env["INPUT_CurrencyName"] = "USD";
const friendlyName = `ppbt-comp-test-${process.platform == "win32" ? 'win' : 'linux'}`;
process.env["INPUT_DisplayName"] = friendlyName;
process.env["INPUT_DomainName"] = friendlyName;
//process.env["INPUT_AppsTemplate"] ="D365_Sales"; #bug2471609
process.env["INPUT_LanguageName"] = "English"

//create assign-user inputs
process.env['INPUT_user'] = "85fd1857-ddef-46f6-acf4-22a0d1df2cda";
process.env['INPUT_role'] = "System Customizer";

//create add-solution-component inputs
process.env['INPUT_SolutionName'] = "emptySolution";
process.env['INPUT_Component'] = "account";
process.env['INPUT_ComponentType'] = "1";

// define tasks sequence
const createEnv = 'create-environment';
const deleteEnv = 'delete-environment';
const tasks: TaskInfo[] = [
  { name: 'tool-installer', path: '/tasks/tool-installer/tool-installer-v2' },
  { name: createEnv, path: '/tasks/create-environment/create-environment-v2' },
  { name: 'who-am-i', path: '/tasks/whoami/whoami-v2' },
  { name: 'unpack-solution', path: '/tasks/unpack-solution/unpack-solution-v2' },
  { name: 'pack-solution', path: '/tasks/pack-solution/pack-solution-v2' },
  { name: 'checker', path: '/tasks/checker/checker-v2' },
  { name: 'deploy-package', path: '/tasks/deploy-package/deploy-package-v2' },
  { name: 'import-solution', path: '/tasks/import-solution/import-solution-v2' },
  { name: 'set-solution-version', path: '/tasks/set-solution-version/set-solution-version-v2' },
  // { name: 'export-solution', path: '/tasks/export-solution/export-solution-v2' },
  // { name: 'assign-user', path: '/tasks/assign-user/assign-user-v2' },
  // { name: 'add-solution-component', path: '/tasks/add-solution-component/add-solution-component-v2' },
  { name: deleteEnv, path: '/tasks/delete-environment/delete-environment-v2' },
].filter(task => {
  if (os.platform() === 'win32') {
    return true;
  }
  // can't run on non-windows OS:
  return task.name !== 'deploy-package';
});

describe('Tasks component tests', () => {
  const completedTasks: TaskInfo[] = [];
  before('Unzip experimental .vsix', function (done) {
    // needs to be function () definition; arrow definition will not correctly set the this context
    this.timeout(50 * 1000);
    testBuilder.initializeTestFiles(() => done());
  });

  it('## running context for component test tasks', () => {
    expect(isRunningOnAgent()).to.be.true;
  });

  for (const task of tasks) {
    it(`## task ${task.name} `, () => {
      console.log(`>>> start testing ${task.name} (loaded from: ${task.path})...`);
      new TaskRunner(task, testBuilder.taskRootPath).runTask();
      completedTasks.push(task);
    }).timeout(10 * 60 * 1000);
  }

  after('Cleanup', function () {
    this.timeout(6 * 60 * 1000);
    cleanupEnvironmentIfDeleteIsNotRun(completedTasks);
  })
});

function cleanupEnvironmentIfDeleteIsNotRun(completedTasks: TaskInfo[]): void {
  const createTaskFoundCompleted = completedTasks.find(t => t.name === createEnv);
  const deleteTaskCompleted = completedTasks.find(t => t.name === deleteEnv);
  const deleteTaskFound = tasks.find(t => t.name === deleteEnv);
  if (createTaskFoundCompleted && !deleteTaskCompleted && deleteTaskFound) {
    console.log(`>>> Attempting to cleaning up environment(${envUrl})...`);
    try {
      new TaskRunner(deleteTaskFound, testBuilder.taskRootPath).runTask();
    } catch (error) {
      console.log(`>>> Cleanup failed: ${error}`);
    }
    console.log(`>>> Attempting to clean up environment(${envUrl})... done`);
  }
}